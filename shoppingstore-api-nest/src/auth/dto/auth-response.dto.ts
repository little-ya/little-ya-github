import { ApiProperty } from '@nestjs/swagger';
import type { PermissionTreeNode } from '../utils/build-permission-tree.js';

export class SafeUserDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'zhang' })
  account!: string;

  @ApiProperty({ example: '管理员' })
  nick_name!: string;

  @ApiProperty({ example: '' })
  avatar!: string;

  @ApiProperty({ example: '13800138000' })
  telephone!: string;

  @ApiProperty({ example: 'admin@example.com' })
  email!: string;
}

export class PermissionNodeDto implements PermissionTreeNode {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: '系统管理' })
  permission_name!: string;

  @ApiProperty({ example: 0, description: '0=目录，1=页面，2=按钮' })
  permission_type!: number;

  @ApiProperty({ example: 'system' })
  permission_key!: string;

  @ApiProperty({ type: String, nullable: true, example: 'setting' })
  icon!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '/system' })
  route_path!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  component_path!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 0 })
  parent_id!: number | null;

  @ApiProperty({ example: 1 })
  sort!: number;

  @ApiProperty({ type: () => [PermissionNodeDto] })
  children!: PermissionNodeDto[];
}

export class RegisterResponseDto {
  @ApiProperty({ description: 'JWT Bearer Token' })
  accessToken!: string;

  @ApiProperty({ type: SafeUserDto })
  user!: SafeUserDto;
}

export class ProfileResponseDto {
  @ApiProperty({ type: SafeUserDto })
  user!: SafeUserDto;

  @ApiProperty({ type: [String], example: ['超级管理员'] })
  roles!: string[];

  @ApiProperty({ type: [String], example: ['system:user:list'] })
  permissionKeys!: string[];

  @ApiProperty({ type: [PermissionNodeDto] })
  permissionTree!: PermissionNodeDto[];
}

export class LoginResponseDto extends ProfileResponseDto {
  @ApiProperty({ description: 'JWT Bearer Token' })
  accessToken!: string;
}
