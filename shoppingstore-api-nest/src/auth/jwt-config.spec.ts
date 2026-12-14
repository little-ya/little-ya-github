import { inspect } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { readJwtConfig } from './jwt-config.js';

describe('readJwtConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects missing JWT_SECRET', () => {
    vi.stubEnv('JWT_SECRET', '');
    expect(() => readJwtConfig(new ConfigService())).toThrow(
      'JWT_SECRET must be at least 32 characters long.',
    );
  });

  it('rejects short JWT_SECRET without leaking its value', () => {
    const shortValue = 'x'.repeat(20);
    vi.stubEnv('JWT_SECRET', shortValue);

    expect.assertions(2);
    try {
      readJwtConfig(new ConfigService());
    } catch (error) {
      expect(error).toHaveProperty(
        'message',
        'JWT_SECRET must be at least 32 characters long.',
      );
      expect(inspect(error)).not.toContain(shortValue);
    }
  });

  it('returns secret and defaults expiresIn to 24h', () => {
    const validSecret = 'a'.repeat(32);
    vi.stubEnv('JWT_SECRET', validSecret);
    vi.stubEnv('JWT_EXPIRES_IN', '');

    expect(readJwtConfig(new ConfigService())).toEqual({
      secret: validSecret,
      expiresIn: '24h',
    });
  });

  it('rejects whitespace-only JWT_SECRET', () => {
    vi.stubEnv('JWT_SECRET', ' '.repeat(32));
    expect(() => readJwtConfig(new ConfigService())).toThrow(
      'JWT_SECRET must be at least 32 characters long.',
    );
  });

  it('rejects invalid JWT_EXPIRES_IN format', () => {
    vi.stubEnv('JWT_SECRET', 'c'.repeat(32));
    vi.stubEnv('JWT_EXPIRES_IN', '3600');
    expect(() => readJwtConfig(new ConfigService())).toThrow(
      'JWT_EXPIRES_IN must match <positive-integer><s|m|h|d> (e.g. 24h, 7d).',
    );

    vi.stubEnv('JWT_EXPIRES_IN', '24hours');
    expect(() => readJwtConfig(new ConfigService())).toThrow(
      'JWT_EXPIRES_IN must match <positive-integer><s|m|h|d> (e.g. 24h, 7d).',
    );
  });

  it('uses configured JWT_EXPIRES_IN when provided', () => {
    const validSecret = 'b'.repeat(40);
    vi.stubEnv('JWT_SECRET', validSecret);
    vi.stubEnv('JWT_EXPIRES_IN', '7d');

    expect(readJwtConfig(new ConfigService())).toEqual({
      secret: validSecret,
      expiresIn: '7d',
    });
  });
});
