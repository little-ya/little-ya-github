import { ApiProperty } from '@nestjs/swagger';
import { PaginatedMetaDto } from '../../common/dto/paginated-response.dto.js';

export class OrderAddressDto {
  @ApiProperty({ example: 3 })
  id!: number;

  @ApiProperty({ example: '张三' })
  receiver_name!: string;

  @ApiProperty({ example: '13800138000' })
  receiver_phone!: string;

  @ApiProperty({ example: '广东省' })
  province!: string;

  @ApiProperty({ example: '深圳市' })
  city!: string;

  @ApiProperty({ example: '南山区' })
  area!: string;

  @ApiProperty({ example: '科技园路 1 号' })
  address_detail!: string;

  @ApiProperty({
    example: false,
    description: '关联收货地址是否已被软删（兼容历史订单展示）',
  })
  is_deleted!: boolean;
}

export class OrderItemDto {
  @ApiProperty({ example: 1 })
  product_id!: number;

  @ApiProperty({ example: '三只松鼠大礼包' })
  product_name!: string;

  @ApiProperty({ example: '1斤' })
  product_size!: string;

  @ApiProperty({ example: 2 })
  product_count!: number;

  @ApiProperty({ example: 178 })
  product_price!: number;

  @ApiProperty({ example: 356 })
  subtotal!: number;

  @ApiProperty({
    example: false,
    description: '关联商品是否已被软删（兼容历史订单展示）',
  })
  product_deleted!: boolean;
}

export class OrderDetailDto {
  @ApiProperty({ example: 'SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c' })
  order_no!: string;

  @ApiProperty({
    example: 0,
    description: '订单状态码：0待付款 1待发货 2已发货 3已退货 4已完成 5已取消',
  })
  order_status!: number;

  @ApiProperty({ example: '待付款' })
  order_status_label!: string;

  @ApiProperty({ example: 356 })
  order_total_amount!: number;

  @ApiProperty({
    type: OrderAddressDto,
    nullable: true,
    description:
      '收货地址；买家侧若历史订单关联地址不属于当前买家则隐藏返回 null 防止泄露他人隐私',
  })
  address!: OrderAddressDto | null;

  @ApiProperty({ type: [OrderItemDto] })
  items!: OrderItemDto[];

  @ApiProperty({ type: String, nullable: true, example: null })
  pay_at!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  ship_at!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  return_at!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  finish_at!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  cancel_at!: string | null;

  @ApiProperty({ example: '2026-12-21T07:00:00.000Z' })
  create_at!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  update_at!: string | null;
}

export class OrderBuyerDto {
  @ApiProperty({ example: 2 })
  id!: number;

  @ApiProperty({ example: 'buyer01' })
  account!: string;

  @ApiProperty({ example: '张三' })
  nick_name!: string;
}

export class AdminOrderDetailDto extends OrderDetailDto {
  @ApiProperty({ type: OrderBuyerDto })
  buyer!: OrderBuyerDto;
}

export class OrderPageResponseDto extends PaginatedMetaDto {
  @ApiProperty({ type: [OrderDetailDto] })
  items!: OrderDetailDto[];
}

export class AdminOrderPageResponseDto extends PaginatedMetaDto {
  @ApiProperty({ type: [AdminOrderDetailDto] })
  items!: AdminOrderDetailDto[];
}

export class DeleteOrderResponseDto {
  @ApiProperty({ example: 'SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c' })
  order_no!: string;

  @ApiProperty({ example: true })
  deleted!: true;
}
