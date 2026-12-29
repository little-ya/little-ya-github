import { ApiProperty } from '@nestjs/swagger';
import { PaginatedMetaDto } from '../../common/dto/paginated-response.dto.js';

export class RoleSummaryDto {
  @ApiProperty({ example: 1, description: '角色 ID' })
  id!: number;

  @ApiProperty({ example: '超级管理员', description: '角色名称' })
  role_name!: string;
}

export class RoleItemDto extends RoleSummaryDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-29T00:00:00.000Z',
    description: '创建时间',
  })
  create_at!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: null,
    description: '最后修改时间',
  })
  update_at!: string | null;
}

export class AdminRolePageResponseDto extends PaginatedMetaDto {
  @ApiProperty({
    type: [RoleItemDto],
    description: '当前页角色列表',
  })
  items!: RoleItemDto[];
}

export class DeleteRoleResponseDto {
  @ApiProperty({ example: 3, description: '已软删除的角色 ID' })
  id!: number;

  @ApiProperty({ example: true, description: '删除是否成功' })
  deleted!: true;
}

export class RolePermissionSummaryDto {
  @ApiProperty({ example: 1, description: '权限 ID' })
  id!: number;

  @ApiProperty({ example: '角色列表', description: '权限名称' })
  permission_name!: string;

  @ApiProperty({ example: 'roleInfo:getListByPage', description: '权限标识' })
  permission_key!: string;

  @ApiProperty({ example: 1, description: '权限类型：0=目录，1=页面，2=按钮' })
  permission_type!: number;
}

export class RolePermissionsResponseDto {
  @ApiProperty({ example: 1, description: '角色 ID' })
  role_id!: number;

  @ApiProperty({
    type: [Number],
    example: [1, 2, 3],
    description: '当前角色绑定的有效权限 ID 列表',
  })
  permission_ids!: number[];

  @ApiProperty({
    type: [RolePermissionSummaryDto],
    description: '当前角色绑定的有效权限摘要列表',
  })
  permissions!: RolePermissionSummaryDto[];
}
