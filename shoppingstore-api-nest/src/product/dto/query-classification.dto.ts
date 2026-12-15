import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  MAX_MYSQL_INT,
  parseOptionalBoolean,
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/normalize-query.js';

export class QueryClassificationDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '电子',
    maxLength: 100,
    description: '分类名称模糊搜索',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  product_type?: string;

  @ApiPropertyOptional({
    example: 0,
    minimum: 0,
    maximum: MAX_MYSQL_INT,
    description: '按父分类筛选（传 0 查询顶级分类）',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_MYSQL_INT)
  parent_id?: number;

  @ApiPropertyOptional({
    example: true,
    description: '仅查询顶级分类（与非零 parent_id 互斥）',
  })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  root_only?: boolean;
}
