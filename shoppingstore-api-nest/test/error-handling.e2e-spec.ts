import { Controller, Get, InternalServerErrorException } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { Public } from '../src/auth/decorators/public.decorator.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

@Controller('error-probe')
class ErrorProbeController {
  @Public()
  @Get('crash')
  crash(): never {
    throw new Error('mysql://root:super-secret@127.0.0.1/shopping_store boom');
  }

  @Public()
  @Get('prisma-unique')
  prismaUnique(): never {
    throw Object.assign(new Error('Unique constraint failed on uk_account'), {
      code: 'P2002',
    });
  }

  @Public()
  @Get('internal-safe')
  internalSafe(): never {
    throw new InternalServerErrorException('订单金额数据异常');
  }
}

describe('Global Exception Filter & Request Tracking (e2e)', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'e2e-error-filter-secret-at-least-32-chars');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ErrorProbeController],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('返回极简对称 3 字段错误体，透传合法 x-request-id 并在非法头时自动生成 UUID', async () => {
    const res400 = await request(app.getHttpServer())
      .post('/auth/login')
      .set('x-request-id', 'trace-client-001')
      .send({})
      .expect(400);

    expect(res400.headers['x-request-id']).toBe('trace-client-001');
    expect(Object.keys(res400.body as Record<string, unknown>)).toEqual([
      'code',
      'data',
      'message',
    ]);
    expect(res400.body.code).toBe(400);
    expect(res400.body.data).toBeNull();
    expect(typeof res400.body.message).toBe('string');
    expect((res400.body.message as string).length).toBeGreaterThan(0);

    const res401 = await request(app.getHttpServer())
      .get('/cart')
      .set('x-request-id', 'bad header with spaces')
      .expect(401);

    expect(res401.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(res401.body).toEqual({
      code: 401,
      data: null,
      message: expect.any(String),
    });
  });

  it('在 Swagger 和请求体解析前建立请求追踪', async () => {
    await request(app.getHttpServer())
      .get('/docs-json')
      .set('x-request-id', 'trace-docs')
      .expect(200)
      .expect('x-request-id', 'trace-docs');
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .set('x-request-id', 'trace-json')
      .send('{')
      .expect(400)
      .expect('x-request-id', 'trace-json');
  });

  it('跨域响应暴露 x-request-id 响应头供浏览器脚本读取', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({})
      .expect(400);

    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['access-control-expose-headers']).toContain(
      'x-request-id',
    );
  });

  it('对未知 500 异常对外脱敏，对 Prisma P2002 映射 409，并保留显式业务安全提示', async () => {
    const crashRes = await request(app.getHttpServer())
      .get('/error-probe/crash')
      .expect(500);

    expect(crashRes.headers['x-request-id']).toBeTruthy();
    expect(crashRes.body).toEqual({
      code: 500,
      data: null,
      message: '服务器内部错误',
    });
    expect(JSON.stringify(crashRes.body)).not.toContain('super-secret');

    const conflictRes = await request(app.getHttpServer())
      .get('/error-probe/prisma-unique')
      .expect(409);

    expect(conflictRes.body).toEqual({
      code: 409,
      data: null,
      message: '数据冲突，记录已存在',
    });

    const safe500Res = await request(app.getHttpServer())
      .get('/error-probe/internal-safe')
      .expect(500);

    expect(safe500Res.body).toEqual({
      code: 500,
      data: null,
      message: '订单金额数据异常',
    });
  });
});
