import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, Max, Min, ValidateIf } from 'class-validator';
import { MAX_ORDER_ITEM_COUNT } from '../../common/constants/order-limits.js';

export class UpdateCartItemDto {
  @ApiPropertyOptional({
    example: 3,
    minimum: 1,
    maximum: MAX_ORDER_ITEM_COUNT,
    description: '新的购买数量（正整数，不得超过商品当前库存）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_ORDER_ITEM_COUNT)
  count?: number;

  @ApiPropertyOptional({
    example: true,
    description: '是否勾选参与默认结算',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  selected?: boolean;
}
