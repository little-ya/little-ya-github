import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthService } from '../../auth/auth.service.js';
import { buildPaginatedResult } from '../../common/dto/paginated-response.dto.js';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
} from '../../common/dto/pagination-query.dto.js';
import type { AssignRolePermissionsDto } from '../dto/assign-role-permissions.dto.js';
import type { CreateRoleDto } from '../dto/create-role.dto.js';
import type { QueryAdminRoleDto } from '../dto/query-admin-role.dto.js';
import type {
  AdminRolePageResponseDto,
  DeleteRoleResponseDto,
  RoleItemDto,
  RolePermissionsResponseDto,
  RoleSummaryDto,
} from '../dto/role-response.dto.js';
import type { UpdateRoleDto } from '../dto/update-role.dto.js';
import {
  DEFAULT_BUYER_ROLE_ID,
  ROLE_ALL_ALLOWED_PERMISSIONS,
} from '../rbac.constants.js';
import {
  RoleRepository,
  type RoleRecord,
} from '../repositories/role.repository.js';

function toRoleItemDto(record: RoleRecord): RoleItemDto {
  return {
    id: record.id,
    role_name: record.role_name,
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

@Injectable()
export class RoleService {
  constructor(
    private readonly roleRepository: RoleRepository,
    private readonly authService: AuthService,
  ) {}

  async findPage(query: QueryAdminRoleDto): Promise<AdminRolePageResponseDto> {
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const { items, total } = await this.roleRepository.findPage({
      page,
      pageSize,
      role_name: query.role_name,
    });
    return buildPaginatedResult(items.map(toRoleItemDto), total, page, pageSize);
  }

  async findAllForSelector(operatorId: number): Promise<RoleSummaryDto[]> {
    const access =
      await this.authService.getUserRolesAndPermissionKeys(operatorId);
    const hasPermission = ROLE_ALL_ALLOWED_PERMISSIONS.some((key) =>
      access.permissionKeys.includes(key),
    );
    if (!hasPermission) {
      throw new ForbiddenException('无访问权限');
    }
    return this.roleRepository.findAllActive();
  }

  async findById(id: number): Promise<RoleItemDto> {
    const role = await this.roleRepository.findActiveById(id);
    if (!role) {
      throw new NotFoundException('角色不存在');
    }
    return toRoleItemDto(role);
  }

  async create(dto: CreateRoleDto, operatorId: number): Promise<RoleItemDto> {
    const created = await this.roleRepository.createRole({
      role_name: dto.role_name.trim(),
      operatorId,
    });
    return toRoleItemDto(created);
  }

  async update(
    id: number,
    dto: UpdateRoleDto,
    operatorId: number,
  ): Promise<RoleItemDto> {
    if (dto.role_name === undefined) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }

    const updated = await this.roleRepository.updateRole({
      id,
      role_name: dto.role_name.trim(),
      operatorId,
    });
    if (!updated) {
      throw new NotFoundException('角色不存在');
    }
    return toRoleItemDto(updated);
  }

  async remove(
    roleId: number,
    operatorId: number,
  ): Promise<DeleteRoleResponseDto> {
    if (roleId === DEFAULT_BUYER_ROLE_ID) {
      throw new ConflictException('默认买家角色不可删除');
    }

    const deleted = await this.roleRepository.softDeleteRole(
      roleId,
      operatorId,
    );
    if (!deleted) {
      throw new NotFoundException('角色不存在');
    }
    return { id: roleId, deleted: true };
  }

  findRolePermissions(roleId: number): Promise<RolePermissionsResponseDto> {
    return this.roleRepository.findRolePermissions(roleId);
  }

  replaceRolePermissions(
    roleId: number,
    dto: AssignRolePermissionsDto,
    operatorId: number,
  ): Promise<RolePermissionsResponseDto> {
    const uniquePermissionIds = [...new Set(dto.permission_ids)];
    return this.roleRepository.replaceRolePermissions(
      roleId,
      uniquePermissionIds,
      operatorId,
    );
  }
}
