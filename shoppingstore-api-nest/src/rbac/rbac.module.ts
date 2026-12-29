import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AdminPermissionController } from './controllers/admin-permission.controller.js';
import { AdminRoleController } from './controllers/admin-role.controller.js';
import { PermissionRepository } from './repositories/permission.repository.js';
import { RbacLockService } from './repositories/rbac-lock.service.js';
import { RoleRepository } from './repositories/role.repository.js';
import { PermissionService } from './services/permission.service.js';
import { RoleService } from './services/role.service.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [AdminRoleController, AdminPermissionController],
  providers: [
    RbacLockService,
    RoleRepository,
    PermissionRepository,
    RoleService,
    PermissionService,
  ],
  exports: [RoleService, PermissionService],
})
export class RbacModule {}
