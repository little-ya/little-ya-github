import path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_UPLOAD_PUBLIC_PREFIX,
  readStorageConfig,
} from './storage-config.js';

function createConfig(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('readStorageConfig', () => {
  it('returns safe defaults when env vars are omitted', () => {
    const cfg = readStorageConfig(createConfig({}));

    expect(cfg.uploadDir).toBe(path.resolve(process.cwd(), 'uploads'));
    expect(cfg.publicPrefix).toBe(DEFAULT_UPLOAD_PUBLIC_PREFIX);
    expect(cfg.maxFileSizeBytes).toBe(DEFAULT_MAX_FILE_SIZE_BYTES);
  });

  it('normalizes trailing slashes in publicPrefix and accepts custom valid values', () => {
    const cfg = readStorageConfig(
      createConfig({
        UPLOAD_DIR: '/tmp/custom-uploads',
        UPLOAD_PUBLIC_PREFIX: '/static/uploads/',
        UPLOAD_MAX_FILE_SIZE_BYTES: '1048576',
      }),
    );

    expect(cfg.uploadDir).toBe(path.resolve('/tmp/custom-uploads'));
    expect(cfg.publicPrefix).toBe('/static/uploads');
    expect(cfg.maxFileSizeBytes).toBe(1048576);
  });

  it('fails fast on invalid publicPrefix or out-of-range maxFileSizeBytes', () => {
    expect(() =>
      readStorageConfig(createConfig({ UPLOAD_PUBLIC_PREFIX: 'uploads' })),
    ).toThrow(/UPLOAD_PUBLIC_PREFIX/);

    expect(() =>
      readStorageConfig(createConfig({ UPLOAD_PUBLIC_PREFIX: '/uploads/..' })),
    ).toThrow(/UPLOAD_PUBLIC_PREFIX/);

    expect(() =>
      readStorageConfig(createConfig({ UPLOAD_PUBLIC_PREFIX: '//evil.host' })),
    ).toThrow(/UPLOAD_PUBLIC_PREFIX/);

    expect(() =>
      readStorageConfig(createConfig({ UPLOAD_PUBLIC_PREFIX: '/uploads?x=1' })),
    ).toThrow(/UPLOAD_PUBLIC_PREFIX/);

    expect(() =>
      readStorageConfig(
        createConfig({ UPLOAD_PUBLIC_PREFIX: `/${'a'.repeat(130)}` }),
      ),
    ).toThrow(/UPLOAD_PUBLIC_PREFIX/);

    expect(() =>
      readStorageConfig(createConfig({ UPLOAD_MAX_FILE_SIZE_BYTES: '0' })),
    ).toThrow(/UPLOAD_MAX_FILE_SIZE_BYTES/);

    expect(() =>
      readStorageConfig(
        createConfig({ UPLOAD_MAX_FILE_SIZE_BYTES: String(25 * 1024 * 1024) }),
      ),
    ).toThrow(/UPLOAD_MAX_FILE_SIZE_BYTES/);
  });
});
