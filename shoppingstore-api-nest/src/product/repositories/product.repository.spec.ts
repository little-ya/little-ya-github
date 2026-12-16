import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import {
  ProductRepository,
  type ProductRecord,
} from './product.repository.js';

function makeProductRecord(id: number, name: string): ProductRecord {
  return {
    id,
    product_name: name,
    product_size: '默认',
    product_price: 99,
    product_detail: '详情',
    classfication_id: 7,
    create_at: new Date('2026-12-16T00:00:00Z'),
    update_at: null,
    product_classfication: {
      id: 7,
      product_type: '零食',
      is_del: false,
    },
    photo_info: [],
  };
}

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

describe('ProductRepository.findPage FULLTEXT ngram routing', () => {
  it('uses FULLTEXT ngram pre-filter + exact LIKE verification for >= 2-char keyword and preserves SQL order', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ total: 2n }])
      .mockResolvedValueOnce([{ id: 20 }, { id: 10 }]);
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        makeProductRecord(10, '坚果礼盒'),
        makeProductRecord(20, '混合坚果'),
      ]);
    const count = vi.fn();

    const prisma = {
      $queryRaw: queryRaw,
      product_info: { count, findMany },
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    const result = await repo.findPage({
      keyword: '坚果',
      product_type: '零食',
      classificationIds: [7, 8],
      min_price: 10,
      max_price: 100,
      sortBy: 'product_price',
      sortOrder: 'asc',
      page: 2,
      pageSize: 5,
    });

    expect(count).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(2);

    const countQuery = queryRaw.mock.calls[0][0] as Prisma.Sql;
    const idQuery = queryRaw.mock.calls[1][0] as Prisma.Sql;
    expect(countQuery.sql).toContain(
      'MATCH(p.product_name, p.product_detail, p.product_size) AGAINST(? IN BOOLEAN MODE)',
    );
    expect(countQuery.sql).toContain("ESCAPE '\\\\'");
    expect(countQuery.values).toEqual([
      '+"坚果"',
      '%坚果%',
      '%坚果%',
      '%坚果%',
      '%零食%',
      7,
      8,
      10,
      100,
    ]);
    expect(idQuery.sql).toContain('ORDER BY p.product_price ASC, p.id DESC');
    expect(idQuery.values.slice(-2)).toEqual([5, 5]);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [20, 10] }, is_del: false },
      }),
    );
    expect(result.total).toBe(2);
    expect(result.items.map((item) => item.id)).toEqual([20, 10]);
  });

  it('routes >= 2-char product_name searches through FULLTEXT ngram and skips hydration when page is empty', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ total: 0n }])
      .mockResolvedValueOnce([]);
    const findMany = vi.fn();

    const prisma = {
      $queryRaw: queryRaw,
      product_info: { count: vi.fn(), findMany },
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    const result = await repo.findPage({
      product_name: '旗舰手机',
      sortBy: 'create_at',
      sortOrder: 'desc',
      page: 1,
      pageSize: 10,
    });

    expect(result).toEqual({ items: [], total: 0 });
    expect(findMany).not.toHaveBeenCalled();
    const countQuery = queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(countQuery.values).toEqual(['+"旗舰手机"', '%旗舰手机%']);
  });

  it('falls back to Prisma LIKE path for 1-char or stopword-only keywords', async () => {
    const queryRaw = vi.fn();
    const count = vi.fn().mockResolvedValue(1);
    const findMany = vi
      .fn()
      .mockResolvedValue([makeProductRecord(54, '机械键盘 K8 Pro')]);

    const prisma = {
      $queryRaw: queryRaw,
      product_info: { count, findMany },
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    for (const keyword of ['果', 'mac', 'in', '++']) {
      await repo.findPage({
        keyword,
        sortBy: 'id',
        sortOrder: 'desc',
        page: 1,
        pageSize: 10,
      });
    }

    expect(queryRaw).not.toHaveBeenCalled();
    expect(count).toHaveBeenCalledTimes(4);
    expect(findMany).toHaveBeenCalledTimes(4);
  });

  it('short-circuits empty classificationIds without querying the database', async () => {
    const queryRaw = vi.fn();
    const count = vi.fn();
    const findMany = vi.fn();
    const prisma = {
      $queryRaw: queryRaw,
      product_info: { count, findMany },
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    const result = await repo.findPage({
      keyword: '坚果',
      classificationIds: [],
      sortBy: 'id',
      sortOrder: 'desc',
      page: 1,
      pageSize: 10,
    });

    expect(result).toEqual({ items: [], total: 0 });
    expect(queryRaw).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
});
