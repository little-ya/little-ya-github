import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';

export class UpdateRoleDto {
  @ApiPropertyOptional({
    example: '内容运营管理员',
    maxLength: 255,
    description: '角色名称（有效角色内唯一）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  role_name?: string;
}
