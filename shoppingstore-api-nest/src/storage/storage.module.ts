import { Module } from '@nestjs/common';
import { LocalStorageService } from './local-storage.service.js';
import { STORAGE_SERVICE } from './storage.interface.js';

@Module({
  providers: [
    // TODO(minio): 后续切换 MinIO 对象存储时，将 useClass 替换为 S3StorageService
    {
      provide: STORAGE_SERVICE,
      useClass: LocalStorageService,
    },
  ],
  exports: [STORAGE_SERVICE],
})
export class StorageModule {}
