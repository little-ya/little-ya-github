import type { NestExpressApplication } from '@nestjs/platform-express';
import type { OpenAPIObject, OperationObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp, createSwaggerDocument } from '../src/app-setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

const EXPECTED_OPERATIONS: Array<{
  path: string;
  method: (typeof HTTP_METHODS)[number];
  isPublic?: boolean;
  requiresPermission?: boolean;
}> = [
  { path: '/', method: 'get', isPublic: true },
  { path: '/auth/register', method: 'post', isPublic: true },
  { path: '/auth/login', method: 'post', isPublic: true },
  { path: '/auth/me', method: 'get' },
  { path: '/users/me', method: 'patch' },
  { path: '/users/me/avatar', method: 'post' },
  { path: '/users/me/password', method: 'post' },
  { path: '/users/password-reset/request', method: 'post', isPublic: true },
  { path: '/users/password-reset/confirm', method: 'post', isPublic: true },
  { path: '/admin/users', method: 'get', requiresPermission: true },
  { path: '/admin/users/avatar', method: 'post', requiresPermission: true },
  { path: '/admin/users/{id}', method: 'get', requiresPermission: true },
  { path: '/admin/users', method: 'post', requiresPermission: true },
  { path: '/admin/users/{id}', method: 'patch', requiresPermission: true },
  { path: '/admin/users/{id}', method: 'delete', requiresPermission: true },
  { path: '/admin/users/{id}/roles', method: 'get', requiresPermission: true },
  { path: '/admin/users/{id}/roles', method: 'put', requiresPermission: true },
  { path: '/admin/roles', method: 'get', requiresPermission: true },
  { path: '/admin/roles/all', method: 'get', requiresPermission: true },
  { path: '/admin/roles/{id}', method: 'get', requiresPermission: true },
  { path: '/admin/roles', method: 'post', requiresPermission: true },
  { path: '/admin/roles/{id}', method: 'patch', requiresPermission: true },
  { path: '/admin/roles/{id}', method: 'delete', requiresPermission: true },
  {
    path: '/admin/roles/{id}/permissions',
    method: 'get',
    requiresPermission: true,
  },
  {
    path: '/admin/roles/{id}/permissions',
    method: 'put',
    requiresPermission: true,
  },
  { path: '/admin/permissions/tree', method: 'get', requiresPermission: true },
  { path: '/admin/permissions/{id}', method: 'get', requiresPermission: true },
  { path: '/admin/permissions', method: 'post', requiresPermission: true },
  { path: '/admin/permissions/{id}', method: 'patch', requiresPermission: true },
  {
    path: '/admin/permissions/{id}',
    method: 'delete',
    requiresPermission: true,
  },
  { path: '/classifications/tree', method: 'get', isPublic: true },
  { path: '/classifications', method: 'get', isPublic: true },
  { path: '/classifications/{id}', method: 'get', isPublic: true },
  { path: '/classifications', method: 'post', requiresPermission: true },
  { path: '/classifications/{id}', method: 'patch', requiresPermission: true },
  { path: '/classifications/{id}', method: 'delete', requiresPermission: true },
  { path: '/products', method: 'get', isPublic: true },
  { path: '/products/{id}', method: 'get', isPublic: true },
  { path: '/products', method: 'post', requiresPermission: true },
  { path: '/products/{id}', method: 'patch', requiresPermission: true },
  { path: '/products/{id}', method: 'delete', requiresPermission: true },
  { path: '/products/{id}/photos', method: 'post', requiresPermission: true },
  {
    path: '/products/{id}/photos/{photoId}',
    method: 'delete',
    requiresPermission: true,
  },
  { path: '/cart', method: 'get' },
  { path: '/cart/items', method: 'post' },
  { path: '/cart/items/{id}', method: 'patch' },
  { path: '/cart/items/{id}', method: 'delete' },
  { path: '/addresses', method: 'get' },
  { path: '/addresses/default', method: 'get' },
  { path: '/addresses/checked', method: 'get' },
  { path: '/addresses/{id}', method: 'get' },
  { path: '/addresses', method: 'post' },
  { path: '/addresses/{id}', method: 'patch' },
  { path: '/addresses/{id}/default', method: 'post' },
  { path: '/addresses/{id}/check', method: 'post' },
  { path: '/addresses/{id}', method: 'delete' },
  { path: '/orders', method: 'post' },
  { path: '/orders/from-cart', method: 'post' },
  { path: '/orders', method: 'get' },
  { path: '/orders/{orderNo}', method: 'get' },
  { path: '/orders/{orderNo}/pay', method: 'post' },
  { path: '/orders/{orderNo}/cancel', method: 'post' },
  { path: '/orders/{orderNo}/confirm', method: 'post' },
  { path: '/orders/{orderNo}/return', method: 'post' },
  { path: '/admin/orders', method: 'get', requiresPermission: true },
  { path: '/admin/orders/{orderNo}', method: 'get', requiresPermission: true },
  {
    path: '/admin/orders/{orderNo}/ship',
    method: 'post',
    requiresPermission: true,
  },
  {
    path: '/admin/orders/{orderNo}/cancel',
    method: 'post',
    requiresPermission: true,
  },
  {
    path: '/admin/orders/{orderNo}',
    method: 'delete',
    requiresPermission: true,
  },
];

