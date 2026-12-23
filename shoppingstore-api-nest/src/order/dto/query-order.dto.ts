import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import {
  parseOptionalNumber,
  trimToUndefined,
} from '../../common/utils/normalize-query.js';
import { OrderStatus } from '../domain/order-status.enum.js';

export class QueryOrderDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: [0, 1, 2, 3, 4, 5],
    example: 0,
    description:
      '订单状态码筛选：0待付款 1待发货 2已发货 3已退货 4已完成 5已取消',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(OrderStatus.PENDING_PAYMENT)
  @Max(OrderStatus.CANCELLED)
  order_status?: OrderStatus;

  @ApiPropertyOptional({
    example: 'SO000000000001',
    maxLength: 40,
    description: '按对外订单号筛选（支持包含匹配）',
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(40)
  order_no?: string;
}
