import path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_S3_REGION,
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

const VALID_S3_ENV: Record<string, string> = {
  STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'http://minio:9000/',
  S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9000/',
  S3_BUCKET: 'shoppingstore',
  S3_ACCESS_KEY: 'minioadmin',
  S3_SECRET_KEY: 'minioadmin123',
};

describe('readStorageConfig', () => {
  it('returns safe local defaults when env vars are omitted', () => {
    const cfg = readStorageConfig(createConfig({}));

    expect(cfg.driver).toBe('local');
    if (cfg.driver !== 'local') throw new Error('expected local');
    expect(cfg.uploadDir).toBe(path.resolve(process.cwd(), 'uploads'));
    expect(cfg.publicPrefix).toBe(DEFAULT_UPLOAD_PUBLIC_PREFIX);
    expect(cfg.maxFileSizeBytes).toBe(DEFAULT_MAX_FILE_SIZE_BYTES);
  });

  it('normalizes trailing slashes in publicPrefix and accepts custom local values', () => {
    const cfg = readStorageConfig(
      createConfig({
        STORAGE_DRIVER: 'local',
        UPLOAD_DIR: '/tmp/custom-uploads',
        UPLOAD_PUBLIC_PREFIX: '/static/uploads/',
        UPLOAD_MAX_FILE_SIZE_BYTES: '1048576',
      }),
    );

    expect(cfg.driver).toBe('local');
    if (cfg.driver !== 'local') throw new Error('expected local');
    expect(cfg.uploadDir).toBe(path.resolve('/tmp/custom-uploads'));
    expect(cfg.publicPrefix).toBe('/static/uploads');
    expect(cfg.maxFileSizeBytes).toBe(1048576);
  });

  it('parses valid s3 driver config without validating local-only UPLOAD_PUBLIC_PREFIX', () => {
    const cfg = readStorageConfig(
      createConfig({
        ...VALID_S3_ENV,
        UPLOAD_PUBLIC_PREFIX: 'invalid-local-prefix-ignored-in-s3-mode',
      }),
    );

    expect(cfg.driver).toBe('s3');
    if (cfg.driver !== 's3') throw new Error('expected s3');
    expect(cfg.s3).toEqual({
      endpoint: 'http://minio:9000',
      publicEndpoint: 'http://127.0.0.1:9000',
      bucket: 'shoppingstore',
      region: DEFAULT_S3_REGION,
      accessKey: 'minioadmin',
      secretKey: 'minioadmin123',
      forcePathStyle: true,
    });
  });

  it('auto-selects s3 driver when S3_ENDPOINT is set without STORAGE_DRIVER', () => {
    const { STORAGE_DRIVER: _ignored, ...withoutDriver } = VALID_S3_ENV;
    const cfg = readStorageConfig(
      createConfig({
        ...withoutDriver,
        S3_ENDPOINT: 'https://s3.example.com',
        S3_PUBLIC_ENDPOINT: undefined,
        S3_REGION: 'ap-east-1',
        S3_FORCE_PATH_STYLE: 'false',
      }),
    );

    expect(cfg.driver).toBe('s3');
    if (cfg.driver !== 's3') throw new Error('expected s3');
    expect(cfg.s3.publicEndpoint).toBe('https://s3.example.com');
    expect(cfg.s3.region).toBe('ap-east-1');
    expect(cfg.s3.forcePathStyle).toBe(false);
  });

  it('rejects S3_FORCE_PATH_STYLE=false with IPv4, IPv6, or localhost endpoints', () => {
    for (const endpoint of [
      'http://127.0.0.1:9000',
      'http://[::1]:9000',
      'http://localhost:9000',
    ]) {
      expect(() =>
        readStorageConfig(
          createConfig({
            ...VALID_S3_ENV,
            S3_ENDPOINT: 'https://s3.example.com',
            S3_PUBLIC_ENDPOINT: endpoint,
            S3_FORCE_PATH_STYLE: 'false',
          }),
        ),
      ).toThrow(/S3_FORCE_PATH_STYLE=false/);

      expect(() =>
        readStorageConfig(
          createConfig({
            ...VALID_S3_ENV,
            S3_ENDPOINT: endpoint,
            S3_PUBLIC_ENDPOINT: 'https://cdn.example.com',
            S3_FORCE_PATH_STYLE: 'false',
          }),
        ),
      ).toThrow(/S3_FORCE_PATH_STYLE=false/);
    }
  });

  it('rejects S3 base URLs that cannot fit within VARCHAR(255)', () => {
    expect(() =>
      readStorageConfig(
        createConfig({
          ...VALID_S3_ENV,
          S3_PUBLIC_ENDPOINT: `https://cdn.example.com/${'a'.repeat(180)}`,
        }),
      ),
    ).toThrow(/VARCHAR\(255\)/);
  });

  it('fails fast on invalid driver, publicPrefix, maxFileSizeBytes, or s3 config', () => {
    expect(() =>
      readStorageConfig(createConfig({ STORAGE_DRIVER: 'gcs' })),
    ).toThrow(/STORAGE_DRIVER/);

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

    expect(() =>
      readStorageConfig(
        createConfig({ ...VALID_S3_ENV, S3_ENDPOINT: 'ftp://minio:9000' }),
      ),
    ).toThrow(/S3_ENDPOINT/);

    expect(() =>
      readStorageConfig(
        createConfig({
          ...VALID_S3_ENV,
          S3_ENDPOINT: 'http://user:pass@minio:9000',
        }),
      ),
    ).toThrow(/S3_ENDPOINT/);

    expect(() =>
      readStorageConfig(
        createConfig({ ...VALID_S3_ENV, S3_BUCKET: 'Invalid_Bucket!' }),
      ),
    ).toThrow(/S3_BUCKET/);

    expect(() =>
      readStorageConfig(createConfig({ ...VALID_S3_ENV, S3_SECRET_KEY: '' })),
    ).toThrow(/S3_SECRET_KEY/);

    expect(() =>
      readStorageConfig(
        createConfig({ ...VALID_S3_ENV, S3_FORCE_PATH_STYLE: 'yes' }),
      ),
    ).toThrow(/S3_FORCE_PATH_STYLE/);
  });
});
