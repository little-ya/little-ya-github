import { writeFileSync } from 'node:fs';
import autocannon from 'autocannon';

const DEFAULT_DURATION_SECONDS = 10;
const DEFAULT_WARMUP_SECONDS = 3;
const DEFAULT_CONNECTIONS = [20, 50];

function requireOptionValue(argv, index, flag) {
  const value = argv[index + 1];
  if (value === undefined || value.trim() === '' || value.startsWith('--')) {
    throw new Error(`选项 ${flag} 缺少有效参数值`);
  }
  return value;
}

function parseConnections(raw) {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) {
    throw new Error('--connections 必须提供至少一个正整数');
  }
  const values = parts.map((s) => Number(s));
  if (values.some((n) => !Number.isInteger(n) || n <= 0)) {
    throw new Error(`--connections 包含无效并发数: ${raw}`);
  }
  return values;
}

function parseArgs(argv) {
  const opts = {
    expressUrl: process.env.BENCH_EXPRESS_URL?.trim() || '',
    nestDbUrl: process.env.BENCH_NEST_DB_URL?.trim() || '',
    nestRedisUrl: process.env.BENCH_NEST_REDIS_URL?.trim() || '',
    productId: process.env.BENCH_PRODUCT_ID?.trim() || '1',
    keyword: process.env.BENCH_KEYWORD?.trim() || '耳机',
    duration: Number(
      process.env.BENCH_DURATION_SECONDS ?? DEFAULT_DURATION_SECONDS,
    ),
    warmup: Number(process.env.BENCH_WARMUP_SECONDS ?? DEFAULT_WARMUP_SECONDS),
    connections: parseConnections(
      process.env.BENCH_CONNECTIONS || DEFAULT_CONNECTIONS.join(','),
    ),
    jsonOut: process.env.BENCH_JSON_OUT?.trim() || '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(`用法: node scripts/benchmark-compare.mjs [选项]

选项:
  --express-url <url>      旧 Express 服务地址（如 http://127.0.0.1:9977）
  --nest-db-url <url>      NestJS 直查 DB 实例地址（CACHE_DRIVER=noop，如 http://127.0.0.1:3003）
  --nest-redis-url <url>   NestJS 启用 Redis 缓存实例地址（如 http://127.0.0.1:3002）
  --product-id <id>        商品详情压测目标 ID（默认 1）
  --keyword <word>         搜索压测关键字（默认 "耳机"）
  --connections <list>     逗号分隔并发连接数（默认 20,50）
  --duration <sec>         单轮压测时长秒数（默认 10）
  --warmup <sec>           预热时长秒数（默认 3）
  --json-out <file>        将原始压测结果写入指定 JSON 文件
`);
      process.exit(0);
    } else if (arg === '--express-url') {
      opts.expressUrl = requireOptionValue(argv, i, arg);
      i += 1;
    } else if (arg === '--nest-db-url') {
      opts.nestDbUrl = requireOptionValue(argv, i, arg);
      i += 1;
    } else if (arg === '--nest-redis-url') {
      opts.nestRedisUrl = requireOptionValue(argv, i, arg);
      i += 1;
    } else if (arg === '--product-id') {
      opts.productId = requireOptionValue(argv, i, arg);
      i += 1;
    } else if (arg === '--keyword') {
      opts.keyword = requireOptionValue(argv, i, arg);
      i += 1;
    } else if (arg === '--duration') {
      opts.duration = Number(requireOptionValue(argv, i, arg));
      i += 1;
    } else if (arg === '--warmup') {
      opts.warmup = Number(requireOptionValue(argv, i, arg));
      i += 1;
    } else if (arg === '--connections') {
      opts.connections = parseConnections(requireOptionValue(argv, i, arg));
      i += 1;
    } else if (arg === '--json-out') {
      opts.jsonOut = requireOptionValue(argv, i, arg);
      i += 1;
    } else {
      throw new Error(`未知参数: ${arg}（使用 --help 查看支持的选项）`);
    }
  }

  opts.expressUrl = opts.expressUrl.replace(/\/+$/, '');
  opts.nestDbUrl = opts.nestDbUrl.replace(/\/+$/, '');
  opts.nestRedisUrl = opts.nestRedisUrl.replace(/\/+$/, '');
  return opts;
}

function runAutocannon(url, connections, duration) {
  return new Promise((resolve, reject) => {
    const instance = autocannon(
      {
        url,
        connections,
        duration,
        pipelining: 1,
      },
      (err, result) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(result);
      },
    );
    instance.on('error', reject);
  });
}

async function probeEndpoint(label, url, isExpress) {
  const resp = await fetch(url);
  const text = await resp.text();
  if (resp.status !== 200) {
    throw new Error(
      `[probe 失败] ${label} (${url}) 返回 HTTP ${resp.status}: ${text.slice(0, 200)}`,
    );
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`[probe 失败] ${label} 返回非 JSON 响应`);
  }
  if (!body || typeof body !== 'object') {
    throw new Error(
      `[probe 失败] ${label} 返回非对象 JSON 响应: ${text.slice(0, 200)}`,
    );
  }
  if (isExpress) {
    // Express 旧版 ResultJson 约定：code === 0 为业务失败；成功时 status === "success"、flag === true 或 code !== 0（如 1）
    const expressOk =
      body.code !== 0 &&
      (body.status === 'success' ||
        body.flag === true ||
        (typeof body.code === 'number' && body.code > 0));
    if (!expressOk) {
      throw new Error(
        `[probe 失败] ${label} Express 业务状态异常: ${text.slice(0, 200)}`,
      );
    }
  } else if (body.code !== 0) {
    throw new Error(
      `[probe 失败] ${label} NestJS 业务 code !== 0: ${text.slice(0, 200)}`,
    );
  }
  return Buffer.byteLength(text, 'utf8');
}

function summarizeResult(res) {
  const total2xx = res['2xx'] ?? 0;
  const non2xx = res.non2xx ?? 0;
  const errors = (res.errors ?? 0) + (res.timeouts ?? 0);
  const durationSec = res.duration || 1;
  // 有效吞吐按 2xx 成功响应计算，避免 500 报错虚高 RPS
  const effectiveRps = Number((total2xx / durationSec).toFixed(1));
  return {
    rpsAvg: Number((res.requests?.average ?? 0).toFixed(1)),
    effectiveRps,
    p50Ms: Number((res.latency?.p50 ?? 0).toFixed(2)),
    p90Ms: Number((res.latency?.p90 ?? 0).toFixed(2)),
    p99Ms: Number((res.latency?.p99 ?? 0).toFixed(2)),
    avgLatencyMs: Number((res.latency?.average ?? 0).toFixed(2)),
    total2xx,
    non2xx,
    errors,
    timeouts: res.timeouts ?? 0,
    throughputKBps: Number(((res.throughput?.average ?? 0) / 1024).toFixed(1)),
  };
}

function buildScenarios(opts) {
  const encodedProductId = encodeURIComponent(opts.productId);
  const encodedKeyword = encodeURIComponent(opts.keyword);
  const nestDbPreferredUrl = opts.nestDbUrl || opts.nestRedisUrl;

  const scenarios = [
    {
      id: 'product-detail',
      name: '商品详情（热点单查）',
      targets: [
        opts.expressUrl
          ? {
              key: 'express',
              label: 'Express 4（无连接池/无缓存）',
              url: `${opts.expressUrl}/api/productInfo/findProductById/${encodedProductId}`,
              isExpress: true,
            }
          : null,
        opts.nestDbUrl
          ? {
              key: 'nest-db',
              label: 'NestJS 12（Prisma 连接池，无缓存）',
              url: `${opts.nestDbUrl}/products/${encodedProductId}`,
              isExpress: false,
            }
          : null,
        opts.nestRedisUrl
          ? {
              key: 'nest-redis',
              label: 'NestJS 12（Redis Cache-Aside）',
              url: `${opts.nestRedisUrl}/products/${encodedProductId}`,
              isExpress: false,
            }
          : null,
      ].filter(Boolean),
    },
    {
      id: 'product-list',
      name: '商品分页列表（第 1 页）',
      targets: [
        opts.expressUrl
          ? {
              key: 'express',
              label: 'Express 4（无连接池）',
              url: `${opts.expressUrl}/api/productInfo/getAllListForPage?pageIndex=1`,
              isExpress: true,
            }
          : null,
        nestDbPreferredUrl
          ? {
              key: 'nest',
              label: 'NestJS 12（Prisma 连接池 + 索引）',
              url: `${nestDbPreferredUrl}/products?page=1&pageSize=10`,
              isExpress: false,
            }
          : null,
      ].filter(Boolean),
    },
    {
      id: 'product-search',
      name: `商品关键字搜索（${opts.keyword}）`,
      targets: [
        opts.expressUrl
          ? {
              key: 'express',
              label: 'Express 4（OR LIKE + console.log）',
              url: `${opts.expressUrl}/api/productInfo/queryByKeyword?keyword=${encodedKeyword}&pageIndex=1`,
              isExpress: true,
            }
          : null,
        nestDbPreferredUrl
          ? {
              key: 'nest',
              label: 'NestJS 12（ngram 全文索引）',
              url: `${nestDbPreferredUrl}/products?keyword=${encodedKeyword}&page=1&pageSize=10`,
              isExpress: false,
            }
          : null,
      ].filter(Boolean),
    },
    {
      id: 'classifications',
      name: '商品分类查询（全量/树）',
      targets: [
        opts.expressUrl
          ? {
              key: 'express',
              label: 'Express 4（getAllList）',
              url: `${opts.expressUrl}/api/productClassfication/getAllList`,
              isExpress: true,
            }
          : null,
        nestDbPreferredUrl
          ? {
              key: 'nest',
              label: 'NestJS 12（classifications/tree）',
              url: `${nestDbPreferredUrl}/classifications/tree`,
              isExpress: false,
            }
          : null,
      ].filter(Boolean),
    },
  ];

  return scenarios.filter((s) => s.targets.length > 0);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(
      `参数错误：${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }

  if (!opts.expressUrl && !opts.nestDbUrl && !opts.nestRedisUrl) {
    console.error(
      '错误：请至少提供一个目标服务地址（--express-url / --nest-db-url / --nest-redis-url）。使用 --help 查看示例。',
    );
    process.exit(1);
  }
  if (
    !Number.isFinite(opts.duration) ||
    opts.duration <= 0 ||
    !Number.isFinite(opts.warmup) ||
    opts.warmup < 0
  ) {
    console.error(
      '错误：duration 必须为有限正数，warmup 必须为有限非负数。',
    );
    process.exit(1);
  }

  const scenarios = buildScenarios(opts);
  const records = [];

  console.log(
    `开始压测：connections=${opts.connections.join(',')} duration=${opts.duration}s warmup=${opts.warmup}s productId=${opts.productId} keyword=${opts.keyword}`,
  );

  for (const scenario of scenarios) {
    console.log(`\n=== 场景：${scenario.name} ===`);
    for (const target of scenario.targets) {
      const payloadBytes = await probeEndpoint(
        `${scenario.id}/${target.key}`,
        target.url,
        target.isExpress,
      );
      if (opts.warmup > 0) {
        await runAutocannon(
          target.url,
          Math.min(opts.connections[0], 10),
          opts.warmup,
        );
      }
      for (const conn of opts.connections) {
        const raw = await runAutocannon(target.url, conn, opts.duration);
        const summary = summarizeResult(raw);
        records.push({
          scenarioId: scenario.id,
          scenarioName: scenario.name,
          targetKey: target.key,
          targetLabel: target.label,
          url: target.url,
          connections: conn,
          durationSeconds: opts.duration,
          payloadBytes,
          ...summary,
        });
        console.log(
          `  [${target.label}] c=${conn} -> 有效RPS=${summary.effectiveRps} (总RPS=${summary.rpsAvg}) | p50=${summary.p50Ms}ms p90=${summary.p90Ms}ms p99=${summary.p99Ms}ms | 2xx=${summary.total2xx} non2xx=${summary.non2xx} err=${summary.errors}`,
        );
      }
    }
  }

  console.log('\n### 汇总 Markdown 表格\n');
  console.log(
    '| 场景 | 并发 | 目标 | 有效 RPS (2xx/s) | Avg (ms) | P50 (ms) | P90 (ms) | P99 (ms) | 2xx | non2xx / err |',
  );
  console.log('|---|---:|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const row of records) {
    console.log(
      `| ${row.scenarioName} | ${row.connections} | ${row.targetLabel} | ${row.effectiveRps} | ${row.avgLatencyMs} | ${row.p50Ms} | ${row.p90Ms} | ${row.p99Ms} | ${row.total2xx} | ${row.non2xx} / ${row.errors} |`,
    );
  }

  if (opts.jsonOut) {
    writeFileSync(
      opts.jsonOut,
      JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          nodeVersion: process.version,
          options: opts,
          records,
        },
        null,
        2,
      ),
      'utf8',
    );
    console.log(`\n已输出原始 JSON 结果：${opts.jsonOut}`);
  }
}

await main();
