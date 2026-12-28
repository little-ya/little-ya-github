import { ApiProperty } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  BCRYPT_MAX_PASSWORD_UTF8_BYTES,
  MaxUtf8Bytes,
} from '../../common/validators/max-utf8-bytes.validator.js';

export class ChangePasswordDto {
  @ApiProperty({
    example: 'OldSecret123',
    maxLength: 128,
    description: '当前登录密码（兼容历史 MD5、bcrypt 与 128 字符历史凭据）',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  current_password!: string;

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
