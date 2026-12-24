import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app-setup.js';
import { PinoLoggerService } from './common/logging/pino-logger.service.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(PinoLoggerService));

  const config = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  const { swaggerEnabled } = configureApp(app);

  // 收到 SIGTERM 时优雅关闭
  app.enableShutdownHooks();

  const port = Number(config.get('PORT') ?? 3000);
  await app.listen(port);
  logger.log(`API 已启动: http://localhost:${port}`);
  if (swaggerEnabled) {
    logger.log(`Swagger 文档: http://localhost:${port}/docs`);
  }
}

await bootstrap();
