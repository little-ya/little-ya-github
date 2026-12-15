import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  MAX_MYSQL_INT,
  emptyToUndefined,
  parseOptionalBoolean,
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/normalize-query.js';
import { IsMaxDecimalPlaces } from '../../common/validators/is-max-decimal-places.validator.js';

export const PRODUCT_SORT_FIELDS = [
  'id',
  'product_price',
  'create_at',
] as const;
export type ProductSortField = (typeof PRODUCT_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export class QueryProductDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '坚果',
    maxLength: 100,
    description: '综合关键词（匹配商品名称、详情或规格）',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @ApiPropertyOptional({
    example: '手机',
    maxLength: 100,
    description: '商品名称模糊搜索',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  product_name?: string;

  @ApiPropertyOptional({
    example: '零食',
    maxLength: 100,
    description: '商品分类名称模糊搜索（仅匹配未软删分类）',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(100)
  product_type?: string;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '按分类 ID 筛选',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  classification_id?: number;

  @ApiPropertyOptional({
    example: true,
    default: true,
    description: '传入 classification_id 时是否包含全部有效子分类（默认 true）',
  })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  include_children?: boolean;

  @ApiPropertyOptional({
    example: 10,
    minimum: 0,
    maximum: 99999999.99,
    description: '最低价（含）',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsMaxDecimalPlaces(2)
  @Min(0)
  @Max(99999999.99)
  min_price?: number;

  @ApiPropertyOptional({
    example: 500,
    minimum: 0,
    maximum: 99999999.99,
    description: '最高价（含）',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsMaxDecimalPlaces(2)
  @Min(0)
  @Max(99999999.99)
  max_price?: number;

  @ApiPropertyOptional({
    enum: PRODUCT_SORT_FIELDS,
    default: 'id',
    description: '排序字段',
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(PRODUCT_SORT_FIELDS)
  sort_by?: ProductSortField;

  @ApiPropertyOptional({
    enum: SORT_ORDERS,
    default: 'desc',
    description: '排序方向',
  })
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(SORT_ORDERS)
  sort_order?: SortOrder;
}
