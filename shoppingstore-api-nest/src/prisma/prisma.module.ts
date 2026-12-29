import { Global, Module } from '@nestjs/common';
import { AdvisoryLockService } from './advisory-lock.service.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, AdvisoryLockService],
  exports: [PrismaService, AdvisoryLockService],
})
export class PrismaModule {}
