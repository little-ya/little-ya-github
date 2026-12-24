import { ApiProperty } from '@nestjs/swagger';

export class CartItemDto {
  @ApiProperty({ example: 12, description: '购物车项 ID' })
  id!: number;

  @ApiProperty({ example: 1, description: '商品 ID' })
  product_id!: number;

  @ApiProperty({ example: '坚果礼盒', description: '商品名称' })
  product_name!: string;

  @ApiProperty({ example: '500g', description: '商品规格' })
  product_size!: string;

  @ApiProperty({ example: 19.99, description: '商品当前单价（元）' })
  product_price!: number;

  @ApiProperty({ example: 100, description: '商品当前可售库存' })
  stock!: number;

  @ApiProperty({ example: false, description: '商品是否已软删除/下架' })
  product_deleted!: boolean;

  @ApiProperty({
    type: 'string',
    nullable: true,
    example: '/uploads/products/2026-12/a.png',
    description: '商品首图地址（无图片时为 null）',
  })
  cover_img!: string | null;

  @ApiProperty({ example: 2, description: '购买数量' })
  count!: number;

  @ApiProperty({ example: true, description: '是否勾选结算' })
  selected!: boolean;

  @ApiProperty({ example: 39.98, description: '单项小计（元）' })
  subtotal!: number;

  @ApiProperty({ example: '2026-12-24T02:00:00.000Z' })
  create_at!: string;

  @ApiProperty({
    type: 'string',
    nullable: true,
    example: null,
  })
  update_at!: string | null;
}

export class CartSummaryDto {
  @ApiProperty({ type: [CartItemDto], description: '当前用户有效购物车明细' })
  items!: CartItemDto[];

  @ApiProperty({ example: 3, description: '购物车商品总件数' })
  total_count!: number;

  @ApiProperty({
    example: 2,
    description: '已勾选且未下架商品总件数',
  })
  selected_count!: number;

  @ApiProperty({
    example: 39.98,
    description: '已勾选且未下架商品总金额（元）',
  })
  selected_total_amount!: number;
}

export class DeleteCartItemResponseDto {
  @ApiProperty({ example: 12, description: '被移除的购物车项 ID' })
  id!: number;

  @ApiProperty({ example: true })
  deleted!: boolean;
}
