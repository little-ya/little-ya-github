import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { ClassificationRepository } from './classification.repository.js';

describe('ClassificationRepository transactional hierarchy locking', () => {
  it('acquires FOR UPDATE row locks and rejects cycles and missing parents inside a single transaction', async () => {
    const queryRaw = vi.fn();
    const updateMany = vi.fn();
    const findFirst = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_classfication: {
        updateMany,
        findFirst,
      },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ClassificationRepository(prisma);

    // 1 -> 2 -> 3, moving 1 under 3 must fail inside transaction after FOR UPDATE lock
    queryRaw.mockResolvedValueOnce([
      { id: 1, parent_id: null },
      { id: 2, parent_id: 1 },
      { id: 3, parent_id: 2 },
    ]);
    await expect(
      repo.updateActive(1, { parent_id: 3, updated_by: 1 }),
    ).rejects.toThrow(BadRequestException);
    expect(updateMany).not.toHaveBeenCalled();
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR UPDATE');

    // Missing parent_id rejected with 400
    queryRaw.mockResolvedValueOnce([{ id: 1, parent_id: null }]);
    await expect(
      repo.updateActive(1, { parent_id: 999, updated_by: 1 }),
    ).rejects.toThrow(BadRequestException);
    expect(updateMany).not.toHaveBeenCalled();

    // Missing target returns null (404 at service) even when parent_id === id
    queryRaw.mockResolvedValueOnce([{ id: 2, parent_id: null }]);
    await expect(
      repo.updateActive(999, { parent_id: 999, updated_by: 1 }),
    ).resolves.toBeNull();
    expect(updateMany).not.toHaveBeenCalled();

    // Missing target returns null (404 at service)
    queryRaw.mockResolvedValueOnce([{ id: 2, parent_id: null }]);
    await expect(
      repo.updateActive(1, { parent_id: 2, updated_by: 1 }),
    ).resolves.toBeNull();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('locks active parent classification with FOR SHARE inside create transaction', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([]);
    const create = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_classfication: { create },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ClassificationRepository(prisma);

    await expect(
      repo.create({
        product_type: '子分类',
        parent_id: 8,
        sort: 0,
        created_by: 1,
      }),
    ).rejects.toThrow(BadRequestException);

    expect(create).not.toHaveBeenCalled();
    expect(String(queryRaw.mock.calls[0][0].join(''))).toContain('FOR SHARE');
  });
});
