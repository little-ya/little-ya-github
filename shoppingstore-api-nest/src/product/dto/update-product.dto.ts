import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MAX_MYSQL_INT,
  trimString,
} from '../../common/utils/normalize-query.js';
import { IsMaxDecimalPlaces } from '../../common/validators/is-max-decimal-places.validator.js';
import { MAX_PRODUCT_STOCK } from './create-product.dto.js';

export class UpdateProductDto {
  @ApiPropertyOptional({ example: '三只松鼠坚果礼盒升级版', maxLength: 255 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_name?: string;

  @ApiPropertyOptional({ example: '2斤装', maxLength: 255 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_size?: string;

  @ApiPropertyOptional({
    example: 199.9,
    minimum: 0,
    maximum: 99999999.99,
    description: '商品价格（最多 2 位小数）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsMaxDecimalPlaces(2)
  @Min(0)
  @Max(99999999.99)
  product_price?: number;

  @ApiPropertyOptional({
    example: 50,
    minimum: 0,
    maximum: MAX_PRODUCT_STOCK,
    description: '可售库存（非负整数）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_PRODUCT_STOCK)
  stock?: number;

  @ApiPropertyOptional({ example: '升级大份装', maxLength: 255 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_detail?: string;

  @ApiPropertyOptional({
    example: 7,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '所属有效商品分类 ID',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  classification_id?: number;
}
