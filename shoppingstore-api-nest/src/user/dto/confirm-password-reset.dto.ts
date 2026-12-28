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
import {
  BCRYPT_MAX_PASSWORD_UTF8_BYTES,
  MaxUtf8Bytes,
} from '../../common/validators/max-utf8-bytes.validator.js';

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
  @MaxUtf8Bytes(BCRYPT_MAX_PASSWORD_UTF8_BYTES, {
    message: '新密码 UTF-8 字节长度不能超过 72 字节',
  })
  @Matches(/\S/, { message: '新密码不能全为空白字符' })
  new_password!: string;
}
