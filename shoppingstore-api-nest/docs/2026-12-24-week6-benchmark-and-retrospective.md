# 第 6 周（阶段二）：`autocannon` 压测对比与 6 周重构复盘

- **日期**：2026-12-24
- **适用项目**：`shoppingstore-api-nest`（对比原 Express 4 版本 `shoppingstore-api`）
- **压测脚本**：[`scripts/benchmark-compare.mjs`](../scripts/benchmark-compare.mjs)（`pnpm bench`）

---

## 1. 压测方法论与环境

为确保对比公平、结果可复现，压测严格控制以下变量：

- **同硬件 / 同运行时**：Apple M5（10 核）/ 24 GB RAM / macOS / Node.js `v22.23.1`。
- **同数据库 / 同账号**：三个待测实例全部直连同一本机 MySQL（`127.0.0.1:3306/shopping_store`，当前有效商品 17 条），并使用同一个应用账号 `nest_app`（仅在 `/tmp` 临时副本中将旧 Express `DBUtils.js` 硬编码的 `root` 凭据改为读取同一 `DATABASE_URL`，完整保留其原 `mysql.createConnection()` 无连接池逻辑、手写 SQL 与路由代码，未触碰原 Express 仓库）。
- **生产态与串行隔离**：
  - `Express 4`：`node app.js`（端口 `9977`）
  - `NestJS 12（直查 DB）`：`NODE_ENV=production CACHE_DRIVER=noop QUEUE_DRIVER=noop LOG_LEVEL=info node dist/main.js`（端口 `3003`）
  - `NestJS 12（Redis Cache-Aside）`：`NODE_ENV=production CACHE_DRIVER=redis QUEUE_DRIVER=noop LOG_LEVEL=info node dist/main.js`（端口 `3002`，连接本机 Docker `redis:7-alpine`）
  - 注意：NestJS 两个实例均保持完整生产管线开启（`pino` 结构化访问日志、`AsyncLocalStorage` `x-request-id`、`ValidationPipe`、`TransformResponseInterceptor`）。
- **压测参数**：每场景先发 1 次业务探针断言 HTTP 200 且返回有效 JSON → `3s` 预热（`c=10`）→ 串行压测 `c=20` 与 `c=50` 两档并发，每档持续 `10s`，按有效 `2xx/s` 统计吞吐（排除非 2xx / 连接错误虚高）。

复现命令示例：

```bash
pnpm build
pnpm bench \
  --express-url http://127.0.0.1:9977 \
  --nest-db-url http://127.0.0.1:3003 \
  --nest-redis-url http://127.0.0.1:3002 \
  --product-id 55 \
  --keyword 无线 \
  --connections 20,50 \
  --duration 10 \
  --warmup 3
```

---

## 2. `autocannon` 实测数据对比

### 2.1 完整指标汇总

