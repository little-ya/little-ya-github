import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';

export class RequestPasswordResetDto {
  @ApiProperty({
    example: 'admin',
    maxLength: 255,
    description: '待找回密码的登录账号（对齐登录接口 255 字符上限）',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  account!: string;
}
