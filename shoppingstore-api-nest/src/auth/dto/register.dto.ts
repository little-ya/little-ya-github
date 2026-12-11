import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class RegisterDto {
  @ApiProperty({
    example: 'alice',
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
    example: 'Secret123',
    minLength: 6,
    maxLength: 64,
    description: '登录密码',
  })
  @IsString()
  @MinLength(6)
  @MaxLength(64)
  password!: string;

  @ApiPropertyOptional({
    example: 'Alice',
    maxLength: 50,
    description: '昵称（默认同账号）',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(50)
  nick_name?: string;

  @ApiPropertyOptional({
    example: '13800138000',
    maxLength: 30,
    description: '手机号',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(30)
  telephone?: string;

  @ApiPropertyOptional({
    example: 'alice@example.com',
    maxLength: 255,
    description: '邮箱',
  })
  @IsOptional()
  @Transform(trimString)
  @IsEmail()
  @MaxLength(255)
  email?: string;

  @ApiPropertyOptional({
    example: '/uploads/avatar.png',
    maxLength: 255,
    description: '头像地址',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  avatar?: string;
}