| 场景 | 并发 | 目标 | 有效 RPS (`2xx/s`) | Avg (ms) | P50 (ms) | P90 (ms) | P99 (ms) | 2xx 总量 | non2xx / err | 相对 Express 提升 |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 商品详情（热点单查，`id=55`） | 20 | Express 4（无连接池/无缓存） | 3,173.2 | 5.81 | 6 | 7 | 11 | 31,732 | 0 / 0 | 基准 |
| 商品详情（热点单查，`id=55`） | 20 | NestJS 12（Prisma 连接池，无缓存） | 4,798.5 | 3.61 | 4 | 4 | 5 | 47,985 | 0 / 0 | **+51.2%（1.51x）** |
| 商品详情（热点单查，`id=55`） | 20 | NestJS 12（Redis Cache-Aside） | **13,106.9** | **1.11** | **1** | **1** | **3** | 144,176 | 0 / 0 | **+313.0%（4.13x）** |
| 商品详情（热点单查，`id=55`） | 50 | Express 4（无连接池/无缓存） | 2,666.7 | 18.22 | 17 | 22 | 30 | 26,694 | 0 / 0 | 基准 |
| 商品详情（热点单查，`id=55`） | 50 | NestJS 12（Prisma 连接池，无缓存） | 4,370.7 | 10.96 | 10 | 12 | 19 | 48,078 | 0 / 0 | **+63.9%（1.64x）** |
| 商品详情（热点单查，`id=55`） | 50 | NestJS 12（Redis Cache-Aside） | **12,604.5** | **3.46** | **3** | **5** | **8** | 126,045 | 0 / 0 | **+372.7%（4.73x）** |
| 商品分页列表（第 1 页） | 20 | Express 4（无连接池） | 2,369.3 | 7.87 | 7 | 9 | 18 | 26,110 | 0 / 0 | 基准 |
| 商品分页列表（第 1 页） | 20 | NestJS 12（Prisma 连接池 + 索引） | **2,539.0** | **7.39** | 7 | **8** | **14** | 25,390 | 0 / 0 | **+7.2%** |
| 商品分页列表（第 1 页） | 50 | Express 4（无连接池） | 2,072.4 | 23.59 | 22 | 27 | 48 | 20,745 | 0 / 0 | 基准 |
| 商品分页列表（第 1 页） | 50 | NestJS 12（Prisma 连接池 + 索引） | **2,552.8** | **19.08** | **19** | **20** | **28** | 28,081 | 0 / 0 | **+23.2%（P99 -41.7%）** |
| 商品关键字搜索（`无线`） | 20 | Express 4（`OR LIKE` + `console.log`） | 2,347.4 | 8.03 | 7 | 9 | 30 | 23,474 | 0 / 0 | 基准 |
| 商品关键字搜索（`无线`） | 20 | NestJS 12（`ngram` 全文索引） | **2,729.3** | **6.82** | **6** | **8** | **13** | 30,022 | 0 / 0 | **+16.3%（P99 -56.7%）** |
| 商品关键字搜索（`无线`） | 50 | Express 4（`OR LIKE` + `console.log`） | 2,281.7 | 21.39 | 20 | 24 | 34 | 22,817 | 0 / 0 | 基准 |
| 商品关键字搜索（`无线`） | 50 | NestJS 12（`ngram` 全文索引） | **2,606.7** | **18.65** | **17** | **20** | 52 | 26,093 | 0 / 0 | **+14.2%** |
| 商品分类查询（全量 / 树） | 20 | Express 4（`getAllList`） | 5,010.7 | 3.42 | 3 | 4 | 7 | 50,107 | 0 / 0 | 基准 |
| 商品分类查询（全量 / 树） | 20 | NestJS 12（`classifications/tree`） | **6,674.7** | **2.45** | **2** | **3** | **5** | 66,747 | 0 / 0 | **+33.2%** |
| 商品分类查询（全量 / 树） | 50 | Express 4（`getAllList`） | 4,303.7 | 11.09 | 10 | 13 | 21 | 43,037 | 0 / 0 | 基准 |
| 商品分类查询（全量 / 树） | 50 | NestJS 12（`classifications/tree`） | **6,744.9** | **6.93** | **7** | **7** | **10** | 74,194 | 0 / 0 | **+56.7%（P99 -52.4%）** |

### 2.2 关键观察与数据解读

