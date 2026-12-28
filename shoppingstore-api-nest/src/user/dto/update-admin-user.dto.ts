import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';
import { IsSafeAvatarUrl } from './avatar-url.validator.js';

export class UpdateAdminUserDto {
  @ApiPropertyOptional({
    example: 'staff01_new',
    minLength: 3,
    maxLength: 50,
    description: '登录账号',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  account?: string;

  @ApiPropertyOptional({
    example: '运营主管',
    maxLength: 50,
    description: '昵称（不可为空白）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  nick_name?: string;

  @ApiPropertyOptional({
    example: '13900139000',
    maxLength: 30,
    description: '手机号（传空字符串可清空）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  telephone?: string;

  @ApiPropertyOptional({
    example: 'staff01@example.com',
    maxLength: 255,
    description: '邮箱（传空字符串可清空）',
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
    description: '头像地址（站内相对路径、http/https 链接，或空字符串清空）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  @IsSafeAvatarUrl()
  avatar?: string;
}
