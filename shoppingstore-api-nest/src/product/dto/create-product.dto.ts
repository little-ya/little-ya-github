import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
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

export const MAX_PRODUCT_PHOTOS = 9;
// 拒绝空串、单独 "/"、协议相对路径 "//" 或 "/\" 以及控制字符
const SAFE_PHOTO_URL_PATTERN =
  /^(?:\/(?![/\\])[^\s\p{Cc}]+|https?:\/\/[^\s\p{Cc}]+)$/u;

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
  @Matches(SAFE_PHOTO_URL_PATTERN, {
    each: true,
    message: '图片地址必须为非空站内相对路径或 http/https 链接',
  })
  photo_urls?: string[];
}
