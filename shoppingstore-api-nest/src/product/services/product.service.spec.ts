import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { StorageService } from '../../storage/storage.interface.js';
import type { ClassificationRepository } from '../repositories/classification.repository.js';
import type {
  ProductRecord,
  ProductRepository,
} from '../repositories/product.repository.js';
import { ProductService } from './product.service.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

function makeProduct(overrides?: Partial<ProductRecord>): ProductRecord {
  return {
    id: 1,
    product_name: '三只松鼠大礼包',
    product_size: '1斤',
    product_price: 178,
    stock: 100,
    product_detail: '坚果礼盒',
    classfication_id: 7,
    create_at: new Date('2024-01-01T00:00:00Z'),
    update_at: null,
    product_classfication: {
      id: 7,
      product_type: '零食',
      is_del: false,
    },
    photo_info: [{ id: 10, img_url: '/uploads/products/2026-12/a.png' }],
    ...overrides,
  };
}

describe('ProductService', () => {
  let productRepo: {
    findPage: ReturnType<typeof vi.fn>;
    findActiveById: ReturnType<typeof vi.fn>;
    createWithPhotos: ReturnType<typeof vi.fn>;
    updateActive: ReturnType<typeof vi.fn>;
    softDeleteWithPhotos: ReturnType<typeof vi.fn>;
    addPhotos: ReturnType<typeof vi.fn>;
    softDeletePhoto: ReturnType<typeof vi.fn>;
  };
  let classificationRepo: {
    findAllActive: ReturnType<typeof vi.fn>;
    findActiveById: ReturnType<typeof vi.fn>;
  };
  let storage: {
    save: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let service: ProductService;

  beforeEach(() => {
    productRepo = {
      findPage: vi.fn(),
      findActiveById: vi.fn(),
      createWithPhotos: vi.fn(),
      updateActive: vi.fn(),
      softDeleteWithPhotos: vi.fn(),
      addPhotos: vi.fn(),
      softDeletePhoto: vi.fn(),
    };
    classificationRepo = {
      findAllActive: vi.fn(),
      findActiveById: vi.fn(),
    };
    storage = {
      save: vi.fn(),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    service = new ProductService(
      productRepo as unknown as ProductRepository,
      classificationRepo as unknown as ClassificationRepository,
      storage as unknown as StorageService,
    );
  });

  it('maps legacy soft-deleted classification to null without hiding active product', async () => {
    productRepo.findActiveById.mockResolvedValueOnce(
      makeProduct({
        id: 15,
        classfication_id: 9,
        product_classfication: {
          id: 9,
          product_type: '文具用品',
          is_del: true,
        },
      }),
    );

    const detail = await service.findById(15);

    expect(detail.id).toBe(15);
    expect(detail.stock).toBe(100);
    expect(detail.classification_id).toBe(9);
    expect(detail.classification).toBeNull();
  });

  it('defaults stock to 0 on create and allows stock-only PATCH update', async () => {
    productRepo.createWithPhotos.mockResolvedValueOnce(
      makeProduct({ id: 30, stock: 0 }),
    );
    const created = await service.create(
      {
        product_name: '默认库存商品',
        product_size: '1件',
        product_price: 50,
        product_detail: '详情',
        classification_id: 7,
      },
      1,
    );
    expect(productRepo.createWithPhotos).toHaveBeenCalledWith(
      expect.objectContaining({ stock: 0 }),
    );
    expect(created.stock).toBe(0);

    productRepo.updateActive.mockResolvedValueOnce(
      makeProduct({ id: 30, stock: 25 }),
    );
    const updated = await service.update(30, { stock: 25 }, 1);
    expect(productRepo.updateActive).toHaveBeenCalledWith(30, {
      stock: 25,
      updated_by: 1,
    });
    expect(updated.stock).toBe(25);
  });

  it('returns empty 200 page when filtering by a missing or soft-deleted classification_id', async () => {
    classificationRepo.findAllActive.mockResolvedValueOnce([
      {
        id: 1,
        product_type: '数码',
        parent_id: null,
        sort: 0,
        create_at: new Date(),
        update_at: null,
      },
    ]);

    const result = await service.findPage({ classification_id: 9 });

    expect(result).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
      totalPages: 0,
    });
    expect(productRepo.findPage).not.toHaveBeenCalled();
  });

  it('expands active child classification IDs when include_children is enabled', async () => {
    classificationRepo.findAllActive.mockResolvedValueOnce([
      {
        id: 1,
        product_type: '数码',
        parent_id: null,
        sort: 0,
        create_at: new Date(),
        update_at: null,
      },
      {
        id: 2,
        product_type: '手机',
        parent_id: 1,
        sort: 0,
        create_at: new Date(),
        update_at: null,
      },
    ]);
    productRepo.findPage.mockResolvedValueOnce({ items: [], total: 0 });

    await service.findPage({ classification_id: 1 });

    expect(productRepo.findPage).toHaveBeenCalledWith(
      expect.objectContaining({ classificationIds: [1, 2] }),
    );
  });

  it('rejects min_price > max_price, propagates transactional classification 400, and rejects empty PATCH', async () => {
    await expect(
      service.findPage({ min_price: 200, max_price: 100 }),
    ).rejects.toThrow(BadRequestException);

    productRepo.createWithPhotos.mockRejectedValueOnce(
      new BadRequestException('商品分类不存在'),
    );
    await expect(
      service.create(
        {
          product_name: '测试商品',
          product_size: 'L',
          product_price: 99.9,
          product_detail: '详情',
          classification_id: 999,
        },
        1,
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(service.update(1, {}, 1)).rejects.toThrow(BadRequestException);
  });

  it('cascades soft-delete via repository and returns 404 when product is missing or concurrently deleted', async () => {
    productRepo.softDeleteWithPhotos.mockResolvedValueOnce(true);
    await expect(service.remove(1, 99)).resolves.toEqual({
      id: 1,
      deleted: true,
    });
    expect(productRepo.softDeleteWithPhotos).toHaveBeenCalledWith(1, 99);

    productRepo.softDeleteWithPhotos.mockResolvedValueOnce(false);
    await expect(service.remove(1, 99)).rejects.toThrow(NotFoundException);
  });

  it('cleans up already-stored files when DB persistence fails or product disappears concurrently during uploadPhotos', async () => {
    productRepo.findActiveById.mockResolvedValueOnce(makeProduct({ id: 5 }));
    storage.save
      .mockResolvedValueOnce({
        key: 'products/2026-12/a.png',
        url: '/uploads/products/2026-12/a.png',
      })
      .mockResolvedValueOnce({
        key: 'products/2026-12/b.png',
        url: '/uploads/products/2026-12/b.png',
      });
    productRepo.addPhotos.mockRejectedValueOnce(new Error('db write failed'));

    const files = [
      { buffer: PNG_BYTES, mimetype: 'image/png' },
      { buffer: PNG_BYTES, mimetype: 'image/png' },
    ] as Express.Multer.File[];

    await expect(service.uploadPhotos(5, files, 1)).rejects.toThrow(
      'db write failed',
    );

    expect(storage.delete).toHaveBeenCalledTimes(2);
    expect(storage.delete).toHaveBeenCalledWith('products/2026-12/a.png');
    expect(storage.delete).toHaveBeenCalledWith('products/2026-12/b.png');
  });

  it('throws 404 when uploading photos to a non-existent product before touching storage', async () => {
    productRepo.findActiveById.mockResolvedValueOnce(null);

    await expect(
      service.uploadPhotos(
        404,
        [{ buffer: PNG_BYTES, mimetype: 'image/png' }] as Express.Multer.File[],
        1,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(storage.save).not.toHaveBeenCalled();
  });
});