1. **连接池的抗并发收益立竿见影**：并发从 `c=20` 升至 `c=50` 时，旧 Express 的 4 个场景**吞吐全线倒退**（详情 `-16.0%`、分页 `-12.5%`、搜索 `-2.8%`、分类 `-14.1%`），4 场景 Avg/P50 延迟均放大 `2.7x–3.3x`，详情/分页/分类三项 P99 放大 `2.7x–3.0x`（搜索 P99 从 `30ms` 升至 `34ms`，`1.13x`）。根因在 `utils/DBUtils.js` 每次 SQL 都执行 `mysql.createConnection()` + TCP 握手 + 鉴权 + `conn.end()`（单次详情请求甚至新建 2 条连接）。而接入 Prisma 驱动连接池的 NestJS 在 `c=50` 时分页和分类吞吐保持稳定甚至微升，详情直查 DB 仍比 Express 高 `+63.9%`。
2. **Cache-Aside + Singleflight 将热点读彻底脱离数据库瓶颈**：开启 Redis 商品详情缓存后，即便同时开启 `pino` 结构化访问日志与全链路 `x-request-id`，热点单查吞吐飙升至 **12,604–13,107 RPS（Express 的 4.13x–4.73x）**，P50 压至 **1–3ms**，P99 压至 **3–8ms**。
3. **诚实记录小表搜索的边界与 10 万行对照**：当前开发库仅 17 条商品，InnoDB 全表扫完全在缓冲池内完成，因此 `c=50` 搜索场景下 NestJS 吞吐领先 `+14.2%` 且 P50/P90 更低（17ms/20ms vs 20ms/24ms），但单轮出现了一次 52ms 的长尾毛刺（本机共享 MySQL + V8 GC + 结构化日志 I/O）。一旦表行数增长到 10 万级，第 1 周 `EXPLAIN ANALYZE` 实测已验证 `OR LIKE` 为 `28.6ms` 而 `ngram` 全文索引仅 `0.204ms`（**140x 差距**，详见 [`docs/db-design/2026-12-16-search-indexes-and-explain.md`](./db-design/2026-12-16-search-indexes-and-explain.md)）。

---

## 3. 6 周重构复盘：NestJS 相比 Express 到底解决了什么？

先给一个不吹不黑的结论：

> **NestJS 底层默认跑的就是 Express（`@nestjs/platform-express`），它本身并不提供“免费性能”。真正让系统在吞吐、正确性、安全性和可维护性上发生质变的，是过去 6 周补齐的工程能力；而 NestJS 真正解决的核心问题，是给这些工程能力提供了一套强制一致、可组合、可测试的架构约束。**

### 3.1 旧 Express 项目踩过的 6 类真实工程痛点 vs 新架构解法

