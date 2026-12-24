import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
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
import {
  STORAGE_SERVICE,
  type StorageService,
  type StoredFile,
} from '../../storage/storage.interface.js';
import type { CreateProductDto } from '../dto/create-product.dto.js';
import type {
  DeleteProductPhotoResponseDto,
  DeleteProductResponseDto,
  ProductItemDto,
  ProductPhotoDto,
} from '../dto/product-response.dto.js';
import type { QueryProductDto } from '../dto/query-product.dto.js';
import type { UpdateProductDto } from '../dto/update-product.dto.js';
import { ClassificationRepository } from '../repositories/classification.repository.js';
import {
  ProductRepository,
  type ProductRecord,
} from '../repositories/product.repository.js';
import { collectDescendantClassificationIds } from '../utils/build-classification-tree.js';
import { validateImageFile } from '../utils/image-file.validator.js';

function toProductDto(record: ProductRecord): ProductItemDto {
  const classification =
    record.product_classfication && !record.product_classfication.is_del
      ? {
          id: record.product_classfication.id,
          product_type: record.product_classfication.product_type,
        }
      : null;

  return {
    id: record.id,
    product_name: record.product_name,
    product_size: record.product_size,
    product_price: Number(record.product_price),
    stock: record.stock,
    product_detail: record.product_detail,
    classification_id: record.classfication_id,
    classification,
    photos: record.photo_info.map((photo) => ({
      id: photo.id,
      img_url: photo.img_url,
    })),
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

@Injectable()
export class ProductService {
  private readonly logger = new Logger(ProductService.name);

  constructor(
    private readonly productRepository: ProductRepository,
    private readonly classificationRepository: ClassificationRepository,
    @Inject(STORAGE_SERVICE)
    private readonly storageService: StorageService,
    private readonly productDetailCache: ProductDetailCacheService,
  ) {}

  async findPage(
    query: QueryProductDto,
  ): Promise<PaginatedResult<ProductItemDto>> {
    if (
      query.min_price !== undefined &&
      query.max_price !== undefined &&
      query.min_price > query.max_price
    ) {
      throw new BadRequestException('min_price 不能大于 max_price');
    }

    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;

    let classificationIds: number[] | undefined;
    if (query.classification_id !== undefined) {
      const activeClassifications =
        await this.classificationRepository.findAllActive();
      const targetExists = activeClassifications.some(
        (item) => item.id === query.classification_id,
      );
      if (!targetExists) {
        return buildPaginatedResult([], 0, page, pageSize);
      }

      classificationIds =
        query.include_children === false
          ? [query.classification_id]
          : collectDescendantClassificationIds(
              activeClassifications,
              query.classification_id,
            );
    }

    const { items, total } = await this.productRepository.findPage({
      keyword: query.keyword,
      product_name: query.product_name,
      product_type: query.product_type,
      classificationIds,
      min_price: query.min_price,
      max_price: query.max_price,
      sortBy: query.sort_by ?? 'id',
      sortOrder: query.sort_order ?? 'desc',
      page,
      pageSize,
    });

    return buildPaginatedResult(items.map(toProductDto), total, page, pageSize);
  }

  async findById(id: number): Promise<ProductItemDto> {
    const detail = await this.productDetailCache.getOrLoad(id, async () => {
      const record = await this.productRepository.findActiveById(id);
      return record ? toProductDto(record) : null;
    });
    if (!detail) {
      throw new NotFoundException('商品不存在');
    }
    return detail;
  }

  async create(dto: CreateProductDto, userId: number): Promise<ProductItemDto> {
    const created = await this.productRepository.createWithPhotos({
      product_name: dto.product_name,
      product_size: dto.product_size,
      product_price: dto.product_price,
      stock: dto.stock ?? 0,
      product_detail: dto.product_detail,
      classfication_id: dto.classification_id,
      created_by: userId,
      photo_urls: dto.photo_urls,
    });

    await this.productDetailCache.invalidate(created.id);
    return toProductDto(created);
  }

  async update(
    id: number,
    dto: UpdateProductDto,
    userId: number,
  ): Promise<ProductItemDto> {
    const hasField =
      dto.product_name !== undefined ||
      dto.product_size !== undefined ||
      dto.product_price !== undefined ||
      dto.stock !== undefined ||
      dto.product_detail !== undefined ||
      dto.classification_id !== undefined;
    if (!hasField) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }

    const updated = await this.productRepository.updateActive(id, {
      ...(dto.product_name !== undefined
        ? { product_name: dto.product_name }
        : {}),
      ...(dto.product_size !== undefined
        ? { product_size: dto.product_size }
        : {}),
      ...(dto.product_price !== undefined
        ? { product_price: dto.product_price }
        : {}),
      ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
      ...(dto.product_detail !== undefined
        ? { product_detail: dto.product_detail }
        : {}),
      ...(dto.classification_id !== undefined
        ? { classfication_id: dto.classification_id }
        : {}),
      updated_by: userId,
    });

    if (!updated) {
      throw new NotFoundException('商品不存在');
    }

    await this.productDetailCache.invalidate(id);
    return toProductDto(updated);
  }

  async remove(id: number, userId: number): Promise<DeleteProductResponseDto> {
    const deleted = await this.productRepository.softDeleteWithPhotos(
      id,
      userId,
    );
    if (!deleted) {
      throw new NotFoundException('商品不存在');
    }
    await this.productDetailCache.invalidate(id);
    return { id, deleted: true };
  }

  async uploadPhotos(
    productId: number,
    files: Express.Multer.File[] | undefined,
    userId: number,
  ): Promise<ProductPhotoDto[]> {
    const product = await this.productRepository.findActiveById(productId);
    if (!product) {
      throw new NotFoundException('商品不存在');
    }

    if (!files || files.length === 0) {
      throw new BadRequestException('请至少上传一张图片');
    }

    const validatedFiles = files.map((file) => ({
      buffer: file.buffer,
      meta: validateImageFile(file),
    }));

    const storedFiles: StoredFile[] = [];
    let photos: ProductPhotoDto[];
    try {
      for (const item of validatedFiles) {
        const stored = await this.storageService.save({
          buffer: item.buffer,
          extension: item.meta.extension,
          mimeType: item.meta.mimeType,
          folder: 'products',
        });
        storedFiles.push(stored);
      }

      photos = await this.productRepository.addPhotos(
        productId,
        storedFiles.map((file) => file.url),
        userId,
      );
    } catch (error) {
      for (const stored of storedFiles) {
        try {
          await this.storageService.delete(stored.key);
        } catch (cleanupError) {
          this.logger.warn(
            `上传失败后清理文件失败 (${stored.key}): ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
          );
        }
      }
      throw error;
    }

    // 缓存失效放在存储与入库 try/catch 之外，避免缓存异常误删已提交入库的物理图片
    await this.productDetailCache.invalidate(productId);
    return photos;
  }

  async removePhoto(
    productId: number,
    photoId: number,
    userId: number,
  ): Promise<DeleteProductPhotoResponseDto> {
    const product = await this.productRepository.findActiveById(productId);
    if (!product) {
      throw new NotFoundException('商品不存在');
    }

    const deleted = await this.productRepository.softDeletePhoto(
      productId,
      photoId,
      userId,
    );
    if (!deleted) {
      throw new NotFoundException('商品图片不存在');
    }

    await this.productDetailCache.invalidate(productId);
    return {
      id: photoId,
      product_id: productId,
      deleted: true,
    };
  }
}
