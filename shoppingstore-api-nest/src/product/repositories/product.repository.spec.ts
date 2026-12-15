import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { ProductRepository } from './product.repository.js';

describe('ProductRepository transactional photo locking', () => {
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
});
