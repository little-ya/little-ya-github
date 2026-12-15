import { ApiProperty } from '@nestjs/swagger';
import { PaginatedMetaDto } from '../../common/dto/paginated-response.dto.js';
import type { ClassificationTreeNode } from '../utils/build-classification-tree.js';

export class ClassificationItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: '电子产品' })
  product_type!: string;

  @ApiProperty({ type: Number, nullable: true, example: null })
  parent_id!: number | null;

  @ApiProperty({ example: 0 })
  sort!: number;

  @ApiProperty({ example: '2023-10-28T18:05:32.000Z' })
  create_at!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  update_at!: string | null;
}

export class ClassificationTreeNodeDto
  extends ClassificationItemDto
  implements ClassificationTreeNode
{
  @ApiProperty({ type: () => [ClassificationTreeNodeDto] })
  children!: ClassificationTreeNodeDto[];
}

export class ClassificationPageResponseDto extends PaginatedMetaDto {
  @ApiProperty({ type: [ClassificationItemDto] })
  items!: ClassificationItemDto[];
}

export class DeleteClassificationResponseDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: true })
  deleted!: true;
}
