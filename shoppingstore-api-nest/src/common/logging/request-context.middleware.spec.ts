import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { Response } from 'express';
import {
  createPinoInstance,
  PinoLoggerService,
} from './pino-logger.service.js';
import { getRequestId, sanitizeRequestId } from './request-context.js';
import {
  RequestContextMiddleware,
  type RequestWithContext,
} from './request-context.middleware.js';

describe('RequestContextMiddleware', () => {
  it('校验并透传合法 x-request-id，非法值自动替换为 UUID', () => {
    expect(sanitizeRequestId('req_123-abc.1')).toBe('req_123-abc.1');
    const generated = sanitizeRequestId('bad id with spaces\r\n');
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('在请求生命周期内注入 requestId 并在响应结束时输出不含查询串的结构化访问日志', () => {
    const lines: Record<string, unknown>[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (line.trim()) {
          lines.push(JSON.parse(line) as Record<string, unknown>);
        }
      }
    });

    const logger = PinoLoggerService.fromPino(
      createPinoInstance({ level: 'debug', destination: stream }),
    );
    const middleware = new RequestContextMiddleware(logger);

    const emitter = new EventEmitter();
    const headers = new Map<string, string>();
    const req = {
      method: 'GET',
      path: '/12',
      originalUrl: '/uploads/products/12.png?password=leak#frag',
      headers: {
        'x-request-id': 'client-trace-99',
      },
      user: { userId: 8 },
    } as unknown as RequestWithContext;
    const res = Object.assign(emitter, {
      statusCode: 200,
      setHeader: vi.fn((k: string, v: string) => headers.set(k, v)),
    }) as unknown as Response;

    let observedRequestId: string | undefined;
    middleware.use(req, res, () => {
      observedRequestId = getRequestId();
      emitter.emit('finish');
    });

    expect(observedRequestId).toBe('client-trace-99');
    expect(req.requestId).toBe('client-trace-99');
    expect(headers.get('x-request-id')).toBe('client-trace-99');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      event: 'http_request',
      requestId: 'client-trace-99',
      method: 'GET',
      path: '/uploads/products/12.png',
      statusCode: 200,
      userId: 8,
    });
    expect(JSON.stringify(lines[0])).not.toContain('password=leak');
  });
});
