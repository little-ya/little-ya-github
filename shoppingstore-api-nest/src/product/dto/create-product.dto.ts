import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
import { IsSafePhotoUrl } from '../../common/validators/is-safe-photo-url.validator.js';

export const MAX_PRODUCT_PHOTOS = 9;
export const MAX_PRODUCT_STOCK = 99_999_999;

export class CreateProductDto {
  @ApiProperty({ example: '三只松鼠坚果大礼包', maxLength: 255 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_name!: string;

  @ApiProperty({ example: '1斤装', maxLength: 255 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_size!: string;

  @ApiProperty({
    example: 178.5,
    minimum: 0,
    maximum: 99999999.99,
    description: '商品价格（最多 2 位小数）',
  })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsMaxDecimalPlaces(2)
  @Min(0)
  @Max(99999999.99)
  product_price!: number;

  @ApiPropertyOptional({
    example: 100,
    minimum: 0,
    maximum: MAX_PRODUCT_STOCK,
    default: 0,
    description: '可售库存（非负整数，默认 0）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_PRODUCT_STOCK)
  stock?: number;

  @ApiProperty({ example: '包含核桃、夏威夷果、腰果', maxLength: 255 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  product_detail!: string;

  @ApiProperty({
    example: 7,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '所属有效商品分类 ID',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  classification_id!: number;

  @ApiPropertyOptional({
    type: [String],
    maxItems: MAX_PRODUCT_PHOTOS,
    example: ['/uploads/products/2026-12/sample.png'],
    description: '可选初始图片地址列表（相对路径或 http/https 链接）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(MAX_PRODUCT_PHOTOS)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  @IsSafePhotoUrl({ each: true })
  photo_urls?: string[];
}
