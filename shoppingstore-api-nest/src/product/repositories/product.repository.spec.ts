import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { ProductRepository, type ProductRecord } from './product.repository.js';

function makeProductRecord(id: number, name: string): ProductRecord {
  return {
    id,
    product_name: name,
    product_size: '默认',
    product_price: 99,
    stock: 100,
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
        stock: 10,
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

describe('ProductRepository.findPage FULLTEXT ngram, literal LIKE & snapshot consistency', () => {
  it('fetches page IDs and total in one window-function query inside RepeatableRead tx and preserves SQL order', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([
      { id: 20, total: 12n },
      { id: 10, total: 12n },
    ]);
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        makeProductRecord(10, '坚果礼盒'),
        makeProductRecord(20, '混合坚果'),
      ]);
    const count = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_info: { count, findMany },
    };
    const transaction = vi.fn(
      async (cb: (client: typeof tx) => unknown, _options?: unknown) => cb(tx),
    );
    const prisma = {
      $transaction: transaction,
      $queryRaw: vi.fn(),
      product_info: { count: vi.fn(), findMany: vi.fn() },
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

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
    expect(count).not.toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalledTimes(1);

    const pageQuery = queryRaw.mock.calls[0][0] as Prisma.Sql;
    expect(pageQuery.sql).toContain('SELECT p.id, COUNT(*) OVER() AS total');
    expect(pageQuery.sql).toContain(
      'MATCH(p.product_name, p.product_detail, p.product_size) AGAINST(? IN BOOLEAN MODE)',
    );
    expect(pageQuery.sql).toContain("ESCAPE '\\\\'");
    expect(pageQuery.sql).toContain('ORDER BY p.product_price ASC, p.id DESC');
    expect(pageQuery.values).toEqual([
      '+"坚果"',
      '%坚果%',
      '%坚果%',
      '%坚果%',
      '%零食%',
      7,
      8,
      10,
      100,
      5,
      5,
    ]);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [20, 10] }, is_del: false },
      }),
    );
    expect(result.total).toBe(12);
    expect(result.items.map((item) => item.id)).toEqual([20, 10]);
  });

  it('returns empty page in one query when first page has no matches, and falls back to COUNT(*) for out-of-range page', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 3n }]);
    const findMany = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_info: { count: vi.fn(), findMany },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    const firstPageEmpty = await repo.findPage({
      product_name: '旗舰手机',
      sortBy: 'create_at',
      sortOrder: 'desc',
      page: 1,
      pageSize: 10,
    });
    expect(firstPageEmpty).toEqual({ items: [], total: 0 });
    expect(queryRaw).toHaveBeenCalledTimes(1);

    const outOfRangePage = await repo.findPage({
      product_name: '旗舰手机',
      sortBy: 'create_at',
      sortOrder: 'desc',
      page: 2,
      pageSize: 10,
    });
    expect(outOfRangePage).toEqual({ items: [], total: 3 });
    expect(queryRaw).toHaveBeenCalledTimes(3);
    const fallbackCountSql = queryRaw.mock.calls[2][0] as Prisma.Sql;
    expect(fallbackCountSql.sql).toContain('SELECT COUNT(*) AS total');
    expect(findMany).not.toHaveBeenCalled();
  });

  it('uses unified literal LIKE (ESCAPE \\) without MATCH for 1-char, stopword, wildcard, and non-ASCII Latin keywords', async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const findMany = vi.fn();

    const tx = {
      $queryRaw: queryRaw,
      product_info: { count: vi.fn(), findMany },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);

    const cases: Array<[string, string]> = [
      ['果', '%果%'],
      ['mac', '%mac%'],
      ['xı', '%xı%'],
      ['_', '%\\_%'],
      ['a%', '%a\\%%'],
    ];

    for (const [keyword, expectedPattern] of cases) {
      queryRaw.mockClear();
      await repo.findPage({
        keyword,
        sortBy: 'id',
        sortOrder: 'desc',
        page: 1,
        pageSize: 10,
      });

      expect(queryRaw).toHaveBeenCalledTimes(1);
      const pageQuery = queryRaw.mock.calls[0][0] as Prisma.Sql;
      expect(pageQuery.sql).toContain('SELECT p.id, COUNT(*) OVER() AS total');
      expect(pageQuery.sql).not.toContain('MATCH(');
      expect(pageQuery.sql).toContain("ESCAPE '\\\\'");
      expect(pageQuery.values).toEqual([
        expectedPattern,
        expectedPattern,
        expectedPattern,
        10,
        0,
      ]);
    }
  });

  it('falls back gracefully to literal LIKE when Prisma 7 driver adapter reports MySQL 1191 (even with non-English sqlMessage)', async () => {
    const missingIndexError = Object.assign(new Error('Raw query failed'), {
      code: 'P2010',
      meta: {
        driverAdapterError: {
          cause: {
            kind: 'MissingFullTextSearchIndex',
            originalCode: '1191',
            originalMessage: '找不到匹配列列表的 FULLTEXT 索引',
          },
        },
      },
    });
    const queryRaw = vi
      .fn()
      .mockRejectedValueOnce(missingIndexError)
      .mockResolvedValueOnce([{ id: 5, total: 1n }]);
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([makeProductRecord(5, '苹果充电器')]);

    const tx = {
      $queryRaw: queryRaw,
      product_info: { count: vi.fn(), findMany },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    const result = await repo.findPage({
      keyword: '充电器',
      sortBy: 'id',
      sortOrder: 'desc',
      page: 1,
      pageSize: 10,
    });

    expect(result.total).toBe(1);
    expect(result.items.map((item) => item.id)).toEqual([5]);
    const firstQuery = queryRaw.mock.calls[0][0] as Prisma.Sql;
    const fallbackPageQuery = queryRaw.mock.calls[1][0] as Prisma.Sql;
    expect(firstQuery.sql).toContain('MATCH(');
    expect(fallbackPageQuery.sql).not.toContain('MATCH(');
    expect(fallbackPageQuery.sql).toContain("ESCAPE '\\\\'");
  });

  it('rethrows non-1191 database errors instead of silently falling back', async () => {
    const queryRaw = vi
      .fn()
      .mockRejectedValueOnce(new Error('connection lost'));
    const tx = {
      $queryRaw: queryRaw,
      product_info: { count: vi.fn(), findMany: vi.fn() },
    };
    const prisma = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    await expect(
      repo.findPage({
        keyword: '充电器',
        sortBy: 'id',
        sortOrder: 'desc',
        page: 1,
        pageSize: 10,
      }),
    ).rejects.toThrow('connection lost');
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('uses RepeatableRead Prisma query when no text search filter is provided', async () => {
    const count = vi.fn().mockResolvedValueOnce(1);
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([makeProductRecord(1, '三只松鼠大礼包')]);
    const tx = {
      $queryRaw: vi.fn(),
      product_info: { count, findMany },
    };
    const transaction = vi.fn(
      async (cb: (client: typeof tx) => unknown, _options?: unknown) => cb(tx),
    );
    const prisma = {
      $transaction: transaction,
    } as unknown as PrismaService;

    const repo = new ProductRepository(prisma);
    const result = await repo.findPage({
      min_price: 10,
      max_price: 200,
      sortBy: 'id',
      sortOrder: 'desc',
      page: 1,
      pageSize: 10,
    });

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
    expect(result.total).toBe(1);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('short-circuits empty classificationIds without querying the database', async () => {
    const transaction = vi.fn();
    const prisma = {
      $transaction: transaction,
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
    expect(transaction).not.toHaveBeenCalled();
  });
});
