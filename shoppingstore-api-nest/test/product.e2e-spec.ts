import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app-setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

interface StoredClassification {
  id: number;
  product_type: string;
  parent_id: number | null;
  sort: number;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface StoredProduct {
  id: number;
  product_name: string;
  product_size: string;
  product_price: number;
  stock: number;
  product_detail: string;
  classfication_id: number;
  create_at: Date;
  update_at: Date | null;
  is_del: boolean;
  created_by: number | null;
  updated_by: number | null;
  deleted_by: number | null;
}

interface StoredPhoto {
  id: number;
  product_id: number;
  img_url: string;
  create_at: Date;
  is_del: boolean;
  created_by: number | null;
  deleted_by: number | null;
}

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);

describe('Product & Classification (e2e)', () => {
  let app: NestExpressApplication;
  let uploadDir: string;
  let adminToken: string;
  let viewerToken: string;
  let classifications: StoredClassification[];
  let products: StoredProduct[];
  let photos: StoredPhoto[];

  function buildMockPrisma() {
    const matchClassification = (
      c: StoredClassification,
      where?: {
        id?: number;
        is_del?: boolean;
        parent_id?: number | null;
        product_type?: { contains: string };
      },
    ): boolean => {
      if (!where) return true;
      if (where.id !== undefined && c.id !== where.id) return false;
      if (where.is_del !== undefined && c.is_del !== where.is_del) return false;
      if ('parent_id' in where && c.parent_id !== where.parent_id) return false;
      if (
        where.product_type?.contains &&
        !c.product_type.includes(where.product_type.contains)
      ) {
        return false;
      }
      return true;
    };

    const hydrateProduct = (p: StoredProduct) => ({
      ...p,
      product_classfication:
        classifications.find((c) => c.id === p.classfication_id) ?? null,
      photo_info: photos
        .filter((ph) => ph.product_id === p.id && !ph.is_del)
        .sort((a, b) => a.id - b.id)
        .map((ph) => ({ id: ph.id, img_url: ph.img_url })),
    });

    const matchProduct = (
      p: StoredProduct,
      where?: {
        id?: number | { in: number[] };
        is_del?: boolean;
        classfication_id?: number | { in: number[] };
        product_name?: { contains: string };
        product_price?: { gte?: number; lte?: number };
        OR?: Array<{
          product_name?: { contains: string };
          product_detail?: { contains: string };
          product_size?: { contains: string };
        }>;
        product_classfication?: {
          is: { is_del: boolean; product_type: { contains: string } };
        };
      },
    ): boolean => {
      if (!where) return true;
      if (typeof where.id === 'number') {
        if (p.id !== where.id) return false;
      } else if (where.id?.in) {
        if (!where.id.in.includes(p.id)) return false;
      }
      if (where.is_del !== undefined && p.is_del !== where.is_del) return false;
      if (typeof where.classfication_id === 'number') {
        if (p.classfication_id !== where.classfication_id) return false;
      } else if (where.classfication_id?.in) {
        if (!where.classfication_id.in.includes(p.classfication_id)) {
          return false;
        }
      }
      if (
        where.product_name?.contains &&
        !p.product_name.includes(where.product_name.contains)
      ) {
        return false;
      }
      if (where.product_price?.gte !== undefined) {
        if (p.product_price < where.product_price.gte) return false;
      }
      if (where.product_price?.lte !== undefined) {
        if (p.product_price > where.product_price.lte) return false;
      }
      if (where.OR) {
        const matched = where.OR.some((clause) => {
          if (clause.product_name?.contains) {
            return p.product_name.includes(clause.product_name.contains);
          }
          if (clause.product_detail?.contains) {
            return p.product_detail.includes(clause.product_detail.contains);
          }
          if (clause.product_size?.contains) {
            return p.product_size.includes(clause.product_size.contains);
          }
          return false;
        });
        if (!matched) return false;
      }
      if (where.product_classfication?.is) {
        const cls = classifications.find((c) => c.id === p.classfication_id);
        if (
          !cls ||
          cls.is_del !== where.product_classfication.is.is_del ||
          !cls.product_type.includes(
            where.product_classfication.is.product_type.contains,
          )
        ) {
          return false;
        }
      }
      return true;
    };

    const adminPermissionKeys = [
      'productClassfication:add',
      'productClassfication:update',
      'productClassfication:deleteById',
      'productInfo:add',
      'productInfo:update',
      'productInfo:deleteById',
    ];

    const unescapeLikeContains = (pattern: string): string => {
      const inner = pattern.slice(1, -1);
      return inner.replaceAll(/\\([%_\\])/g, '$1').toLowerCase();
    };

    const runProductSearchSqlMock = (sql: string, values: unknown[]) => {
      let idx = 0;
      let requiredTerms: string[] = [];
      if (
        sql.includes('MATCH(p.product_name, p.product_detail, p.product_size)')
      ) {
        const booleanQuery = String(values[idx++]);
        requiredTerms = Array.from(
          booleanQuery.matchAll(/\+"([^"]+)"/g),
          (match) => match[1].toLowerCase(),
        );
      }

      let keywordTerm: string | undefined;
      if (sql.includes('p.product_detail LIKE ?')) {
        keywordTerm = unescapeLikeContains(String(values[idx]));
        idx += 3;
      }

      let productNameTerm: string | undefined;
      if (sql.includes('AND p.product_name LIKE ?')) {
        productNameTerm = unescapeLikeContains(String(values[idx++]));
      }

      let productTypeTerm: string | undefined;
      if (sql.includes('AND c.product_type LIKE ?')) {
        productTypeTerm = unescapeLikeContains(String(values[idx++]));
      }

      let classificationIds: number[] | undefined;
      const inMatch = sql.match(/p\.classfication_id IN \(([^)]+)\)/);
      if (inMatch) {
        const count = inMatch[1].split(',').length;
        classificationIds = values
          .slice(idx, idx + count)
          .map((value) => Number(value));
        idx += count;
      }

      let minPrice: number | undefined;
      if (sql.includes('p.product_price >= ?')) {
        minPrice = Number(values[idx++]);
      }

      let maxPrice: number | undefined;
      if (sql.includes('p.product_price <= ?')) {
        maxPrice = Number(values[idx++]);
      }

      const matched = products.filter((p) => {
        if (p.is_del) return false;
        const haystack =
          `${p.product_name} ${p.product_detail} ${p.product_size}`.toLowerCase();
        if (!requiredTerms.every((term) => haystack.includes(term))) {
          return false;
        }
        if (
          keywordTerm !== undefined &&
          !p.product_name.toLowerCase().includes(keywordTerm) &&
          !p.product_detail.toLowerCase().includes(keywordTerm) &&
          !p.product_size.toLowerCase().includes(keywordTerm)
        ) {
          return false;
        }
        if (
          productNameTerm !== undefined &&
          !p.product_name.toLowerCase().includes(productNameTerm)
        ) {
          return false;
        }
        if (productTypeTerm !== undefined) {
          const cls = classifications.find((c) => c.id === p.classfication_id);
          if (
            !cls ||
            cls.is_del ||
            !cls.product_type.toLowerCase().includes(productTypeTerm)
          ) {
            return false;
          }
        }
        if (
          classificationIds !== undefined &&
          !classificationIds.includes(p.classfication_id)
        ) {
          return false;
        }
        if (minPrice !== undefined && p.product_price < minPrice) return false;
        if (maxPrice !== undefined && p.product_price > maxPrice) return false;
        return true;
      });

      if (sql.startsWith('SELECT COUNT(*) AS total')) {
        return [{ total: BigInt(matched.length) }];
      }

      const orderMatch = sql.match(/ORDER BY (.+?) LIMIT/);
      const orderClause = orderMatch ? orderMatch[1].trim() : 'p.id DESC';
      const sorts = orderClause.split(',').map((part) => {
        const [col, dir] = part.trim().split(/\s+/);
        return [
          col.replace(/^p\./, ''),
          dir.toLowerCase() as 'asc' | 'desc',
        ] as const;
      });
      matched.sort((a, b) => {
        for (const [field, direction] of sorts) {
          const diff =
            Number(a[field as 'id' | 'product_price' | 'create_at']) -
            Number(b[field as 'id' | 'product_price' | 'create_at']);
          if (diff !== 0) return direction === 'asc' ? diff : -diff;
        }
        return 0;
      });

      const limit = Number(values[idx++]);
      const offset = Number(values[idx++]);
      const total = BigInt(matched.length);
      return matched
        .slice(offset, offset + limit)
        .map((p) => ({ id: p.id, total }));
    };

    const mockPrisma = {
      $transaction: vi.fn(),
      $queryRaw: vi.fn(
        async (
          stringsOrSql:
            TemplateStringsArray | { sql: string; values: unknown[] },
          ...values: unknown[]
        ) => {
          const isSqlObject =
            !Array.isArray(stringsOrSql) &&
            typeof stringsOrSql === 'object' &&
            stringsOrSql !== null &&
            'sql' in stringsOrSql;
          const sql = isSqlObject ? stringsOrSql.sql : stringsOrSql.join('?');
          const params = isSqlObject ? stringsOrSql.values : values;

          if (
            sql.startsWith(
              'SELECT COUNT(*) AS total FROM product_info p WHERE',
            ) ||
            sql.startsWith(
              'SELECT p.id, COUNT(*) OVER() AS total FROM product_info p WHERE',
            )
          ) {
            return runProductSearchSqlMock(sql, params);
          }
          if (sql.includes('FROM product_classfication WHERE is_del = 0')) {
            return classifications
              .filter((c) => !c.is_del)
              .sort((a, b) => a.id - b.id)
              .map((c) => ({ id: c.id, parent_id: c.parent_id }));
          }
          if (sql.includes('FROM product_classfication WHERE id =')) {
            const targetId = Number(params[0]);
            const found = classifications.find(
              (c) => c.id === targetId && !c.is_del,
            );
            return found ? [{ id: found.id }] : [];
          }
          if (sql.includes('FROM product_info WHERE id =')) {
            const targetId = Number(params[0]);
            const found = products.find((p) => p.id === targetId && !p.is_del);
            return found ? [{ id: found.id }] : [];
          }
          return [];
        },
      ),
      user_info: {
        findFirst: vi.fn(
          async ({ where }: { where: { id?: number; is_del?: boolean } }) => {
            if (where.id === 1 && where.is_del === false) {
              return { id: 1, account: 'admin', is_del: false };
            }
            if (where.id === 2 && where.is_del === false) {
              return { id: 2, account: 'viewer', is_del: false };
            }
            return null;
          },
        ),
      },
      user_role_info: {
        findMany: vi.fn(async ({ where }: { where: { user_id: number } }) => {
          if (where.user_id !== 1) return [];
          return [
            {
              role_info: {
                role_name: '超级管理员',
                role_permission_info: adminPermissionKeys.map((key) => ({
                  permission_info: { permission_key: key },
                })),
              },
            },
          ];
        }),
      },
      product_classfication: {
        findMany: vi.fn(
          async ({
            where,
            skip = 0,
            take,
          }: {
            where?: Parameters<typeof matchClassification>[1];
            skip?: number;
            take?: number;
          }) => {
            const matched = classifications
              .filter((c) => matchClassification(c, where))
              .sort((a, b) => a.sort - b.sort || a.id - b.id);
            return take === undefined
              ? matched.slice(skip)
              : matched.slice(skip, skip + take);
          },
        ),
        count: vi.fn(
          async ({
            where,
          }: {
            where?: Parameters<typeof matchClassification>[1];
          }) =>
            classifications.filter((c) => matchClassification(c, where)).length,
        ),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where?: Parameters<typeof matchClassification>[1];
          }) =>
            classifications.find((c) => matchClassification(c, where)) ?? null,
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: Omit<
              StoredClassification,
              'id' | 'update_at' | 'updated_by' | 'deleted_by'
            >;
          }) => {
            const nextId =
              classifications.reduce((max, c) => Math.max(max, c.id), 0) + 1;
            const created: StoredClassification = {
              id: nextId,
              ...data,
              update_at: null,
              updated_by: null,
              deleted_by: null,
            };
            classifications.push(created);
            return created;
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where?: Parameters<typeof matchClassification>[1];
            data: Partial<StoredClassification>;
          }) => {
            let count = 0;
            for (const c of classifications) {
              if (matchClassification(c, where)) {
                Object.assign(c, data, { update_at: new Date() });
                count += 1;
              }
            }
            return { count };
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<StoredClassification>;
          }) => {
            const target = classifications.find((c) => c.id === where.id);
            if (!target) throw new Error('Classification not found');
            Object.assign(target, data, { update_at: new Date() });
            return target;
          },
        ),
      },
      product_info: {
        count: vi.fn(
          async ({ where }: { where?: Parameters<typeof matchProduct>[1] }) =>
            products.filter((p) => matchProduct(p, where)).length,
        ),
        findMany: vi.fn(
          async ({
            where,
            orderBy,
            skip = 0,
            take,
          }: {
            where?: Parameters<typeof matchProduct>[1];
            orderBy?: Array<Record<string, 'asc' | 'desc'>>;
            skip?: number;
            take?: number;
          }) => {
            const matched = products.filter((p) => matchProduct(p, where));
            const sorts =
              orderBy?.flatMap((order) => Object.entries(order)) ?? [];
            matched.sort((a, b) => {
              for (const [field, direction] of sorts) {
                if (
                  field !== 'id' &&
                  field !== 'product_price' &&
                  field !== 'create_at'
                ) {
                  throw new Error(`Unsupported product sort field: ${field}`);
                }
                const diff = Number(a[field]) - Number(b[field]);
                if (diff !== 0) return direction === 'asc' ? diff : -diff;
              }
              return 0;
            });
            const sliced =
              take === undefined
                ? matched.slice(skip)
                : matched.slice(skip, skip + take);
            return sliced.map(hydrateProduct);
          },
        ),
        findFirst: vi.fn(
          async ({ where }: { where?: Parameters<typeof matchProduct>[1] }) => {
            const found = products.find((p) => matchProduct(p, where));
            return found ? hydrateProduct(found) : null;
          },
        ),
        create: vi.fn(
          async ({
            data,
          }: {
            data: Omit<
              StoredProduct,
              'id' | 'update_at' | 'updated_by' | 'deleted_by'
            > & {
              photo_info?: {
                create: Array<{
                  img_url: string;
                  create_at: Date;
                  is_del: boolean;
                  created_by: number;
                }>;
              };
            };
          }) => {
            const nextId =
              products.reduce((max, p) => Math.max(max, p.id), 0) + 1;
            const created: StoredProduct = {
              id: nextId,
              product_name: data.product_name,
              product_size: data.product_size,
              product_price: data.product_price,
              stock: data.stock ?? 0,
              product_detail: data.product_detail,
              classfication_id: data.classfication_id,
              create_at: data.create_at,
              update_at: null,
              is_del: false,
              created_by: data.created_by,
              updated_by: null,
              deleted_by: null,
            };
            products.push(created);
            if (data.photo_info?.create) {
              for (const ph of data.photo_info.create) {
                const nextPhotoId =
                  photos.reduce((max, item) => Math.max(max, item.id), 0) + 1;
                photos.push({
                  id: nextPhotoId,
                  product_id: created.id,
                  img_url: ph.img_url,
                  create_at: ph.create_at,
                  is_del: false,
                  created_by: ph.created_by,
                  deleted_by: null,
                });
              }
            }
            return hydrateProduct(created);
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where?: Parameters<typeof matchProduct>[1];
            data: Partial<StoredProduct>;
          }) => {
            let count = 0;
            for (const p of products) {
              if (matchProduct(p, where)) {
                Object.assign(p, data, { update_at: new Date() });
                count += 1;
              }
            }
            return { count };
          },
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<StoredProduct>;
          }) => {
            const target = products.find((p) => p.id === where.id);
            if (!target) throw new Error('Product not found');
            Object.assign(target, data, { update_at: new Date() });
            return hydrateProduct(target);
          },
        ),
      },
      photo_info: {
        create: vi.fn(
          async ({
            data,
          }: {
            data: Omit<StoredPhoto, 'id' | 'deleted_by'>;
          }) => {
            const nextPhotoId =
              photos.reduce((max, item) => Math.max(max, item.id), 0) + 1;
            const created: StoredPhoto = {
              id: nextPhotoId,
              ...data,
              deleted_by: null,
            };
            photos.push(created);
            return { id: created.id, img_url: created.img_url };
          },
        ),
        findFirst: vi.fn(
          async ({
            where,
          }: {
            where: { id: number; product_id: number; is_del: boolean };
          }) =>
            photos.find(
              (ph) =>
                ph.id === where.id &&
                ph.product_id === where.product_id &&
                ph.is_del === where.is_del,
            ) ?? null,
        ),
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: Partial<StoredPhoto>;
          }) => {
            const target = photos.find((ph) => ph.id === where.id);
            if (!target) throw new Error('Photo not found');
            Object.assign(target, data);
            return target;
          },
        ),
        updateMany: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id?: number; product_id?: number; is_del?: boolean };
            data: Partial<StoredPhoto>;
          }) => {
            let count = 0;
            for (const ph of photos) {
              if (
                (where.id === undefined || ph.id === where.id) &&
                (where.product_id === undefined ||
                  ph.product_id === where.product_id) &&
                (where.is_del === undefined || ph.is_del === where.is_del)
              ) {
                Object.assign(ph, data);
                count += 1;
              }
            }
            return { count };
          },
        ),
      },
    };

    mockPrisma.$transaction.mockImplementation(
      async <T>(cb: (tx: typeof mockPrisma) => Promise<T>): Promise<T> =>
        cb(mockPrisma),
    );
    return mockPrisma;
  }

  async function bootstrapApp(envOverrides?: Record<string, string>) {
    uploadDir = await mkdtemp(path.join(os.tmpdir(), 'product-e2e-uploads-'));
    vi.stubEnv('JWT_SECRET', 'e2e-product-jwt-secret-at-least-32-chars');
    vi.stubEnv('JWT_EXPIRES_IN', '1h');
    vi.stubEnv('UPLOAD_DIR', uploadDir);
    vi.stubEnv('UPLOAD_PUBLIC_PREFIX', '/uploads');
    if (envOverrides) {
      for (const [k, v] of Object.entries(envOverrides)) {
        vi.stubEnv(k, v);
      }
    }

    classifications = [
      {
        id: 1,
        product_type: '电子产品',
        parent_id: null,
        sort: 1,
        create_at: new Date('2024-01-01T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 2,
        product_type: '智能手机',
        parent_id: 1,
        sort: 1,
        create_at: new Date('2024-01-02T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 7,
        product_type: '零食',
        parent_id: null,
        sort: 2,
        create_at: new Date('2024-01-03T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 9,
        product_type: '文具用品',
        parent_id: null,
        sort: 3,
        create_at: new Date('2024-01-04T00:00:00Z'),
        update_at: null,
        is_del: true,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
    ];

    products = [
      {
        id: 1,
        product_name: 'iPhone 16 Pro',
        product_size: '256G',
        product_price: 7999,
        stock: 100,
        product_detail: '钛金属旗舰手机',
        classfication_id: 2,
        create_at: new Date('2024-02-01T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
      {
        id: 15,
        product_name: '历史遗留商品',
        product_size: '1件',
        product_price: 100,
        stock: 100,
        product_detail: '引用已软删分类的商品',
        classfication_id: 9,
        create_at: new Date('2024-02-02T00:00:00Z'),
        update_at: null,
        is_del: false,
        created_by: null,
        updated_by: null,
        deleted_by: null,
      },
    ];

    photos = [
      {
        id: 10,
        product_id: 1,
        img_url: '/uploads/products/2024-02/existing.png',
        create_at: new Date('2024-02-01T00:00:00Z'),
        is_del: false,
        created_by: null,
        deleted_by: null,
      },
    ];

    const mockPrisma = buildMockPrisma();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();

    const jwtService = app.get(JwtService);
    adminToken = jwtService.sign({ sub: 1, account: 'admin' });
    viewerToken = jwtService.sign({ sub: 2, account: 'viewer' });
  }

  beforeEach(async () => {
    await bootstrapApp();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
    if (uploadDir) {
      await rm(uploadDir, { recursive: true, force: true });
    }
  });

  it('keeps classifications unchanged when anonymous or read-only users patch or delete', async () => {
    const server = request(app.getHttpServer());
    const url = '/classifications/7';
    const patch = () => server.patch(url).send({ product_type: '改名' });
    await patch().expect(401);
    await patch().set('Authorization', `Bearer ${viewerToken}`).expect(403);
    await server.delete(url).expect(401);
    await server
      .delete(url)
      .set('Authorization', `Bearer ${viewerToken}`)
      .expect(403);
    const result = await server.get(url).expect(200);
    expect(result.body.data.product_type).toBe('零食');
  });

  it('serves public classification tree, pagination, detail, and enforces write RBAC + cycle/conflict checks', async () => {
    const treeRes = await request(app.getHttpServer())
      .get('/classifications/tree')
      .expect(200);

    expect(treeRes.body.code).toBe(0);
    expect(treeRes.body.data).toHaveLength(2);
    expect(treeRes.body.data[0].id).toBe(1);
    expect(treeRes.body.data[0].children).toHaveLength(1);
    expect(treeRes.body.data[0].children[0].id).toBe(2);

    // 匿名分页列表与详情查询（含 404 与 32 位 int 上界校验）
    const listRes = await request(app.getHttpServer())
      .get('/classifications?root_only=true&page=1&pageSize=10')
      .expect(200);
    expect(listRes.body.data.total).toBe(2);
    expect(listRes.body.data.items.map((i: { id: number }) => i.id)).toEqual([
      1, 7,
    ]);

    const detailRes = await request(app.getHttpServer())
      .get('/classifications/1')
      .expect(200);
    expect(detailRes.body.data.product_type).toBe('电子产品');
    await request(app.getHttpServer()).get('/classifications/999').expect(404);
    await request(app.getHttpServer())
      .get('/classifications?parent_id=3000000000')
      .expect(400);

    // 互斥参数拒绝
    await request(app.getHttpServer())
      .get('/classifications?root_only=true&parent_id=1')
      .expect(400);

    // 未登录 401 / 无权限 403
    await request(app.getHttpServer())
      .post('/classifications')
      .send({ product_type: '平板电脑', parent_id: 1 })
      .expect(401);

    await request(app.getHttpServer())
      .post('/classifications')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ product_type: '平板电脑', parent_id: 1 })
      .expect(403);

    // 管理员创建子分类
    const createRes = await request(app.getHttpServer())
      .post('/classifications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_type: '平板电脑', parent_id: 1, sort: 2 })
      .expect(201);
    const createdId = createRes.body.data.id as number;
    expect(createRes.body.data).toMatchObject({
      product_type: '平板电脑',
      parent_id: 1,
      sort: 2,
    });

    // 空 PATCH / 显式 null 非空字段 / 成环 -> 400；正常 PATCH -> 200
    await request(app.getHttpServer())
      .patch(`/classifications/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/classifications/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_type: null })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/classifications/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sort: null })
      .expect(400);

    const patchClsRes = await request(app.getHttpServer())
      .patch(`/classifications/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_type: '平板设备', sort: 5 })
      .expect(200);
    expect(patchClsRes.body.data).toMatchObject({
      id: createdId,
      product_type: '平板设备',
      sort: 5,
    });

    // 不存在分类的 PATCH 即使 parent_id === id 也应返回 404 而非 400
    await request(app.getHttpServer())
      .patch('/classifications/999')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ parent_id: 999 })
      .expect(404);

    // 自引用 400 & 成环 400
    await request(app.getHttpServer())
      .patch('/classifications/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ parent_id: 1 })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/classifications/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ parent_id: createdId })
      .expect(400);

    // 含子分类(1)或含商品(2)删除返回 409；空叶子节点可软删
    await request(app.getHttpServer())
      .delete('/classifications/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .delete('/classifications/2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    await request(app.getHttpServer())
      .delete(`/classifications/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)
      .expect({
        code: 0,
        data: { id: createdId, deleted: true },
        message: 'ok',
      });
  });

  it('applies keyword and inclusive price filters before sorting and paginating', async () => {
    const server = request(app.getHttpServer());
    for (const [name, detail, price] of [
      ['组合装', '混合坚果', 10],
      ['坚果礼盒', '大份', 20],
      ['坚果小盒', '小份', 10],
      ['坚果小袋', '小份', 9.99],
      ['坚果大袋', '加量', 20.01],
      ['水果礼盒', '中份', 15],
    ] as const) {
      await server
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          product_name: name,
          product_detail: detail,
          product_size: '一份',
          product_price: price,
          classification_id: 7,
        })
        .expect(201);
    }

    const query = {
      keyword: '坚果',
      min_price: 10,
      max_price: 20,
      sort_by: 'product_price',
      sort_order: 'asc',
      pageSize: 1,
    };
    for (const [page, product_name] of [
      [1, '坚果小盒'],
      [2, '组合装'],
      [3, '坚果礼盒'],
    ] as const) {
      const res = await server
        .get('/products')
        .query({ ...query, page })
        .expect(200);
      expect(res.body.data).toMatchObject({
        items: [{ product_name }],
        total: 3,
        totalPages: 3,
        page,
        pageSize: 1,
      });
    }

    // 单字关键词（< 2 字）自动回退 LIKE 仍可准确命中
    const singleCharRes = await server
      .get('/products')
      .query({ keyword: '果', pageSize: 10 })
      .expect(200);
    expect(singleCharRes.body.data.total).toBe(6);

    // 停用词组合（仅含被 InnoDB 默认停用词过滤的 2-gram）自动回退 LIKE
    const macProduct = await server
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        product_name: '机械键盘 K8 Pro',
        product_detail: '支持 macOS 与 Windows',
        product_size: '24*40',
        product_price: 399,
        classification_id: 2,
      })
      .expect(201);
    const stopwordFallbackRes = await server
      .get('/products')
      .query({ keyword: 'mac' })
      .expect(200);
    expect(
      stopwordFallbackRes.body.data.items.map(
        (item: { id: number }) => item.id,
      ),
    ).toContain(macProduct.body.data.id);

    // 含 BOOLEAN MODE 符号的关键词（24*40）通过安全分词命中 FULLTEXT 并精确复核；
    // 字面通配符（24_40 / _ / 坚果%）统一按字面子串匹配，不发生通配符扩展
    const operatorCharRes = await server
      .get('/products')
      .query({ keyword: '24*40' })
      .expect(200);
    expect(
      operatorCharRes.body.data.items.map((item: { id: number }) => item.id),
    ).toEqual([macProduct.body.data.id]);

    const literalUnderscoreRes = await server
      .get('/products')
      .query({ keyword: '24_40' })
      .expect(200);
    expect(literalUnderscoreRes.body.data.total).toBe(0);

    const singleWildcardRes = await server
      .get('/products')
      .query({ keyword: '_' })
      .expect(200);
    expect(singleWildcardRes.body.data.total).toBe(0);

    const literalPercentRes = await server
      .get('/products')
      .query({ keyword: '坚果%' })
      .expect(200);
    expect(literalPercentRes.body.data.total).toBe(0);
  });

  it('handles product CRUD, subtree search, blank query params, and legacy soft-deleted classification safely', async () => {
    // 历史商品 #15 引用已软删分类 #9：返回 classification: null
    const legacyRes = await request(app.getHttpServer())
      .get('/products/15')
      .expect(200);
    expect(legacyRes.body.data.id).toBe(15);
    expect(legacyRes.body.data.classification).toBeNull();

    // 按已软删分类 #9 筛选返回空 200 分页
    const deletedClsQuery = await request(app.getHttpServer())
      .get('/products?classification_id=9')
      .expect(200);
    expect(deletedClsQuery.body.data.items).toEqual([]);
    expect(deletedClsQuery.body.data.total).toBe(0);

    // 按父分类 #1 筛选自动展开子分类 #2 命中 iPhone 16 Pro；空串参数不报错
    const subtreeRes = await request(app.getHttpServer())
      .get('/products?classification_id=1&keyword=&min_price=&max_price=')
      .expect(200);
    expect(subtreeRes.body.data.items.map((i: { id: number }) => i.id)).toEqual(
      [1],
    );

    // 价格区间倒置、超精度科学计数法价格、非法非整数路由 ID（1e1/0x10/1.0/01）、32 位 int 上界与超界页码 -> 400
    await request(app.getHttpServer())
      .get('/products?min_price=500&max_price=100')
      .expect(400);
    await request(app.getHttpServer())
      .get('/products?min_price=0.0000001')
      .expect(400);
    for (const badId of [
      '0',
      '1e1',
      '0x10',
      '1.0',
      '1.0000000000000001',
      '01',
      '3000000000',
    ]) {
      await request(app.getHttpServer()).get(`/products/${badId}`).expect(400);
      await request(app.getHttpServer())
        .delete(`/products/${badId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    }
    await request(app.getHttpServer())
      .get('/products?page=300000000')
      .expect(400);

    // 超精度价格 0.0000001 创建/更新返回 400 而非 500
    await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        product_name: '超精度价格商品',
        product_size: 'M',
        product_price: 0.0000001,
        product_detail: '详情',
        classification_id: 7,
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/products/1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_price: 1e-7 })
      .expect(400);

    // 无效 body classification_id 与不安全 photo_urls -> 400
    await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        product_name: '坏分类商品',
        product_size: 'M',
        product_price: 99,
        product_detail: '详情',
        classification_id: 9,
      })
      .expect(400);

    for (const badUrl of [
      '//evil.example/x.png',
      '/\\evil.example/x.png',
      '/',
      '/uploads/../secret.png',
      '/uploads/a\\b.png',
      'https:///',
      'https:///images/foo.png',
      'https://#',
      'https://host:bad/image.png',
      '/%2Fevil.example/a.png',
      'http://:80',
      'http://user:pass@example.com/a.png',
    ]) {
      await request(app.getHttpServer())
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          product_name: '坏链接商品',
          product_size: 'M',
          product_price: 99,
          product_detail: '详情',
          classification_id: 7,
          photo_urls: [badUrl],
        })
        .expect(400);
    }

    // 管理员创建 -> 更新 -> 软删级联照片
    const createdRes = await request(app.getHttpServer())
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        product_name: '每日坚果',
        product_size: '750g',
        product_price: 89.5,
        product_detail: '混合坚果礼盒',
        classification_id: 7,
        photo_urls: ['/uploads/products/2026-12/init.png'],
      })
      .expect(201);
    const createdId = createdRes.body.data.id as number;
    expect(createdRes.body.data.photos).toHaveLength(1);
    expect(createdRes.body.data.stock).toBe(0);

    await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stock: -1 })
      .expect(400);

    const patchStockRes = await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ stock: 42 })
      .expect(200);
    expect(patchStockRes.body.data.stock).toBe(42);

    await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_name: null })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ classification_id: 9 })
      .expect(400);

    const updatedRes = await request(app.getHttpServer())
      .patch(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ product_price: 79.9 })
      .expect(200);
    expect(updatedRes.body.data.product_price).toBe(79.9);

    await request(app.getHttpServer())
      .delete(`/products/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/products/${createdId}`)
      .expect(404);
    expect(
      photos.filter((p) => p.product_id === createdId && !p.is_del),
    ).toHaveLength(0);
  });

  it('uploads valid PNG photos, serves them statically, rejects spoofed files, and soft-deletes photos', async () => {
    const uploadRes = await request(app.getHttpServer())
      .post('/products/1/photos')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('files', VALID_PNG, {
        filename: '../../evil.png',
        contentType: 'image/png',
      })
      .expect(201);

    expect(uploadRes.body.code).toBe(0);
    expect(uploadRes.body.data).toHaveLength(1);
    const uploaded = uploadRes.body.data[0] as { id: number; img_url: string };
    expect(uploaded.img_url).toMatch(
      /^\/uploads\/products\/\d{4}-\d{2}\/[0-9a-f-]+\.png$/,
    );

    // 静态资源可取回完全一致的字节且带 nosniff 响应头
    const staticRes = await request(app.getHttpServer())
      .get(uploaded.img_url)
      .expect(200);
    expect(staticRes.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(staticRes.body as Buffer, VALID_PNG)).toBe(0);

    // 伪造魔数被 400 拒绝
    await request(app.getHttpServer())
      .post('/products/1/photos')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('files', Buffer.from('not really a jpeg'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/products/1/photos')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('files', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
        filename: 'alias.jpg',
        contentType: 'image/jpg',
      })
      .expect(400);

    // 软删除图片后不再出现在商品详情中
    await request(app.getHttpServer())
      .delete(`/products/1/photos/${uploaded.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const detailRes = await request(app.getHttpServer())
      .get('/products/1')
      .expect(200);
    expect(
      detailRes.body.data.photos.some(
        (p: { id: number }) => p.id === uploaded.id,
      ),
    ).toBe(false);
  });

  it('enforces runtime UPLOAD_MAX_FILE_SIZE_BYTES via MulterModule.registerAsync with 413', async () => {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
    vi.unstubAllEnvs();

    await bootstrapApp({ UPLOAD_MAX_FILE_SIZE_BYTES: '32' });

    const oversizedPng = Buffer.concat([VALID_PNG, Buffer.alloc(64)]);
    const res413 = await request(app.getHttpServer())
      .post('/products/1/photos')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('files', oversizedPng, {
        filename: 'too-big.png',
        contentType: 'image/png',
      })
      .expect(413);
    expect(res413.headers['x-request-id']).toBeTruthy();
    expect(res413.body).toEqual({
      code: 413,
      data: null,
      message: expect.any(String),
    });
  });

  it('exposes product and classification endpoints in Swagger OpenAPI document', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(res.body.paths['/products']).toBeDefined();
    expect(res.body.paths['/products/{id}']).toBeDefined();
    expect(res.body.paths['/products/{id}'].get.parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'id', in: 'path', required: true }),
      ]),
    );
    expect(res.body.paths['/products/{id}/photos']).toBeDefined();
    expect(res.body.paths['/classifications']).toBeDefined();
    expect(res.body.paths['/classifications/tree']).toBeDefined();
  });
});
