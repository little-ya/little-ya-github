import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { trimToUndefined } from '../../common/utils/normalize-query.js';

export class QueryAdminUserDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: 'admin',
    maxLength: 50,
    description: '按账号模糊筛选',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(50)
  account?: string;

  @ApiPropertyOptional({
    example: '138',
    maxLength: 30,
    description: '按手机号模糊筛选',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(30)
  telephone?: string;
}