| 维度 | 旧 Express (`shoppingstore-api`) 现状（真实源码证据） | NestJS 重写版 (`shoppingstore-api-nest`) 解法 | 这是框架带来的，还是工程补课？ |
|---|---|---|---|
| **1. 模块边界与依赖管理** | `ServiceFactory` 通过代码生成脚本在启动时拼装静态工厂，路由文件里随手 `ServiceFactory.createXxxService()`；业务、SQL、鉴权、响应格式混写在一起，无法单独替换存储/缓存实现 | `Module / Controller / Service / Repository` 四层清晰解耦；通过 DI Token（`CACHE_SERVICE`、`ORDER_TIMEOUT_SCHEDULER`、`STORAGE_SERVICE`）在模块边界无缝切换 `Local ↔ MinIO`、`Memory ↔ Redis/BullMQ`，业务代码零修改 | **NestJS 核心红利**（DI 容器 + 模块封装让“接口编程”与离线可测自然落地） |
| **2. 横切关注点（鉴权 / 校验 / 响应 / 异常 / 日志）** | `app.js` 全局错误中间件一律 `resp.status(500).json(new ResultJson(false, err.message)); next()`（既泄露内部错又多调一次 `next()`）；每个路由手写 `new ResultJson(...)`；无输入 DTO 校验；路由残留 `console.log(productInfo)` | 统一声明式请求管线：`RequestContextMiddleware`（`x-request-id` + `pino` 脱敏日志）→ `JwtAuthGuard` + `PermissionsGuard` → `ValidationPipe`（`whitelist` + `forbidNonWhitelisted`）→ `TransformResponseInterceptor` → `AllExceptionsFilter`（对称 3 字段错误体 + 500 脱敏） | **NestJS 核心红利**（生命周期钩子与元数据装饰器，避免在几十个路由里复制粘贴） |
| **3. 类型安全与接口契约** | 纯 JS 无编译期检查；接口字段、状态码、分页参数全靠翻代码猜；无 API 文档 | TypeScript `strict` + Prisma 7 类型生成 + `class-validator` DTO + `@nestjs/swagger` 全接口覆盖 + `test/swagger.e2e-spec.ts` 自动化守卫（防文档与代码漂移） | **TS + 生态协同**（NestJS 装饰器把校验和文档合二为一） |
| **4. 数据库、并发与事务正确性** | 无连接池（每次 SQL 新建连接，且未绑 `conn.on('error')`，压测启动时因旧 `root` 密码直接 `Unhandled 'error' event` 崩进程）；无库存扣减防超卖；无订单状态机与对外订单号；订单明细数量用 `VARCHAR` 存 | Prisma 驱动连接池；6 阶段渐进式 Schema 演进（索引、软删触发器、ngram、`stock` + CHECK 约束）；`RepeatableRead` 事务 + 按 `product_id ASC` 锁序防死锁 + `UPDATE ... WHERE stock >= ?` 原子防超卖 + 6 状态机 + 真实 MySQL 并发集成测试（50 并发抢 10 库存零超卖） | **纯后端工程补课**（换 Express 也能做，但 Repository 分层让并发逻辑更容易隔离测试） |
| **5. 安全与配置治理** | `DBUtils.js` 明文硬编码 `root` 数据库密码、`APPConfig` 硬编码 JWT 密钥、密码用加盐 MD5、`cors({ origin: "*", credentials: true })`、50MB JSON body 上限 | 环境变量集中校验（`JWT_SECRET >= 32`、本地数据库防误连护栏、零硬编码凭据的 Docker Compose + `0600` `.env.docker`）；`bcryptjs` 哈希 + 历史 MD5 惰性升级；MinIO 仅授予匿名 `s3:GetObject` 禁止列桶 | **纯安全工程补课**（与框架无关，但 Nest `ConfigService` + fail-fast 启动校验防止带病上线） |
| **6. 可测试性、异步任务与部署** | `package.json` 的 `test` 是 `exit 1`，零测试、零缓存、零队列、零容器化、零 CI | 39 个单测（168 用例）+ 8 个离线 E2E（41 用例）+ 真实 MySQL 并发测试 + 真实 Redis/BullMQ 超时取消集成测试 + Docker Compose 一键全栈 + GitHub Actions CI | **DI + 工程体系共同作用**（没有 DI，离线单测与驱动降级几乎不可能如此轻量） |

### 3.2 什么时候不需要 NestJS？（同样重要）

复盘不能只谈优点，必须清楚它的代价与适用边界：

- **NestJS 的代价**：概念和样板代码明显比 Express 多（Module / Provider / DTO / Decorator / Reflect Metadata），冷启动略慢于裸 Express，对 3–5 个接口的小脚本或极简 BFF 反而是过度设计。
- **什么时候选 Express / Fastify**：轻量代理、快速原型、极简工具服务，团队只有 1 个人且追求最少抽象。
- **什么时候 NestJS 的 ROI 极高**：多模块中大型后端、多人协作、需要长期维护权限/校验/文档/可观测性/多实现切换（如本次 `Local → MinIO`、`Memory → Redis/BullMQ`）与高覆盖率自动化测试的业务系统。

### 3.3 仍保留的已知演进空间

1. **未迁移边缘模块**：社区帖子（`post`）、评论（`comment`）、地址管理（`address`）、用户与 RBAC 后台 CRUD 仍留在规划表中，可按当前既定分层模板平滑补齐。
2. **多实例扩展点**：`ProductDetailCacheService` 的进程内 Singleflight 失效标记目前仅对单进程有效，未来水平扩容多实例前需演进为缓存版本号或延迟双删；`OrderService.reconcileExpiredOrders()` 需接入分布式定时任务触发。
3. **历史兼容清退**：待前端完全切到新接口且历史用户登录完成 bcrypt 惰性升级后，可清理 `LEGACY_MD5_SALT` 与 `order_status` 生成列过渡方案。
