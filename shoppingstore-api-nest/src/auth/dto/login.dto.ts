import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';

const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class LoginDto {
  @ApiProperty({ example: 'zhang', description: '登录账号' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  account!: string;

  @ApiProperty({ example: '123456', description: '登录密码' })
  @IsString()
  @IsNotEmpty()
  password!: string;
}
