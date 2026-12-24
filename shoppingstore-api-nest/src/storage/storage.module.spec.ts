import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { LocalStorageService } from './local-storage.service.js';
import { S3StorageService } from './s3-storage.service.js';
import { STORAGE_SERVICE, type StorageService } from './storage.interface.js';
import { StorageModule } from './storage.module.js';

describe('StorageModule', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('binds LocalStorageService by default', async () => {
    vi.stubEnv('STORAGE_DRIVER', '');
    vi.stubEnv('S3_ENDPOINT', '');
    vi.stubEnv('S3_BUCKET', '');

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [() => ({})],
        }),
        StorageModule,
      ],
    }).compile();

    const storage = moduleRef.get<StorageService>(STORAGE_SERVICE);
    expect(storage).toBeInstanceOf(LocalStorageService);
    await moduleRef.close();
  });

  it('binds S3StorageService when STORAGE_DRIVER=s3', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              STORAGE_DRIVER: 's3',
              S3_ENDPOINT: 'http://minio:9000',
              S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9000',
              S3_BUCKET: 'shoppingstore',
              S3_ACCESS_KEY: 'minioadmin',
              S3_SECRET_KEY: 'minioadmin123',
            }),
          ],
        }),
        StorageModule,
      ],
    }).compile();

    const storage = moduleRef.get<StorageService>(STORAGE_SERVICE);
    expect(storage).toBeInstanceOf(S3StorageService);
    await moduleRef.close();
  });
});
