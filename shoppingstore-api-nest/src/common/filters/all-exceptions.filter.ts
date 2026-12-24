import { randomUUID } from 'node:crypto';
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiErrorResponseDto } from '../dto/api-error-response.dto.js';
import { PinoLoggerService } from '../logging/pino-logger.service.js';
import { getRequestId } from '../logging/request-context.js';
import {
  extractSafePath,
  type RequestWithContext,
} from '../logging/request-context.middleware.js';

const DEFAULT_SERVER_ERROR_MESSAGE = '服务器内部错误';

interface NormalizedException {
  status: number;
  message: string;
  /** 仅写入服务端日志的排查字段，绝不进入响应体 */
  logDetails?: Record<string, unknown>;
}

function formatMessageArray(messages: unknown[]): string {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of messages) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique.join('；');
}

function extractHttpExceptionMessage(exception: HttpException): string {
  const status = exception.getStatus();
  const response = exception.getResponse();

  let message = '';
  if (typeof response === 'string') {
    message = response.trim();
  } else if (typeof response === 'object' && response !== null) {
    const body = response as { message?: unknown; error?: unknown };
    if (Array.isArray(body.message)) {
      message = formatMessageArray(body.message);
    } else if (typeof body.message === 'string') {
      message = body.message.trim();
    } else if (typeof body.error === 'string') {
      message = body.error.trim();
    }
  }

  if (status === HttpStatus.NOT_FOUND && message.startsWith('Cannot ')) {
    return message.split(/[?#]/, 1)[0];
  }
  if (status >= 500) {
    if (!message || message === 'Internal Server Error') {
      return DEFAULT_SERVER_ERROR_MESSAGE;
    }
    return message;
  }

  return message || exception.message || '请求处理失败';
}

function mapPrismaError(exception: unknown): NormalizedException | null {
  if (!exception || typeof exception !== 'object') {
    return null;
  }
  const candidate = exception as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
  };
  if (typeof candidate.code !== 'string' || !/^P2\d{3}$/.test(candidate.code)) {
    return null;
  }

  const logDetails: Record<string, unknown> = {
    prismaCode: candidate.code,
    // Prisma 的完整异常可能包含连接信息、SQL 和用户输入，仅保留可识别的简短诊断。
    ...(typeof candidate.message === 'string' &&
    /^(?:Record to update not found in|Unique constraint failed on) [a-zA-Z0-9_]+$/.test(
      candidate.message,
    )
      ? { originalErrorMessage: candidate.message }
      : {}),
  };

  if (candidate.code === 'P2025') {
    return {
      status: HttpStatus.NOT_FOUND,
      message: '资源不存在',
      logDetails,
    };
  }
  if (candidate.code === 'P2002') {
    return {
      status: HttpStatus.CONFLICT,
      message: '数据冲突，记录已存在',
      logDetails,
    };
  }
  if (candidate.code.startsWith('P2')) {
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: DEFAULT_SERVER_ERROR_MESSAGE,
      logDetails,
    };
  }
  return null;
}

function normalizeException(exception: unknown): NormalizedException {
  if (exception instanceof HttpException) {
    return {
      status: exception.getStatus(),
      message: extractHttpExceptionMessage(exception),
    };
  }

  const prismaMapped = mapPrismaError(exception);
  if (prismaMapped) {
    return prismaMapped;
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: DEFAULT_SERVER_ERROR_MESSAGE,
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLoggerService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();

    const { status, message, logDetails } = normalizeException(exception);
    const requestId =
      request.requestId ??
      getRequestId() ??
      (typeof response.getHeader('x-request-id') === 'string'
        ? (response.getHeader('x-request-id') as string)
        : undefined) ??
      randomUUID();

    if (!response.headersSent) {
      response.setHeader('x-request-id', requestId);
    }

    const path = extractSafePath(request);
    const timestamp = new Date().toISOString();
    const logPayload: Record<string, unknown> = {
      event: 'http_exception',
      requestId,
      method: request.method,
      path,
      statusCode: status,
      timestamp,
      errorMessage: HttpStatus[status] ?? 'HTTP_ERROR',
      ...logDetails,
      ...(typeof request.user?.userId === 'number'
        ? { userId: request.user.userId }
        : {}),
      ...(status >= 500
        ? {
            // 不序列化原始异常、cause 或消息，只保留调用位置用于定位。
            err: {
              message: DEFAULT_SERVER_ERROR_MESSAGE,
              stack:
                exception instanceof Error
                  ? exception.stack
                      ?.split('\n')
                      .filter(
                        (line) =>
                          /^\s+at /.test(line) &&
                          !line.includes('://') &&
                          !line.includes('?'),
                      )
                      .join('\n')
                  : undefined,
            },
          }
        : {}),
    };

    if (status >= 500) {
      this.logger.logStructured(
        'error',
        logPayload,
        `Unhandled exception on ${request.method} ${path} (${status})`,
      );
    } else {
      this.logger.logStructured(
        'warn',
        logPayload,
        `Client exception on ${request.method} ${path} (${status})`,
      );
    }

    if (response.headersSent) {
      return;
    }

    const body: ApiErrorResponseDto = {
      code: status,
      data: null,
      message,
    };

    response.status(status).json(body);
  }
}
