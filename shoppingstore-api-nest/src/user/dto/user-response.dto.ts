import { ApiProperty } from '@nestjs/swagger';
import { SafeUserDto } from '../../auth/dto/auth-response.dto.js';
import { PaginatedMetaDto } from '../../common/dto/paginated-response.dto.js';

export class UserRoleSummaryDto {
  @ApiProperty({ example: 2, description: '角色 ID' })
  id!: number;

  @ApiProperty({ example: 'buyer', description: '角色名称' })
  role_name!: string;
}

export class AdminUserItemDto extends SafeUserDto {
  @ApiProperty({
    type: [UserRoleSummaryDto],
    description: '用户当前有效角色列表',
  })
  roles!: UserRoleSummaryDto[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-28T04:00:00.000Z',
    description: '创建时间',
  })
  create_at!: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    example: '2026-12-28T04:10:00.000Z',
    description: '最后修改时间',
  })
  update_at!: Date | null;
}

export class AdminUserPageResponseDto extends PaginatedMetaDto {
  @ApiProperty({
    type: [AdminUserItemDto],
    description: '当前页用户列表',
  })
  items!: AdminUserItemDto[];
}

export class AvatarUploadResponseDto {
  @ApiProperty({
    example:
      '/uploads/avatars/2026-12/550e8400-e29b-41d4-a716-446655440000.png',
    description: '头像访问地址',
  })
  url!: string;
}

export class PasswordUpdatedResponseDto {
  @ApiProperty({ example: true, description: '密码更新是否成功' })
  updated!: true;
}

export class PasswordResetRequestedResponseDto {
  @ApiProperty({
    example: true,
    description: '请求已受理（防账号枚举统一返回 true）',
  })
  accepted!: true;
}

export class DeleteUserResponseDto {
  @ApiProperty({ example: 10, description: '已软删除的用户 ID' })
  id!: number;

  @ApiProperty({ example: true, description: '删除是否成功' })
  deleted!: true;
}
