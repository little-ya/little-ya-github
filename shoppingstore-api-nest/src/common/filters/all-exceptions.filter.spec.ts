import { PassThrough } from 'node:stream';
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import {
  createPinoInstance,
  PinoLoggerService,
} from '../logging/pino-logger.service.js';
import { runWithRequestContext } from '../logging/request-context.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createMockHost(options?: {
  method?: string;
  path?: string;
  requestId?: string;
  userId?: number;
}) {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let jsonBody: unknown;

  const req = {
    method: options?.method ?? 'POST',
    path: options?.path ?? '/orders',
    originalUrl: options?.path ?? '/orders?token=secret',
    requestId: options?.requestId,
    user: options?.userId ? { userId: options.userId } : undefined,
  };

  const res = {
    headersSent: false,
    setHeader: vi.fn((key: string, value: string) => {
      headers.set(key.toLowerCase(), value);
    }),
    getHeader: vi.fn((key: string) => headers.get(key.toLowerCase())),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((body: unknown) => {
      jsonBody = body;
      return res;
    }),
  };

  const host = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;

  return {
    host,
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeader: (key: string) => headers.get(key.toLowerCase()),
  };
}

function createCaptureLogger() {
  const lines: Record<string, unknown>[] = [];
  const stream = new PassThrough();
  stream.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim()) {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
    }
  });
  const pinoInstance = createPinoInstance({
    level: 'debug',
    destination: stream,
  });
  return {
    logger: PinoLoggerService.fromPino(pinoInstance),
    lines,
  };
}

describe('AllExceptionsFilter', () => {
  it('返回极简对称 3 字段错误体并在响应头和日志中附带 x-request-id', () => {
    const { logger, lines } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);
    const mock = createMockHost({
      method: 'GET',
      path: '/products/999',
      requestId: 'req-abc-123',
      userId: 7,
    });

    filter.catch(new NotFoundException('商品不存在'), mock.host);

    expect(mock.getStatus()).toBe(404);
    expect(mock.getHeader('x-request-id')).toBe('req-abc-123');
    expect(mock.getBody()).toEqual({
      code: 404,
      data: null,
      message: '商品不存在',
    });
    expect(Object.keys(mock.getBody() as Record<string, unknown>)).toEqual([
      'code',
      'data',
      'message',
    ]);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'warn',
      event: 'http_exception',
      requestId: 'req-abc-123',
      path: '/products/999',
      statusCode: 404,
      userId: 7,
    });
  });

  it('将 ValidationPipe 数组错误去重后以中文分号拼接为单条可读 message', () => {
    const { logger } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);
    const mock = createMockHost();

    filter.catch(
      new BadRequestException({
        statusCode: 400,
        message: [
          'count 必须是正整数',
          'address_id 不能为空',
          'count 必须是正整数',
        ],
        error: 'Bad Request',
      }),
      mock.host,
    );

    expect(mock.getStatus()).toBe(400);
    expect(mock.getBody()).toEqual({
      code: 400,
      data: null,
      message: 'count 必须是正整数；address_id 不能为空',
    });
  });

  it('将 Prisma P2025 / P2002 映射为 404 / 409：响应不暴露表名或 SQL，原始错误仅写入服务端 warn 日志', () => {
    const { logger, lines } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);

    const mock404 = createMockHost();
    filter.catch(
      { code: 'P2025', message: 'Record to update not found in shopping_car' },
      mock404.host,
    );
    expect(mock404.getStatus()).toBe(404);
    expect(mock404.getBody()).toEqual({
      code: 404,
      data: null,
      message: '资源不存在',
    });

    const mock409 = createMockHost();
    filter.catch(
      { code: 'P2002', message: 'Unique constraint failed on uk_order_no' },
      mock409.host,
    );
    expect(mock409.getStatus()).toBe(409);
    expect(mock409.getBody()).toEqual({
      code: 409,
      data: null,
      message: '数据冲突，记录已存在',
    });

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      level: 'warn',
      statusCode: 404,
      prismaCode: 'P2025',
      originalErrorMessage: 'Record to update not found in shopping_car',
    });
    expect(lines[1]).toMatchObject({
      level: 'warn',
      statusCode: 409,
      prismaCode: 'P2002',
      originalErrorMessage: 'Unique constraint failed on uk_order_no',
    });
  });

  it('对未知异常返回 500 并对外脱敏，同时将堆栈和 requestId 写入 error 日志', () => {
    const { logger, lines } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);
    const mock = createMockHost({ path: '/orders' });

    runWithRequestContext({ requestId: 'ctx-req-500' }, () => {
      filter.catch(
        new Error('mysql://root:secret@127.0.0.1 connection refused'),
        mock.host,
      );
    });

    expect(mock.getStatus()).toBe(500);
    expect(mock.getHeader('x-request-id')).toBe('ctx-req-500');
    expect(mock.getBody()).toEqual({
      code: 500,
      data: null,
      message: '服务器内部错误',
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'error',
      event: 'http_exception',
      requestId: 'ctx-req-500',
      statusCode: 500,
    });
    expect(lines[0].err).toBeDefined();
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  it('不会把未匹配路由的查询参数和 Prisma 连接信息写入日志', () => {
    const { logger, lines } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);
    const mock = createMockHost({
      method: 'GET',
      path: '/missing?token=probeValue',
    });
    filter.catch(
      new NotFoundException('Cannot GET /missing?token=probeValue'),
      mock.host,
    );
    filter.catch(
      { code: 'P2002', message: 'mysql://db:probeValue@localhost/db' },
      createMockHost().host,
    );
    expect(JSON.stringify(lines)).not.toContain('probeValue');
    expect(JSON.stringify(mock.getBody())).not.toContain('probeValue');
  });

  it('将默认英文 InternalServerErrorException 归整为中文脱敏提示，保留显式业务安全提示', () => {
    const { logger } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);

    const mockDefault = createMockHost();
    filter.catch(new InternalServerErrorException(), mockDefault.host);
    expect(mockDefault.getBody()).toEqual({
      code: 500,
      data: null,
      message: '服务器内部错误',
    });

    const mockExplicit = createMockHost();
    filter.catch(
      new InternalServerErrorException('订单金额数据异常'),
      mockExplicit.host,
    );
    expect(mockExplicit.getBody()).toEqual({
      code: 500,
      data: null,
      message: '订单金额数据异常',
    });

    const mockConflict = createMockHost();
    filter.catch(new ConflictException('商品库存不足'), mockConflict.host);
    expect(mockConflict.getStatus()).toBe(409);
    expect(mockConflict.getBody()).toEqual({
      code: 409,
      data: null,
      message: '商品库存不足',
    });
  });

  it('当响应头已发送（headersSent=true）时只写日志不重复写状态码与响应体', () => {
    const { logger, lines } = createCaptureLogger();
    const filter = new AllExceptionsFilter(logger);
    const mock = createMockHost({ path: '/uploads/a.png' });
    mock.res.headersSent = true;

    filter.catch(new Error('client aborted'), mock.host);

    expect(mock.res.status).not.toHaveBeenCalled();
    expect(mock.res.json).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 'error', statusCode: 500 });
  });
});
