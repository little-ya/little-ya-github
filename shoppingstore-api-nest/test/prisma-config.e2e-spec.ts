import { inspect } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { buildMysqlDatabaseUrl } from '../src/prisma/database-url.js';
import {
  poolConfigFromUrl,
  PrismaService,
} from '../src/prisma/prisma.service.js';

describe('PrismaService database configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reports a malformed URL without exposing credentials in the error', () => {
    const dummyPassword = 'test#placeholder';
    vi.stubEnv(
      'DATABASE_URL',
      `mysql://nest_app:${dummyPassword}@127.0.0.1:3306/shopping_store`,
    );

    expect.assertions(2);
    try {
      new PrismaService(new ConfigService());
    } catch (error) {
      expect(error).toHaveProperty(
        'message',
        'DATABASE_URL must be a valid MySQL connection URL.',
      );
      expect(inspect(error)).not.toContain(dummyPassword);
    }
  });

  it('rejects a database host outside the local loopback interface by default', () => {
    vi.stubEnv('DATABASE_ALLOW_REMOTE_HOST', '');
    vi.stubEnv(
      'DATABASE_URL',
      'mysql://nest_app@db.invalid:3306/shopping_store',
    );

    expect(() => new PrismaService(new ConfigService())).toThrow(
      'DATABASE_URL must use a local MySQL host.',
    );
  });

  it('accepts a container/remote database host when DATABASE_ALLOW_REMOTE_HOST=true', async () => {
    vi.stubEnv('DATABASE_ALLOW_REMOTE_HOST', 'true');
    vi.stubEnv(
      'DATABASE_URL',
      'mysql://nest_app:test%23placeholder@mysql:3306/shopping_store',
    );

    const prisma = new PrismaService(new ConfigService());
    await prisma.$disconnect();
  });

  it('strips IPv6 brackets for both loopback and remote IPv6 hosts', () => {
    expect(
      poolConfigFromUrl(
        'mysql://nest_app:pass@[::1]:3306/shopping_store',
        false,
      ).host,
    ).toBe('::1');
    expect(
      poolConfigFromUrl(
        'mysql://nest_app:pass@[fd00::1]:3306/shopping_store',
        true,
      ).host,
    ).toBe('fd00::1');
  });

  it.each(['p#ss@word:1/2?x=3', 'literal%23percent', 'plain123'])(
    'round-trips raw DB passwords through buildMysqlDatabaseUrl without double-decoding (%s)',
    (rawPassword) => {
      const url = buildMysqlDatabaseUrl({
        host: 'mysql',
        port: 3306,
        user: 'nest_app',
        password: rawPassword,
        database: 'shopping_store',
      });
      const pool = poolConfigFromUrl(url, true);

      expect(pool.host).toBe('mysql');
      expect(pool.password).toBe(rawPassword);
    },
  );

  it('formats raw IPv6 hosts when building a MySQL URL', () => {
    const url = buildMysqlDatabaseUrl({
      host: 'fd00::1',
      port: 3306,
      user: 'nest_app',
      password: 'p#1',
      database: 'shopping_store',
    });
    const pool = poolConfigFromUrl(url, true);
    expect(pool.host).toBe('fd00::1');
    expect(pool.password).toBe('p#1');
  });

  it('still rejects query parameters even when DATABASE_ALLOW_REMOTE_HOST=true', () => {
    vi.stubEnv('DATABASE_ALLOW_REMOTE_HOST', 'true');
    vi.stubEnv(
      'DATABASE_URL',
      'mysql://nest_app@mysql:3306/shopping_store?ssl=true',
    );

    expect(() => new PrismaService(new ConfigService())).toThrow(
      'DATABASE_URL must not contain query parameters or a fragment.',
    );
  });

  it('rejects connection options that the adapter cannot honor', () => {
    vi.stubEnv(
      'DATABASE_URL',
      'mysql://nest_app@127.0.0.1:3306/shopping_store?ssl=true',
    );

    expect(() => new PrismaService(new ConfigService())).toThrow(
      'DATABASE_URL must not contain query parameters or a fragment.',
    );
  });

  it.each(['127.0.0.1', 'localhost', '[::1]'])(
    'accepts local MySQL on %s',
    async (host) => {
      vi.stubEnv(
        'DATABASE_URL',
        `mysql://nest_app:test%23placeholder@${host}:3306/shopping_store`,
      );

      const prisma = new PrismaService(new ConfigService());
      await prisma.$disconnect();
    },
  );
});
