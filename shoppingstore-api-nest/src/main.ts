import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  // 允许前端联调
  app.enableCors();
  // 收到 SIGTERM 时优雅关闭
  app.enableShutdownHooks();

  const port = Number(config.get('PORT') ?? 3000);
  await app.listen(port);
  console.log(`API 已启动: http://localhost:${port}`);
}

await bootstrap();
