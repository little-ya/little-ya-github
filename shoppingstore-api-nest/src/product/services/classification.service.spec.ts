import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { ProductDetailCacheService } from '../../cache/product-detail-cache.service.js';
import type {
  ClassificationRecord,
  ClassificationRepository,
} from '../repositories/classification.repository.js';
import type { ProductRepository } from '../repositories/product.repository.js';
import { ClassificationService } from './classification.service.js';

function makeRecord(
  id: number,
  product_type: string,
  parent_id: number | null = null,
  sort = 0,
): ClassificationRecord {
  return {
    id,
    product_type,
    parent_id,
    sort,
    create_at: new Date('2024-01-01T00:00:00Z'),
    update_at: null,
  };
}

describe('ClassificationService', () => {
  let repo: {
    findAllActive: ReturnType<typeof vi.fn>;
    findPage: ReturnType<typeof vi.fn>;
    findActiveById: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateActive: ReturnType<typeof vi.fn>;
    softDeleteIfUnused: ReturnType<typeof vi.fn>;
  };
  let productRepo: {
    findActiveIdsByClassificationId: ReturnType<typeof vi.fn>;
  };
  let productDetailCache: {
    invalidateMany: ReturnType<typeof vi.fn>;
  };
  let service: ClassificationService;

  beforeEach(() => {
    repo = {
      findAllActive: vi.fn(),
      findPage: vi.fn(),
      findActiveById: vi.fn(),
      create: vi.fn(),
      updateActive: vi.fn(),
      softDeleteIfUnused: vi.fn(),
    };
    productRepo = {
      findActiveIdsByClassificationId: vi.fn().mockResolvedValue([]),
    };
    productDetailCache = {
      invalidateMany: vi.fn().mockResolvedValue(undefined),
    };
    service = new ClassificationService(
      repo as unknown as ClassificationRepository,
      productRepo as unknown as ProductRepository,
      productDetailCache as unknown as ProductDetailCacheService,
    );
  });

  it('rejects conflicting root_only=true and non-zero parent_id query', async () => {
    await expect(
      service.findPage({ root_only: true, parent_id: 2 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('delegates parent_id validation to transactional repository.create', async () => {
    repo.create.mockRejectedValueOnce(new BadRequestException('父分类不存在'));

    await expect(
      service.create({ product_type: '手机', parent_id: 999 }, 1),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects empty PATCH payload before touching repository and preserves 404 when parent_id === id on missing target', async () => {
    await expect(service.update(1, {}, 1)).rejects.toThrow(BadRequestException);
    expect(repo.updateActive).not.toHaveBeenCalled();

    repo.updateActive.mockResolvedValueOnce(null);
    await expect(service.update(999, { parent_id: 999 }, 1)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('propagates transactional hierarchy validation errors and 409 Conflict from repository', async () => {
    repo.updateActive.mockRejectedValueOnce(
      new BadRequestException('不能将分类设置为自身或子分类的下级'),
    );
    await expect(service.update(1, { parent_id: 3 }, 1)).rejects.toThrow(
      BadRequestException,
    );

    repo.softDeleteIfUnused.mockRejectedValueOnce(
      new ConflictException('该分类下存在未删除的子分类，无法删除'),
    );
    await expect(service.remove(1, 10)).rejects.toThrow(ConflictException);
  });

  it('throws 404 when target classification does not exist on findById/update/remove', async () => {
    repo.findActiveById.mockResolvedValue(null);
    repo.updateActive.mockResolvedValueOnce(null);
    repo.softDeleteIfUnused.mockRejectedValueOnce(
      new NotFoundException('商品分类不存在'),
    );

    await expect(service.findById(404)).rejects.toThrow(NotFoundException);
    await expect(
      service.update(404, { product_type: '新名称' }, 1),
    ).rejects.toThrow(NotFoundException);
    await expect(service.remove(404, 1)).rejects.toThrow(NotFoundException);
  });

  it('returns mapped DTO on valid update and invalidates affected product caches when product_type changes', async () => {
    repo.updateActive.mockResolvedValueOnce(makeRecord(2, '智能手机', 1, 5));
    productRepo.findActiveIdsByClassificationId.mockResolvedValueOnce([11, 12]);

    const updated = await service.update(
      2,
      { product_type: '智能手机', parent_id: 1, sort: 5 },
      10,
    );

    expect(updated).toMatchObject({
      id: 2,
      product_type: '智能手机',
      parent_id: 1,
      sort: 5,
    });
    expect(productRepo.findActiveIdsByClassificationId).toHaveBeenCalledWith(2);
    expect(productDetailCache.invalidateMany).toHaveBeenCalledWith([11, 12]);
  });
});
