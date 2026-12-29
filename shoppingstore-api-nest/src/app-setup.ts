import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { ApiErrorResponseDto } from './common/dto/api-error-response.dto.js';
import { RequestContextMiddleware } from './common/logging/request-context.middleware.js';
import { readStorageConfig } from './storage/storage-config.js';

export interface AppSetupResult {
  swaggerEnabled: boolean;
}

export function createSwaggerDocument(
  app: NestExpressApplication,
): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('ShoppingStore API')
    .setDescription(
      [
        '电商后端 API（NestJS 重写版）。',
        '1. 标准 JSON 成功响应由全局拦截器统一包裹为 `{ code: 0, data, message: "ok" }`，各接口成功响应模型表示 `data` 负载结构。',
        '2. 所有异常响应由全局异常过滤器统一返回极简对称结构 `{ code: <HTTP状态码>, data: null, message }`（500 内部异常已脱敏）。',
        '3. 全链路请求与响应均透传或生成 `x-request-id` 响应头，用于关联服务端 pino 结构化日志。',
      ].join('\n'),
    )
    .setVersion('0.1.0')
    .addTag('health', '服务健康检查')
    .addTag('auth', '用户注册、登录与当前会话鉴权')
    .addTag('users', '用户个人资料、头像、改密与找回密码')
    .addTag('admin-users', '管理端用户 CRUD、头像上传与角色分配')
    .addTag('admin-roles', '管理端角色 CRUD 与角色权限分配')
    .addTag('admin-permissions', '管理端权限树与权限点 CRUD')
    .addTag('classifications', '商品多级分类树与管理')
    .addTag('products', '商品检索、详情（Redis 缓存）、管理与图片上传')
    .addTag('cart', '买家购物车管理')
    .addTag('addresses', '买家收货地址管理')
    .addTag('orders', '买家下单（直接/购物车结算）、查询与状态流转')
    .addTag('admin-orders', '管理端订单查询、发货、取消与终态软删')
    .addBearerAuth()
    .build();

  return SwaggerModule.createDocument(app, swaggerConfig, {
    extraModels: [ApiErrorResponseDto],
  });
}

export function configureApp(app: NestExpressApplication): AppSetupResult {
  // 必须先于 CORS、静态资源、Swagger 和 Nest 的请求体解析器。
  const context = app.get(RequestContextMiddleware);
  app.use(context.use.bind(context));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // 允许前端联调，并暴露 x-request-id 供跨域浏览器脚本读取以关联服务端日志
  app.enableCors({ exposedHeaders: ['x-request-id'] });

  const storageConfig = readStorageConfig(app.get(ConfigService));
  if (storageConfig.driver === 'local') {
    app.useStaticAssets(storageConfig.uploadDir, {
      prefix: storageConfig.publicPrefix,
      dotfiles: 'deny',
      index: false,
      setHeaders: (res: {
        setHeader: (name: string, value: string) => void;
      }) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    });
  }

  const swaggerEnabled = process.env.NODE_ENV !== 'production';
  if (swaggerEnabled) {
    const document = createSwaggerDocument(app);
    SwaggerModule.setup('docs', app, document);
  }

  return { swaggerEnabled };
}