describe('Swagger OpenAPI Full Coverage Guard (e2e)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function bootApp(nodeEnv: string) {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('JWT_SECRET', 'e2e-swagger-guard-secret-at-least-32-chars');
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('CACHE_DRIVER', 'memory');
    vi.stubEnv('QUEUE_DRIVER', 'memory');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const app = moduleRef.createNestApplication<NestExpressApplication>();
    const setup = configureApp(app);
    await app.init();
    return { app, setup };
  }

  it('全量覆盖所有模块路由、鉴权、RBAC 403 与 ApiErrorResponseDto 统一错误模型', async () => {
    const { app, setup } = await bootApp('test');
    try {
      expect(setup.swaggerEnabled).toBe(true);

      const docsJsonRes = await request(app.getHttpServer())
        .get('/docs-json')
        .expect(200);
      const doc = docsJsonRes.body as OpenAPIObject;
      const directDoc = createSwaggerDocument(app);

      expect(doc.components?.schemas?.ApiErrorResponseDto).toBeDefined();
      expect(directDoc.components?.schemas?.ApiErrorResponseDto).toBeDefined();
      expect(doc.components?.schemas?.AddressDto).toBeDefined();

      for (const nullablePath of ['/addresses/default', '/addresses/checked']) {
        const schema = (
          doc.paths[nullablePath]?.get?.responses?.['200'] as {
            content?: {
              'application/json'?: {
                schema?: {
                  nullable?: boolean;
                  allOf?: Array<Record<string, unknown>>;
                  oneOf?: Array<Record<string, unknown>>;
                };
              };
            };
          }
        )?.content?.['application/json']?.schema;
        expect(schema?.nullable).toBe(true);
        expect(schema?.allOf).toEqual([
          { $ref: '#/components/schemas/AddressDto' },
        ]);
        expect(schema?.oneOf).toBeUndefined();
      }

      for (const spec of EXPECTED_OPERATIONS) {
        const pathItem = doc.paths[spec.path];
        expect(pathItem, `Missing path ${spec.path}`).toBeDefined();

        const operation = pathItem?.[spec.method] as
          OperationObject | undefined;
        expect(
          operation,
          `Missing operation ${spec.method.toUpperCase()} ${spec.path}`,
        ).toBeDefined();

        expect(operation?.tags?.length).toBeGreaterThan(0);
        expect(operation?.summary?.trim().length).toBeGreaterThan(0);

        if (!spec.isPublic) {
          expect(
            operation?.security,
            `Missing bearer security on ${spec.method.toUpperCase()} ${spec.path}`,
          ).toContainEqual({ bearer: [] });
          expect(
            operation?.responses?.['401'],
            `Missing 401 response on ${spec.method.toUpperCase()} ${spec.path}`,
          ).toBeDefined();
        }

        if (spec.requiresPermission) {
          expect(
            operation?.responses?.['403'],
            `Missing 403 response on ${spec.method.toUpperCase()} ${spec.path}`,
          ).toBeDefined();
        }

        // 所有 4xx 响应均须引用 ApiErrorResponseDto
        for (const [statusCode, responseObj] of Object.entries(
          operation?.responses ?? {},
        )) {
          if (!statusCode.startsWith('4')) {
            continue;
          }
          const jsonSchema = (
            responseObj as {
              content?: {
                'application/json'?: { schema?: { $ref?: string } };
              };
            }
          ).content?.['application/json']?.schema;
          expect(
            jsonSchema?.$ref,
            `Expected ApiErrorResponseDto on ${spec.method.toUpperCase()} ${spec.path} (${statusCode})`,
          ).toBe('#/components/schemas/ApiErrorResponseDto');
        }
      }
    } finally {
      await app.close();
    }
  });

  it('生产环境 (NODE_ENV=production) 自动关闭 Swagger 文档路由', async () => {
    const { app, setup } = await bootApp('production');
    try {
      expect(setup.swaggerEnabled).toBe(false);
      await request(app.getHttpServer()).get('/docs-json').expect(404);
    } finally {
      await app.close();
    }
  });
});
