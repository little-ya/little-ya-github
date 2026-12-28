import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';
import { IsSafeAvatarUrl } from './avatar-url.validator.js';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    example: '小明',
    maxLength: 50,
    description: '用户昵称（不可为空白）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  nick_name?: string;

  @ApiPropertyOptional({
    example: '13800138000',
    maxLength: 30,
    description: '手机号（传空字符串可清空）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  telephone?: string;

  @ApiPropertyOptional({
    example: 'alice@example.com',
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
