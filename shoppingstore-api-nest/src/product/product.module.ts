import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { readStorageConfig } from '../storage/storage-config.js';
import { StorageModule } from '../storage/storage.module.js';
import { ClassificationController } from './controllers/classification.controller.js';
import { ProductController } from './controllers/product.controller.js';
import { MAX_PRODUCT_PHOTOS } from './dto/create-product.dto.js';
import { ClassificationRepository } from './repositories/classification.repository.js';
import { ProductRepository } from './repositories/product.repository.js';
import { ClassificationService } from './services/classification.service.js';
import { ProductService } from './services/product.service.js';

@Module({
  imports: [
    StorageModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const storageConfig = readStorageConfig(config);
        return {
          storage: memoryStorage(),
          limits: {
            fileSize: storageConfig.maxFileSizeBytes,
            files: MAX_PRODUCT_PHOTOS,
          },
        };
      },
    }),
  ],
  controllers: [ClassificationController, ProductController],
  providers: [
    ClassificationRepository,
    ClassificationService,
    ProductRepository,
    ProductService,
  ],
  exports: [ClassificationService, ProductService],
})
export class ProductModule {}
