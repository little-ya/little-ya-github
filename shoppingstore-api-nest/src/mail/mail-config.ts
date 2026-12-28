import type { ConfigService } from '@nestjs/config';

export type MailDriver = 'smtp' | 'log' | 'noop';

export const DEFAULT_PASSWORD_RESET_URL_BASE =
  'http://127.0.0.1:5173/reset-password';
export const DEFAULT_PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
export const MIN_PASSWORD_RESET_TTL_MS = 60 * 1000;
export const MAX_PASSWORD_RESET_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_SMTP_PORT = 465;

export interface SmtpMailConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user?: string;
  pass?: string;
}

export interface BaseMailConfig {
  passwordResetUrlBase: string;
  passwordResetTtlMs: number;
}

export interface LogMailConfig extends BaseMailConfig {
  driver: 'log';
}

export interface NoopMailConfig extends BaseMailConfig {
  driver: 'noop';
}

export interface SmtpResolvedMailConfig extends BaseMailConfig {
  driver: 'smtp';
  smtp: SmtpMailConfig;
}

export type MailConfig =
  LogMailConfig | NoopMailConfig | SmtpResolvedMailConfig;

function parseBooleanFlag(
  raw: string | undefined,
  fallback: boolean,
  envName: string,
): boolean {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  throw new Error(`${envName} must be "true" or "false"`);
}

function isLoopbackHost(hostname: string): boolean {
  const bare = (
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname
  )
    .toLowerCase()
    .replace(/\.+$/, '');

  return (
    bare === 'localhost' ||
    bare.endsWith('.localhost') ||
    bare === '::1' ||
    bare === '::' ||
    bare === '0.0.0.0' ||
    bare === '::ffff:0:0' ||
    bare === '::ffff:0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/.test(bare) ||
    /^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(bare) ||
    /^::ffff:127(?:\.\d{1,3}){3}$/.test(bare)
  );
}

function parseHttpBaseUrl(
  raw: string,
  envName: string,
  forbidLoopback = false,
): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${envName} must be a valid http:// or https:// URL`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${envName} must use http:// or https://`);
  }
  if (!parsed.hostname) {
    throw new Error(`${envName} must include a hostname`);
  }
  if (forbidLoopback && isLoopbackHost(parsed.hostname)) {
    throw new Error(
      `${envName} must not point to a loopback address when MAIL_DRIVER=smtp in production`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${envName} must not embed credentials`);
  }
  if (parsed.search || parsed.hash) {
    throw new Error(`${envName} must not contain query parameters or a hash`);
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

function readPasswordResetTtlMs(config: ConfigService): number {
  const raw = config.get<string>('PASSWORD_RESET_TTL_MS')?.trim();
  if (raw === undefined || raw === '') {
    return DEFAULT_PASSWORD_RESET_TTL_MS;
  }
  const parsed = Number(raw);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_PASSWORD_RESET_TTL_MS ||
    parsed > MAX_PASSWORD_RESET_TTL_MS
  ) {
    throw new Error(
      `PASSWORD_RESET_TTL_MS must be an integer between ${MIN_PASSWORD_RESET_TTL_MS} and ${MAX_PASSWORD_RESET_TTL_MS}`,
    );
  }
  return parsed;
}

function readSmtpConfig(config: ConfigService): SmtpMailConfig {
  const host = config.get<string>('SMTP_HOST')?.trim();
  if (!host) {
    throw new Error('SMTP_HOST is required when MAIL_DRIVER=smtp');
  }

  const rawPort = config.get<string>('SMTP_PORT')?.trim();
  let port = DEFAULT_SMTP_PORT;
  if (rawPort !== undefined && rawPort !== '') {
    const parsedPort = Number(rawPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error('SMTP_PORT must be an integer between 1 and 65535');
    }
    port = parsedPort;
  }

  const secure = parseBooleanFlag(
    config.get<string>('SMTP_SECURE'),
    port === 465,
    'SMTP_SECURE',
  );

  const from = config.get<string>('SMTP_FROM')?.trim();
  if (!from) {
    throw new Error('SMTP_FROM is required when MAIL_DRIVER=smtp');
  }

  const user = config.get<string>('SMTP_USER')?.trim() || undefined;
  const pass = config.get<string>('SMTP_PASS')?.trim() || undefined;
  if ((user && !pass) || (!user && pass)) {
    throw new Error('SMTP_USER and SMTP_PASS must be provided together');
  }

  return {
    host,
    port,
    secure,
    from,
    ...(user && pass ? { user, pass } : {}),
  };
}

export function readMailConfig(
  config: ConfigService,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): MailConfig {
  const rawDriver = config.get<string>('MAIL_DRIVER')?.trim().toLowerCase();
  let driver: MailDriver;

  if (rawDriver) {
    if (rawDriver !== 'smtp' && rawDriver !== 'log' && rawDriver !== 'noop') {
      throw new Error('MAIL_DRIVER must be "smtp", "log", or "noop"');
    }
    if (nodeEnv === 'production' && rawDriver === 'log') {
      throw new Error('MAIL_DRIVER=log is forbidden in production');
    }
    driver = rawDriver;
  } else if (config.get<string>('SMTP_HOST')?.trim()) {
    driver = 'smtp';
  } else if (nodeEnv === 'production') {
    driver = 'noop';
  } else {
    driver = 'log';
  }

  const explicitResetUrlBase = config
    .get<string>('PASSWORD_RESET_URL_BASE')
    ?.trim();
  const isProdSmtp = nodeEnv === 'production' && driver === 'smtp';
  if (isProdSmtp && !explicitResetUrlBase) {
    throw new Error(
      'PASSWORD_RESET_URL_BASE is required when MAIL_DRIVER=smtp in production',
    );
  }
  const rawResetUrlBase =
    explicitResetUrlBase || DEFAULT_PASSWORD_RESET_URL_BASE;
  const passwordResetUrlBase = parseHttpBaseUrl(
    rawResetUrlBase,
    'PASSWORD_RESET_URL_BASE',
    isProdSmtp,
  );
  const passwordResetTtlMs = readPasswordResetTtlMs(config);

  if (driver === 'smtp') {
    return {
      driver: 'smtp',
      passwordResetUrlBase,
      passwordResetTtlMs,
      smtp: readSmtpConfig(config),
    };
  }

  return {
    driver,
    passwordResetUrlBase,
    passwordResetTtlMs,
  };
}
