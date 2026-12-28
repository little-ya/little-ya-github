import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthModule } from '../auth/auth.module.js';
import { MailModule } from '../mail/mail.module.js';
import { readStorageConfig } from '../storage/storage-config.js';
import { StorageModule } from '../storage/storage.module.js';
import { AdminUserController } from './controllers/admin-user.controller.js';
import { UserController } from './controllers/user.controller.js';
import { UserRepository } from './repositories/user.repository.js';
import { UserService } from './services/user.service.js';

@Module({
  imports: [
    AuthModule,
    StorageModule,
    MailModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const storageConfig = readStorageConfig(config);
        return {
          storage: memoryStorage(),
          limits: {
            fileSize: storageConfig.maxFileSizeBytes,
            files: 1,
          },
        };
      },
    }),
  ],
  controllers: [UserController, AdminUserController],
  providers: [UserRepository, UserService],
  exports: [UserService],
})
export class UserModule {}
