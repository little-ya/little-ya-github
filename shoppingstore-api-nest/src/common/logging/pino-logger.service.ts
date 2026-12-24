import { Injectable, Optional, type LoggerService } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pino, {
  type DestinationStream,
  type LevelWithSilent,
  type Logger as PinoInstance,
  type LoggerOptions,
} from 'pino';
import { getRequestContext } from './request-context.js';

const VALID_LOG_LEVELS = new Set<LevelWithSilent>([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);

export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'authorization',
  'cookie',
  'password',
  'accessToken',
  'token',
  'jwtSecret',
  '*.password',
  '*.accessToken',
  '*.token',
  '*.jwtSecret',
];

export function resolveLogLevel(
  rawLevel: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
  isVitest: boolean = Boolean(process.env.VITEST),
): LevelWithSilent {
  const normalized = rawLevel?.trim().toLowerCase() as
    LevelWithSilent | undefined;
  if (normalized && VALID_LOG_LEVELS.has(normalized)) {
    return normalized;
  }
  if (nodeEnv === 'test' || isVitest) {
    return 'silent';
  }
  return 'info';
}

export function createPinoInstance(options: {
  level: LevelWithSilent;
  pretty?: boolean;
  destination?: DestinationStream;
}): PinoInstance {
  const pinoOptions: LoggerOptions = {
    level: options.level,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: '[REDACTED]',
    },
    formatters: {
      level: (label) => ({ level: label }),
    },
    base: {
      service: 'shoppingstore-api-nest',
    },
  };

  if (options.destination) {
    return pino(pinoOptions, options.destination);
  }

  if (options.pretty && options.level !== 'silent') {
    return pino({
      ...pinoOptions,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      },
    });
  }

  return pino(pinoOptions);
}

@Injectable()
export class PinoLoggerService implements LoggerService {
  private readonly logger: PinoInstance;

  constructor(@Optional() configService?: ConfigService) {
    const level = resolveLogLevel(configService?.get<string>('LOG_LEVEL'));
    const prettyRaw = configService?.get<string>('LOG_PRETTY');
    const pretty =
      prettyRaw?.trim().toLowerCase() === 'true' &&
      process.env.NODE_ENV !== 'production' &&
      process.env.NODE_ENV !== 'test' &&
      !process.env.VITEST;

    this.logger = createPinoInstance({ level, pretty });
  }

  /** 仅测试使用：注入自定义 pino 实例绕过全局配置 */
  static fromPino(instance: PinoInstance): PinoLoggerService {
    const service = Object.create(
      PinoLoggerService.prototype,
    ) as PinoLoggerService;
    Object.defineProperty(service, 'logger', {
      value: instance,
      enumerable: false,
      writable: false,
    });
    return service;
  }

  /** 仅测试使用 */
  getPino(): PinoInstance {
    return this.logger;
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('info', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('trace', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write('fatal', message, optionalParams);
  }

  logStructured(
    level: 'info' | 'warn' | 'error' | 'debug',
    payload: Record<string, unknown>,
    message: string,
  ): void {
    const bindings = this.buildContextBindings();
    this.logger[level]({ ...bindings, ...payload }, message);
  }

  private buildContextBindings(): Record<string, unknown> {
    const ctx = getRequestContext();
    if (!ctx) {
      return {};
    }
    return {
      requestId: ctx.requestId,
      ...(ctx.userId !== undefined ? { userId: ctx.userId } : {}),
    };
  }

  private write(
    level: 'info' | 'warn' | 'error' | 'debug' | 'trace' | 'fatal',
    message: unknown,
    optionalParams: unknown[],
  ): void {
    const bindings = this.buildContextBindings();
    let contextName: string | undefined;
    let stack: string | undefined;

    if (optionalParams.length > 0) {
      const last = optionalParams[optionalParams.length - 1];
      if (typeof last === 'string') {
        contextName = last;
      }
      if (
        level === 'error' &&
        optionalParams.length >= 2 &&
        typeof optionalParams[0] === 'string'
      ) {
        stack = optionalParams[0];
      }
    }

    const fields: Record<string, unknown> = {
      ...bindings,
      ...(contextName ? { context: contextName } : {}),
      ...(stack ? { stack } : {}),
    };

    if (message instanceof Error) {
      this.logger[level]({ ...fields, err: message }, message.message);
      return;
    }

    if (typeof message === 'object' && message !== null) {
      this.logger[level](
        { ...fields, ...(message as Record<string, unknown>) },
        'structured log',
      );
      return;
    }

    this.logger[level](fields, String(message));
  }
}
