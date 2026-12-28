import type { ConfigService } from '@nestjs/config';
import {
  DEFAULT_PASSWORD_RESET_TTL_MS,
  DEFAULT_PASSWORD_RESET_URL_BASE,
  readMailConfig,
} from './mail-config.js';

function createConfig(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: <T>(key: string): T | undefined => values[key] as T | undefined,
  } as unknown as ConfigService;
}

describe('readMailConfig', () => {
  it('defaults to log in development/test and noop in production when unset', () => {
    expect(readMailConfig(createConfig({}), 'development')).toEqual({
      driver: 'log',
      passwordResetUrlBase: DEFAULT_PASSWORD_RESET_URL_BASE,
      passwordResetTtlMs: DEFAULT_PASSWORD_RESET_TTL_MS,
    });
    expect(readMailConfig(createConfig({}), 'test').driver).toBe('log');
    expect(readMailConfig(createConfig({}), 'production').driver).toBe('noop');
  });

  it('auto-selects smtp when SMTP_HOST is configured', () => {
    const cfg = readMailConfig(
      createConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_FROM: 'Shop <no-reply@example.com>',
        SMTP_USER: 'mailer',
        SMTP_PASS: 'secret',
        PASSWORD_RESET_URL_BASE: 'https://shop.example.com/reset/',
        PASSWORD_RESET_TTL_MS: '600000',
      }),
      'production',
    );
    expect(cfg).toEqual({
      driver: 'smtp',
      passwordResetUrlBase: 'https://shop.example.com/reset',
      passwordResetTtlMs: 600_000,
      smtp: {
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        from: 'Shop <no-reply@example.com>',
        user: 'mailer',
        pass: 'secret',
      },
    });
  });

  it('forbids MAIL_DRIVER=log in production and requires non-loopback PASSWORD_RESET_URL_BASE for prod smtp', () => {
    expect(() =>
      readMailConfig(createConfig({ MAIL_DRIVER: 'log' }), 'production'),
    ).toThrow('MAIL_DRIVER=log is forbidden in production');

    expect(() =>
      readMailConfig(
        createConfig({
          MAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          SMTP_FROM: 'no-reply@example.com',
        }),
        'production',
      ),
    ).toThrow('PASSWORD_RESET_URL_BASE is required');

    expect(() =>
      readMailConfig(
        createConfig({
          MAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          SMTP_FROM: 'no-reply@example.com',
          PASSWORD_RESET_URL_BASE: 'http://127.0.0.1:5173/reset-password',
        }),
        'production',
      ),
    ).toThrow('must not point to a loopback address');

    expect(() =>
      readMailConfig(
        createConfig({
          MAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          SMTP_FROM: 'no-reply@example.com',
          PASSWORD_RESET_URL_BASE: 'http://localhost:5173/reset-password',
        }),
        'production',
      ),
    ).toThrow('must not point to a loopback address');
  });

  it('rejects invalid driver, smtp settings, reset URL, and TTL bounds', () => {
    expect(() =>
      readMailConfig(createConfig({ MAIL_DRIVER: 'invalid' }), 'test'),
    ).toThrow('MAIL_DRIVER must be');

    expect(() =>
      readMailConfig(createConfig({ MAIL_DRIVER: 'smtp' }), 'test'),
    ).toThrow('SMTP_HOST is required');

    expect(() =>
      readMailConfig(
        createConfig({
          MAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          SMTP_PORT: '70000',
          SMTP_FROM: 'no-reply@example.com',
        }),
        'test',
      ),
    ).toThrow('SMTP_PORT');

    expect(() =>
      readMailConfig(
        createConfig({
          MAIL_DRIVER: 'smtp',
          SMTP_HOST: 'smtp.example.com',
          SMTP_FROM: 'no-reply@example.com',
          SMTP_USER: 'only-user',
        }),
        'test',
      ),
    ).toThrow('SMTP_USER and SMTP_PASS');

    expect(() =>
      readMailConfig(
        createConfig({
          PASSWORD_RESET_URL_BASE: 'https://user:pass@example.com/reset',
        }),
        'test',
      ),
    ).toThrow('must not embed credentials');

    expect(() =>
      readMailConfig(
        createConfig({
          PASSWORD_RESET_URL_BASE: 'https://example.com/reset?foo=1',
        }),
        'test',
      ),
    ).toThrow('must not contain query parameters');

    expect(() =>
      readMailConfig(
        createConfig({
          PASSWORD_RESET_TTL_MS: '1000',
        }),
        'test',
      ),
    ).toThrow('PASSWORD_RESET_TTL_MS');
  });
});
