import { inspect } from 'node:util';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../src/prisma/prisma.service.js';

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

  it('rejects a database host outside the local loopback interface', () => {
    vi.stubEnv(
      'DATABASE_URL',
      'mysql://nest_app@db.invalid:3306/shopping_store',
    );

    expect(() => new PrismaService(new ConfigService())).toThrow(
      'DATABASE_URL must use a local MySQL host.',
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
