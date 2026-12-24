import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { PinoLoggerService } from './pino-logger.service.js';
import { runWithRequestContext, sanitizeRequestId } from './request-context.js';

export interface RequestWithContext extends Request {
  requestId?: string;
  user?: {
    userId?: number;
  };
}

export function extractSafePath(req: Request): string {
  const raw = req.originalUrl || req.url || req.path || '/';
  const cutIndex = raw.search(/[?#]/);
  return cutIndex >= 0 ? raw.slice(0, cutIndex) || '/' : raw;
}

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly logger: PinoLoggerService) {}

  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const requestId = sanitizeRequestId(req.headers['x-request-id']);
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startHrTime = process.hrtime.bigint();

    runWithRequestContext({ requestId }, () => {
      res.once('finish', () => {
        const userId = req.user?.userId;
        const durationMs =
          Math.round(
            (Number(process.hrtime.bigint() - startHrTime) / 1_000_000) * 100,
          ) / 100;
        const statusCode = res.statusCode;
        const path = extractSafePath(req);
        const level =
          statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';

        this.logger.logStructured(
          level,
          {
            event: 'http_request',
            requestId,
            method: req.method,
            path,
            statusCode,
            durationMs,
            ...(typeof userId === 'number' ? { userId } : {}),
          },
          `${req.method} ${path} ${statusCode} ${durationMs}ms`,
        );
      });

      next();
    });
  }
}
