import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { readStorageConfig } from './storage/storage-config.js';

export interface AppSetupResult {
  swaggerEnabled: boolean;
}

export function configureApp(app: NestExpressApplication): AppSetupResult {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const storageConfig = readStorageConfig(app.get(ConfigService));
  app.useStaticAssets(storageConfig.uploadDir, {
    prefix: storageConfig.publicPrefix,
    dotfiles: 'deny',
    index: false,
    setHeaders: (res: { setHeader: (name: string, value: string) => void }) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  });

  const swaggerEnabled = process.env.NODE_ENV !== 'production';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('ShoppingStore API')
      .setDescription(
        '电商后端 API（NestJS 重写版）。所有标准 JSON 成功响应均由全局拦截器统一包裹为 { code: 0, data, message: "ok" }，各接口文档响应模型表示 data 负载结构。',
      )
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  return { swaggerEnabled };
}
