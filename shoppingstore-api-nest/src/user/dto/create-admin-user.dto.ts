import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  MAX_MYSQL_INT,
  trimString,
} from '../../common/utils/normalize-query.js';
import {
  BCRYPT_MAX_PASSWORD_UTF8_BYTES,
  MaxUtf8Bytes,
} from '../../common/validators/max-utf8-bytes.validator.js';
import { MAX_ASSIGNABLE_ROLES } from '../user.constants.js';
import { IsSafeAvatarUrl } from './avatar-url.validator.js';

export class CreateAdminUserDto {
  @ApiProperty({
    example: 'staff01',
    minLength: 3,
    maxLength: 50,
    description: '登录账号',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  account!: string;

  @ApiProperty({
    example: 'Staff123456!',
    minLength: 6,
    maxLength: 64,
    description: '初始密码（6–64 位，不能全为空白字符）',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  @MaxUtf8Bytes(BCRYPT_MAX_PASSWORD_UTF8_BYTES, {
    message: '密码 UTF-8 字节长度不能超过 72 字节',
  })
  @Matches(/\S/, { message: '密码不能全为空白字符' })
  password!: string;

  @ApiPropertyOptional({
    example: '运营专员',
    maxLength: 50,
    description: '昵称（默认同账号）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(50)
  nick_name?: string;

  @ApiPropertyOptional({
    example: '13800138000',
    maxLength: 30,
    description: '手机号',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  telephone?: string;

  @ApiPropertyOptional({
    example: 'staff01@example.com',
    maxLength: 255,
    description: '邮箱',
  })
  @Transform(trimString)
  @ValidateIf((_, value: unknown) => value !== undefined && value !== '')
  @IsString()
  @MaxLength(255)
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({
    example: '/uploads/avatars/2026-12/demo.png',
    maxLength: 255,
    description: '头像地址（站内相对路径、http/https 链接，或空字符串）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  @IsSafeAvatarUrl()
  avatar?: string;

  @ApiPropertyOptional({
    type: [Number],
    example: [2],
    description:
      '初始分配的角色 ID 列表（需额外具备 userRoleInfo:saveRoleData 权限；未传时若存在默认普通用户角色 ID=2 则自动绑定）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(MAX_ASSIGNABLE_ROLES)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_MYSQL_INT, { each: true })
  role_ids?: number[];
}
