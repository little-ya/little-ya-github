import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';

export class ConfirmPasswordResetDto {
  @ApiProperty({
    example: 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-abcdef',
    minLength: 16,
    maxLength: 128,
    description: '邮件中的一次性密码重置令牌',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MinLength(16)
  @MaxLength(128)
  token!: string;

  @ApiProperty({
    example: 'NewSecret123',
    minLength: 6,
    maxLength: 64,
    description: '新密码（6–64 位，不能全为空白字符）',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  @Matches(/\S/, { message: '新密码不能全为空白字符' })
  new_password!: string;
}
