import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';

export class CreateRoleDto {
  @ApiProperty({
    example: '运营管理员',
    maxLength: 255,
    description: '角色名称（有效角色内唯一）',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  role_name!: string;
}
