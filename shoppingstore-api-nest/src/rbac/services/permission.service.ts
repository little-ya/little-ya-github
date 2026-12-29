import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthService } from '../../auth/auth.service.js';
import type { CreatePermissionDto } from '../dto/create-permission.dto.js';
import type {
  AdminPermissionItemDto,
  AdminPermissionTreeNodeDto,
  DeletePermissionResponseDto,
} from '../dto/permission-response.dto.js';
import type { UpdatePermissionDto } from '../dto/update-permission.dto.js';
import { PERMISSION_TREE_ALLOWED_PERMISSIONS } from '../rbac.constants.js';
import {
  PermissionRepository,
  type PermissionRecord,
  type UpdatePermissionPatch,
} from '../repositories/permission.repository.js';
import { buildAdminPermissionTree } from '../utils/build-admin-permission-tree.js';

function toPermissionItemDto(
  record: PermissionRecord,
): AdminPermissionItemDto {
  return {
    id: record.id,
    permission_name: record.permission_name,
    permission_type: record.permission_type,
    permission_key: record.permission_key,
    icon: record.icon,
    route_path: record.route_path,
    component_path: record.component_path,
    parent_id: record.parent_id,
    sort: record.sort,
    marks: record.marks,
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

function normalizeParentId(parentId: number | null | undefined): number {
  return parentId ?? 0;
}

function pickUpdatePatch(dto: UpdatePermissionDto): UpdatePermissionPatch {
  const patch: UpdatePermissionPatch = {};
  if (dto.permission_name !== undefined) {
    patch.permission_name = dto.permission_name.trim();
  }
  if (dto.permission_type !== undefined) {
    patch.permission_type = dto.permission_type;
  }
  if (dto.permission_key !== undefined) {
    patch.permission_key = dto.permission_key.trim();
  }
  if (dto.parent_id !== undefined) {
    patch.parent_id = normalizeParentId(dto.parent_id);
  }
  if (dto.sort !== undefined) {
    patch.sort = dto.sort;
  }
  if (dto.icon !== undefined) {
    patch.icon = dto.icon;
  }
  if (dto.route_path !== undefined) {
    patch.route_path = dto.route_path;
  }
  if (dto.component_path !== undefined) {
    patch.component_path = dto.component_path;
  }
  if (dto.marks !== undefined) {
    patch.marks = dto.marks;
  }
  return patch;
}

@Injectable()
export class PermissionService {
  constructor(
    private readonly permissionRepository: PermissionRepository,
    private readonly authService: AuthService,
  ) {}

  async getTree(operatorId: number): Promise<AdminPermissionTreeNodeDto[]> {
    const access =
      await this.authService.getUserRolesAndPermissionKeys(operatorId);
    const hasPermission = PERMISSION_TREE_ALLOWED_PERMISSIONS.some((key) =>
      access.permissionKeys.includes(key),
    );
    if (!hasPermission) {
      throw new ForbiddenException('无访问权限');
    }

    const rows = await this.permissionRepository.findAllActive();
    return buildAdminPermissionTree(rows.map(toPermissionItemDto));
  }

  async findById(id: number): Promise<AdminPermissionItemDto> {
    const record = await this.permissionRepository.findActiveById(id);
    if (!record) {
      throw new NotFoundException('权限不存在');
    }
    return toPermissionItemDto(record);
  }

  async create(
    dto: CreatePermissionDto,
    operatorId: number,
  ): Promise<AdminPermissionItemDto> {
    const created = await this.permissionRepository.createPermission({
      permission_name: dto.permission_name.trim(),
      permission_type: dto.permission_type,
      permission_key: dto.permission_key.trim(),
      parent_id: normalizeParentId(dto.parent_id),
      sort: dto.sort ?? 0,
      icon: dto.icon ?? null,
      route_path: dto.route_path ?? null,
      component_path: dto.component_path ?? null,
      marks: dto.marks ?? null,
      operatorId,
    });
    return toPermissionItemDto(created);
  }

  async update(
    id: number,
    dto: UpdatePermissionDto,
    operatorId: number,
  ): Promise<AdminPermissionItemDto> {
    const patch = pickUpdatePatch(dto);
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }

    const updated = await this.permissionRepository.updatePermission({
      id,
      patch,
      operatorId,
    });
    if (!updated) {
      throw new NotFoundException('权限不存在');
    }
    return toPermissionItemDto(updated);
  }

  async remove(
    id: number,
    operatorId: number,
  ): Promise<DeletePermissionResponseDto> {
    const deleted = await this.permissionRepository.softDeletePermission(
      id,
      operatorId,
    );
    if (!deleted) {
      throw new NotFoundException('权限不存在');
    }
    return { id, deleted: true };
  }
}
