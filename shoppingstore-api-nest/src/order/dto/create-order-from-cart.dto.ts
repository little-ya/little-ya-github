import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_MYSQL_INT } from '../../common/utils/normalize-query.js';
import { MAX_ORDER_ITEMS } from './create-order.dto.js';

export class CreateOrderFromCartDto {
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

  @ApiPropertyOptional({
    type: [Number],
    example: [12, 15],
    minItems: 1,
    maxItems: MAX_ORDER_ITEMS,
    description:
      '可选指定结算的购物车项 ID 列表（不传时默认结算当前用户购物车中全部已勾选商品）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ORDER_ITEMS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_MYSQL_INT, { each: true })
  cart_item_ids?: number[];
}
