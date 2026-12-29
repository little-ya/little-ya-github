import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/normalize-query.js';

export class QueryAdminRoleDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '管理员',
    maxLength: 255,
    description: '按角色名称模糊筛选',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(255)
  role_name?: string;
}
