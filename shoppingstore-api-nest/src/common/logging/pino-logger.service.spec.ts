import { PassThrough } from 'node:stream';
import {
  createPinoInstance,
  PinoLoggerService,
  resolveLogLevel,
} from './pino-logger.service.js';
import { runWithRequestContext } from './request-context.js';

describe('PinoLoggerService', () => {
  it('解析日志级别：测试环境默认 silent，非测试默认 info，显式合法值优先', () => {
    expect(resolveLogLevel(undefined, 'test', false)).toBe('silent');
    expect(resolveLogLevel(undefined, 'development', true)).toBe('silent');
    expect(resolveLogLevel(undefined, 'production', false)).toBe('info');
    expect(resolveLogLevel('DEBUG', 'test', true)).toBe('debug');
    expect(resolveLogLevel('invalid-level', 'production', false)).toBe('info');
  });

  it('自动注入 AsyncLocalStorage 的 requestId 并对敏感字段脱敏', () => {
    const lines: Record<string, unknown>[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (line.trim()) {
          lines.push(JSON.parse(line) as Record<string, unknown>);
        }
      }
    });

    const service = PinoLoggerService.fromPino(
      createPinoInstance({ level: 'debug', destination: stream }),
    );

    runWithRequestContext({ requestId: 'trace-001', userId: 42 }, () => {
      service.logStructured(
        'info',
        {
          event: 'auth_check',
          authorization: 'Bearer probeValue',
          cookie: 'probeValue',
          password: 'plain-password',
          accessToken: 'jwt-secret-token',
          headers: {
            authorization: 'Bearer secret-jwt',
            cookie: 'sid=123',
          },
        },
        '用户鉴权日志',
      );
      service.log('普通信息', 'TestContext');
    });

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      level: 'info',
      service: 'shoppingstore-api-nest',
      requestId: 'trace-001',
      userId: 42,
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      password: '[REDACTED]',
      accessToken: '[REDACTED]',
      headers: {
        authorization: '[REDACTED]',
        cookie: '[REDACTED]',
      },
      msg: '用户鉴权日志',
    });
    expect(lines[1]).toMatchObject({
      level: 'info',
      requestId: 'trace-001',
      userId: 42,
      context: 'TestContext',
      msg: '普通信息',
    });
  });
});
