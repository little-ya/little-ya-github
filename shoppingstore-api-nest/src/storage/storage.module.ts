import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalStorageService } from './local-storage.service.js';
import { S3StorageService } from './s3-storage.service.js';
import { readStorageConfig } from './storage-config.js';
import { STORAGE_SERVICE, type StorageService } from './storage.interface.js';

@Module({
  providers: [
    {
      provide: STORAGE_SERVICE,
      inject: [ConfigService],
      useFactory: (config: ConfigService): StorageService => {
        const storageConfig = readStorageConfig(config);
        if (storageConfig.driver === 's3') {
          return new S3StorageService(config);
        }
        return new LocalStorageService(config);
      },
    },
  ],
  exports: [STORAGE_SERVICE],
})
export class StorageModule {}
