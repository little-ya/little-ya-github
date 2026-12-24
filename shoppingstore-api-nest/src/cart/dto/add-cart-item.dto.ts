import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_ORDER_ITEM_COUNT } from '../../common/constants/order-limits.js';
import { MAX_MYSQL_INT } from '../../common/utils/normalize-query.js';

export class AddCartItemDto {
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
    description: '加入购物车的数量（正整数，同商品自动累加）',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_ITEM_COUNT)
  count!: number;
}
