import { ApiProperty } from '@nestjs/swagger';
import { PaginatedMetaDto } from '../../common/dto/paginated-response.dto.js';

export class ProductClassificationSummaryDto {
  @ApiProperty({ example: 7 })
  id!: number;

  @ApiProperty({ example: '零食' })
  product_type!: string;
}

export class ProductPhotoDto {
  @ApiProperty({ example: 10 })
  id!: number;

  @ApiProperty({ example: '/uploads/products/2026-12/sample.png' })
  img_url!: string;
}

export class ProductItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: '三只松鼠大礼包' })
  product_name!: string;

  @ApiProperty({ example: '1斤' })
  product_size!: string;

  @ApiProperty({ example: 178 })
  product_price!: number;

  @ApiProperty({ example: 100, description: '当前可售库存' })
  stock!: number;

  @ApiProperty({ example: '猪肉铺，夏威夷果，纸皮核桃，杏仁，腰果' })
  product_detail!: string;

  @ApiProperty({ example: 7 })
  classification_id!: number;

  @ApiProperty({
    type: ProductClassificationSummaryDto,
    nullable: true,
    description: '所属未软删分类；历史商品指向已软删分类时返回 null',
  })
  classification!: ProductClassificationSummaryDto | null;

  @ApiProperty({ type: [ProductPhotoDto] })
  photos!: ProductPhotoDto[];

  @ApiProperty({ example: '2023-10-28T18:20:01.000Z' })
  create_at!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  update_at!: string | null;
}

export class ProductPageResponseDto extends PaginatedMetaDto {
  @ApiProperty({ type: [ProductItemDto] })
  items!: ProductItemDto[];
}

export class DeleteProductResponseDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: true })
  deleted!: true;
}

export class DeleteProductPhotoResponseDto {
  @ApiProperty({ example: 10 })
  id!: number;

  @ApiProperty({ example: 1 })
  product_id!: number;

  @ApiProperty({ example: true })
  deleted!: true;
}
