import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProductDetailCacheService } from '../../cache/product-detail-cache.service.js';
import {
  buildPaginatedResult,
  type PaginatedResult,
} from '../../common/dto/paginated-response.dto.js';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
} from '../../common/dto/pagination-query.dto.js';
import type {
  ClassificationItemDto,
  ClassificationTreeNodeDto,
  DeleteClassificationResponseDto,
} from '../dto/classification-response.dto.js';
import type { CreateClassificationDto } from '../dto/create-classification.dto.js';
import type { QueryClassificationDto } from '../dto/query-classification.dto.js';
import type { UpdateClassificationDto } from '../dto/update-classification.dto.js';
import {
  ClassificationRepository,
  type ClassificationRecord,
} from '../repositories/classification.repository.js';
import { ProductRepository } from '../repositories/product.repository.js';
import { buildClassificationTree } from '../utils/build-classification-tree.js';

function toClassificationDto(
  record: ClassificationRecord,
): ClassificationItemDto {
  return {
    id: record.id,
    product_type: record.product_type,
    parent_id: record.parent_id === 0 ? null : record.parent_id,
    sort: record.sort,
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

@Injectable()
export class ClassificationService {
  constructor(
    private readonly repository: ClassificationRepository,
    private readonly productRepository: ProductRepository,
    private readonly productDetailCache: ProductDetailCacheService,
  ) {}

  async getTree(): Promise<ClassificationTreeNodeDto[]> {
    const rows = await this.repository.findAllActive();
    return buildClassificationTree(rows);
  }

  async findPage(
    query: QueryClassificationDto,
  ): Promise<PaginatedResult<ClassificationItemDto>> {
    if (query.root_only === true && query.parent_id && query.parent_id > 0) {
      throw new BadRequestException('root_only 与非零 parent_id 不能同时指定');
    }

    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const filterByParent =
      query.root_only === true || query.parent_id !== undefined;
    const parentId =
      query.root_only === true || query.parent_id === 0
        ? null
        : (query.parent_id ?? null);

    const { items, total } = await this.repository.findPage({
      product_type: query.product_type,
      parent_id: parentId,
      filterByParent,
      page,
      pageSize,
    });

    return buildPaginatedResult(
      items.map(toClassificationDto),
      total,
      page,
      pageSize,
    );
  }

  async findById(id: number): Promise<ClassificationItemDto> {
    const record = await this.repository.findActiveById(id);
    if (!record) {
      throw new NotFoundException('商品分类不存在');
    }
    return toClassificationDto(record);
  }

  async create(
    dto: CreateClassificationDto,
    userId: number,
  ): Promise<ClassificationItemDto> {
    const created = await this.repository.create({
      product_type: dto.product_type,
      parent_id: dto.parent_id ?? null,
      sort: dto.sort ?? 0,
      created_by: userId,
    });
    return toClassificationDto(created);
  }

  async update(
    id: number,
    dto: UpdateClassificationDto,
    userId: number,
  ): Promise<ClassificationItemDto> {
    const hasField =
      dto.product_type !== undefined ||
      dto.parent_id !== undefined ||
      dto.sort !== undefined;
    if (!hasField) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }

    const updated = await this.repository.updateActive(id, {
      ...(dto.product_type !== undefined
        ? { product_type: dto.product_type }
        : {}),
      ...(dto.parent_id !== undefined ? { parent_id: dto.parent_id } : {}),
      ...(dto.sort !== undefined ? { sort: dto.sort } : {}),
      updated_by: userId,
    });

    if (!updated) {
      throw new NotFoundException('商品分类不存在');
    }

    if (dto.product_type !== undefined) {
      const affectedProductIds =
        await this.productRepository.findActiveIdsByClassificationId(id);
      await this.productDetailCache.invalidateMany(affectedProductIds);
    }

    return toClassificationDto(updated);
  }

  async remove(
    id: number,
    userId: number,
  ): Promise<DeleteClassificationResponseDto> {
    await this.repository.softDeleteIfUnused(id, userId);
    return { id, deleted: true };
  }
}
