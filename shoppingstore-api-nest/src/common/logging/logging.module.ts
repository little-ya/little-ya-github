import { Global, Module } from '@nestjs/common';
import { PinoLoggerService } from './pino-logger.service.js';
import { RequestContextMiddleware } from './request-context.middleware.js';

@Global()
@Module({
  providers: [PinoLoggerService, RequestContextMiddleware],
  exports: [PinoLoggerService, RequestContextMiddleware],
})
export class LoggingModule {}
