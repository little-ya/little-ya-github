import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { ProductRepository } from './product.repository.js';

describe('ProductRepository transactional locking', () => {
  it('locks active product with FOR SHARE inside addPhotos and aborts with 404 when deleted concurrently', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([]);
    const createPhoto = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      photo_info: {
        create: createPhoto,
      },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    await expect(
      repo.addPhotos(1, ['/uploads/products/2026-12/a.png'], 1),
    ).rejects.toThrow(NotFoundException);

    expect(createPhoto).not.toHaveBeenCalled();
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR SHARE');
  });

  it('locks active classification with FOR SHARE inside createWithPhotos and rejects deleted classification with 400', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([]);
    const create = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_info: { create },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    await expect(
      repo.createWithPhotos({
        product_name: '测试商品',
        product_size: 'M',
        product_price: 99,
        product_detail: '详情',
        classfication_id: 7,
        created_by: 1,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(create).not.toHaveBeenCalled();
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR SHARE');
  });

  it('locks target product FOR UPDATE and new classification FOR SHARE inside updateActive', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: 1 }])
      .mockResolvedValueOnce([]);
    const updateMany = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_info: { updateMany, findFirst: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    await expect(
      repo.updateActive(1, { classfication_id: 9, updated_by: 1 }),
    ).rejects.toThrow(BadRequestException);

    expect(updateMany).not.toHaveBeenCalled();
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR UPDATE');
    expect(String(queryRaw.mock.calls[1][0].join(''))).toContain('FOR SHARE');
  });
});
