import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_ORDER_ITEM_COUNT } from '../../common/constants/order-limits.js';
import { MAX_MYSQL_INT } from '../../common/utils/normalize-query.js';

export const MAX_ORDER_ITEMS = 50;

export class CreateOrderItemDto {
  @ApiProperty({
    example: 1,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '商品正整数 ID',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  product_id!: number;

  @ApiProperty({
    example: 2,
    minimum: 1,
    maximum: MAX_ORDER_ITEM_COUNT,
    description: '购买数量（正整数）',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_ITEM_COUNT)
  product_count!: number;
}

export class CreateOrderDto {
  @ApiProperty({
    example: 3,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '收货地址 ID（须归属当前登录用户且未软删）',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  address_id!: number;

  @ApiProperty({
    type: [CreateOrderItemDto],
    minItems: 1,
    maxItems: MAX_ORDER_ITEMS,
    description: '订单商品明细（1–50 项，不允许重复 product_id）',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_ITEMS)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
