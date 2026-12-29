import { ApiProperty } from '@nestjs/swagger';
import type { AdminPermissionTreeNode } from '../utils/build-admin-permission-tree.js';

export class AdminPermissionItemDto {
  @ApiProperty({ example: 1, description: '权限 ID' })
  id!: number;

  @ApiProperty({ example: '角色管理', description: '权限名称' })
  permission_name!: string;

  @ApiProperty({ example: 1, description: '权限类型：0=目录，1=页面，2=按钮' })
  permission_type!: number;

  @ApiProperty({ example: 'roleInfo:getListByPage', description: '权限标识' })
  permission_key!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'UserFilled',
    description: '图标名称',
  })
  icon!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/manager/roleInfoList',
    description: '前端路由路径',
  })
  route_path!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '/views/roleInfo/RoleInfoList',
    description: '前端组件路径',
  })
  component_path!: string | null;

  @ApiProperty({ example: 0, description: '父权限 ID（0 表示根节点）' })
  parent_id!: number;

  @ApiProperty({ example: 10, description: '同级排序值（升序）' })
  sort!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '角色列表页面',
    description: '权限说明备注',
  })
  marks!: string | null;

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

export class AdminPermissionTreeNodeDto
  extends AdminPermissionItemDto
  implements AdminPermissionTreeNode
{
  @ApiProperty({
    type: () => [AdminPermissionTreeNodeDto],
    description: '子权限列表',
  })
  children!: AdminPermissionTreeNodeDto[];
}

export class DeletePermissionResponseDto {
  @ApiProperty({ example: 10, description: '已软删除的权限 ID' })
  id!: number;

  @ApiProperty({ example: true, description: '删除是否成功' })
  deleted!: true;
}
