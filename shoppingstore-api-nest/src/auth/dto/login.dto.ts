import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from './transforms.js';

export class LoginDto {
  @ApiProperty({ example: 'zhang', maxLength: 255, description: '登录账号' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  account!: string;

  @ApiProperty({ example: '123456', maxLength: 128, description: '登录密码' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
