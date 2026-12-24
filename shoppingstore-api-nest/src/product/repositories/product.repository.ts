import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ProductSortField, SortOrder } from '../dto/query-product.dto.js';
import {
  buildContainsLikePattern,
  buildNgramBooleanQuery,
} from '../utils/ngram-search.js';

export interface ProductPhotoRecord {
  id: number;
  img_url: string;
}

export interface ProductRecord {
  id: number;
  product_name: string;
  product_size: string;
  product_price: unknown;
  stock: number;
  product_detail: string;
  classfication_id: number;
  create_at: Date;
  update_at: Date | null;
  product_classfication: {
    id: number;
    product_type: string;
    is_del: boolean;
  } | null;
  photo_info: ProductPhotoRecord[];
}

export interface ProductPageFilter {
  keyword?: string;
  product_name?: string;
  product_type?: string;
  classificationIds?: number[];
  min_price?: number;
  max_price?: number;
  sortBy: ProductSortField;
  sortOrder: SortOrder;
  page: number;
  pageSize: number;
}

const PRODUCT_INCLUDE = {
  product_classfication: {
    select: {
      id: true,
      product_type: true,
      is_del: true,
    },
  },
  photo_info: {
    where: { is_del: false },
    select: {
      id: true,
      img_url: true,
    },
    orderBy: { id: 'asc' as const },
  },
} as const;

const PRODUCT_SQL_ORDER_BY: Record<
  ProductSortField,
  Record<SortOrder, Prisma.Sql>
> = {
  id: {
    asc: Prisma.sql`p.id ASC`,
    desc: Prisma.sql`p.id DESC`,
  },
  product_price: {
    asc: Prisma.sql`p.product_price ASC, p.id DESC`,
    desc: Prisma.sql`p.product_price DESC, p.id DESC`,
  },
  create_at: {
    asc: Prisma.sql`p.create_at ASC, p.id DESC`,
    desc: Prisma.sql`p.create_at DESC, p.id DESC`,
  },
};

function isMissingFulltextIndexError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as {
    code?: unknown;
    errno?: unknown;
    message?: unknown;
    meta?: {
      code?: unknown;
      message?: unknown;
      driverAdapterError?: {
        cause?: {
          kind?: unknown;
          originalCode?: unknown;
          originalMessage?: unknown;
        };
      };
    };
  };
  const adapterCause = candidate.meta?.driverAdapterError?.cause;
  if (
    candidate.code === 'P2030' ||
    candidate.errno === 1191 ||
    candidate.code === 'ER_FT_MATCHING_KEY_NOT_FOUND' ||
    candidate.meta?.code === '1191' ||
    candidate.meta?.code === 1191 ||
    adapterCause?.kind === 'MissingFullTextSearchIndex' ||
    adapterCause?.originalCode === '1191' ||
    adapterCause?.originalCode === 1191
  ) {
    return true;
  }
  const combinedMessage = [
    candidate.message,
    candidate.meta?.message,
    adapterCause?.originalMessage,
  ]
    .filter((part): part is string => typeof part === 'string')
    .join(' ');
  return /can(?:not|'t) find (?:a )?fulltext index/i.test(combinedMessage);
}

@Injectable()
export class ProductRepository {
  private readonly logger = new Logger(ProductRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findPage(
    filter: ProductPageFilter,
  ): Promise<{ items: ProductRecord[]; total: number }> {
    if (filter.classificationIds && filter.classificationIds.length === 0) {
      return { items: [], total: 0 };
    }

    const hasTextSearch = Boolean(
      filter.keyword || filter.product_name || filter.product_type,
    );
    if (!hasTextSearch) {
      return this.findPageWithoutTextSearch(filter);
    }

    // 仅纯 ASCII 字母数字 / BMP 汉字且含可索引 2-gram 时启用 FULLTEXT(ngram) 预筛；
    // 无论是否启用 FULLTEXT，文本条件均统一走参数化 LIKE ... ESCAPE '\\' 字面子串匹配。
    const booleanQuery = buildNgramBooleanQuery([
      filter.keyword,
      filter.product_name,
    ]);
    if (booleanQuery === null) {
      return this.findPageWithSql(filter, null);
    }

    try {
      return await this.findPageWithSql(filter, booleanQuery);
    } catch (error) {
      if (isMissingFulltextIndexError(error)) {
        this.logger.warn(
          'ft_product_info_search 全文索引不可用（MySQL 1191），已自动降级为 LIKE 查询',
        );
        return this.findPageWithSql(filter, null);
      }
      throw error;
    }
  }

  private findPageWithoutTextSearch(
    filter: ProductPageFilter,
  ): Promise<{ items: ProductRecord[]; total: number }> {
    const priceFilter: Prisma.DecimalFilter<'product_info'> = {
      ...(filter.min_price !== undefined ? { gte: filter.min_price } : {}),
      ...(filter.max_price !== undefined ? { lte: filter.max_price } : {}),
    };

    const where: Prisma.product_infoWhereInput = {
      is_del: false,
      ...(filter.classificationIds
        ? { classfication_id: { in: filter.classificationIds } }
        : {}),
      ...(filter.min_price !== undefined || filter.max_price !== undefined
        ? { product_price: priceFilter }
        : {}),
    };

    const orderBy: Prisma.product_infoOrderByWithRelationInput[] =
      filter.sortBy === 'id'
        ? [{ id: filter.sortOrder }]
        : [{ [filter.sortBy]: filter.sortOrder }, { id: 'desc' }];

    return this.prisma.$transaction(
      async (tx) => {
        const total = await tx.product_info.count({ where });
        if (total === 0) {
          return { items: [], total: 0 };
        }
        const items = await tx.product_info.findMany({
          where,
          include: PRODUCT_INCLUDE,
          orderBy,
          skip: (filter.page - 1) * filter.pageSize,
          take: filter.pageSize,
        });
        return { items, total };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private findPageWithSql(
    filter: ProductPageFilter,
    booleanQuery: string | null,
  ): Promise<{ items: ProductRecord[]; total: number }> {
    const conditions: Prisma.Sql[] = [Prisma.sql`p.is_del = 0`];

    if (booleanQuery !== null) {
      conditions.push(
        Prisma.sql`MATCH(p.product_name, p.product_detail, p.product_size) AGAINST(${booleanQuery} IN BOOLEAN MODE)`,
      );
    }

    if (filter.keyword) {
      const keywordLike = buildContainsLikePattern(filter.keyword);
      conditions.push(
        Prisma.sql`(p.product_name LIKE ${keywordLike} ESCAPE '\\\\' OR p.product_detail LIKE ${keywordLike} ESCAPE '\\\\' OR p.product_size LIKE ${keywordLike} ESCAPE '\\\\')`,
      );
    }

    if (filter.product_name) {
      const productNameLike = buildContainsLikePattern(filter.product_name);
      conditions.push(
        Prisma.sql`p.product_name LIKE ${productNameLike} ESCAPE '\\\\'`,
      );
    }

    if (filter.product_type) {
      const productTypeLike = buildContainsLikePattern(filter.product_type);
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM product_classfication c WHERE c.id = p.classfication_id AND c.is_del = 0 AND c.product_type LIKE ${productTypeLike} ESCAPE '\\\\')`,
      );
    }

    if (filter.classificationIds && filter.classificationIds.length > 0) {
      conditions.push(
        Prisma.sql`p.classfication_id IN (${Prisma.join(filter.classificationIds)})`,
      );
    }

    if (filter.min_price !== undefined) {
      conditions.push(Prisma.sql`p.product_price >= ${filter.min_price}`);
    }

    if (filter.max_price !== undefined) {
      conditions.push(Prisma.sql`p.product_price <= ${filter.max_price}`);
    }

    const whereSql = Prisma.join(conditions, ' AND ');
    const orderBySql = PRODUCT_SQL_ORDER_BY[filter.sortBy][filter.sortOrder];
    const offset = (filter.page - 1) * filter.pageSize;

    // 在同一个 REPEATABLE READ 事务中，先用单条窗口函数查询（一次 FTS 扫描同时取回分页 ID 与 total），
    // 消除 InnoDB FULLTEXT 倒排索引不走 MVCC 导致的并发“total=1 但 items=[]”竞态；
    // 随后按主键 B+Tree MVCC 快照水合当前页行，保证返回字段与筛选条件快照一致。
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{ id: number; total: bigint | number }>
        >(
          Prisma.sql`SELECT p.id, COUNT(*) OVER() AS total FROM product_info p WHERE ${whereSql} ORDER BY ${orderBySql} LIMIT ${filter.pageSize} OFFSET ${offset}`,
        );

        if (rows.length === 0) {
          if (offset === 0) {
            return { items: [], total: 0 };
          }
          const countRows = await tx.$queryRaw<
            Array<{ total: bigint | number }>
          >(
            Prisma.sql`SELECT COUNT(*) AS total FROM product_info p WHERE ${whereSql}`,
          );
          return { items: [], total: Number(countRows[0]?.total ?? 0) };
        }

        const total = Number(rows[0].total);
        const pageIds = rows.map((row) => Number(row.id));

        const hydrated = await tx.product_info.findMany({
          where: { id: { in: pageIds }, is_del: false },
          include: PRODUCT_INCLUDE,
        });
        const byId = new Map<number, ProductRecord>(
          hydrated.map((item) => [item.id, item]),
        );
        const items = pageIds
          .map((id) => byId.get(id))
          .filter((item): item is ProductRecord => item !== undefined);

        return { items, total };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  findActiveById(id: number): Promise<ProductRecord | null> {
    return this.prisma.product_info.findFirst({
      where: { id, is_del: false },
      include: PRODUCT_INCLUDE,
    });
  }

  createWithPhotos(data: {
    product_name: string;
    product_size: string;
    product_price: number;
    stock: number;
    product_detail: string;
    classfication_id: number;
    created_by: number;
    photo_urls?: string[];
  }): Promise<ProductRecord> {
    const now = new Date();
    const photoUrls = data.photo_urls ?? [];

    return this.prisma.$transaction(async (tx) => {
      // 事务内以 FOR SHARE 锁定有效分类，防止与并发 softDeleteIfUnused 竞态写入已软删分类
      const lockedClassification = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT id FROM product_classfication WHERE id = ${data.classfication_id} AND is_del = 0 FOR SHARE`;
      if (lockedClassification.length === 0) {
        throw new BadRequestException('商品分类不存在');
      }

      const created = await tx.product_info.create({
        data: {
          product_name: data.product_name,
          product_size: data.product_size,
          product_price: data.product_price,
          stock: data.stock,
          product_detail: data.product_detail,
          classfication_id: data.classfication_id,
          create_at: now,
          is_del: false,
          created_by: data.created_by,
          ...(photoUrls.length > 0
            ? {
                photo_info: {
                  create: photoUrls.map((img_url) => ({
                    img_url,
                    create_at: now,
                    is_del: false,
                    created_by: data.created_by,
                  })),
                },
              }
            : {}),
        },
        include: PRODUCT_INCLUDE,
      });

      return created;
    });
  }

  updateActive(
    id: number,
    data: {
      product_name?: string;
      product_size?: string;
      product_price?: number;
      stock?: number;
      product_detail?: string;
      classfication_id?: number;
      updated_by: number;
    },
  ): Promise<ProductRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      // 按固定锁序（product_info -> product_classfication）先锁目标商品（不存在返回 null -> 404），再锁目标分类
      const lockedProduct = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT id FROM product_info WHERE id = ${id} AND is_del = 0 FOR UPDATE`;
      if (lockedProduct.length === 0) {
        return null;
      }

      if (data.classfication_id !== undefined) {
        const lockedClassification = await tx.$queryRaw<
          Array<{ id: number }>
        >`SELECT id FROM product_classfication WHERE id = ${data.classfication_id} AND is_del = 0 FOR SHARE`;
        if (lockedClassification.length === 0) {
          throw new BadRequestException('商品分类不存在');
        }
      }

      const result = await tx.product_info.updateMany({
        where: { id, is_del: false },
        data,
      });
      if (result.count === 0) {
        return null;
      }
      return tx.product_info.findFirst({
        where: { id, is_del: false },
        include: PRODUCT_INCLUDE,
      });
    });
  }

  softDeleteWithPhotos(id: number, deletedBy: number): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const deletedProduct = await tx.product_info.updateMany({
        where: { id, is_del: false },
        data: {
          is_del: true,
          deleted_by: deletedBy,
        },
      });
      if (deletedProduct.count === 0) {
        return false;
      }

      await tx.photo_info.updateMany({
        where: { product_id: id, is_del: false },
        data: {
          is_del: true,
          deleted_by: deletedBy,
        },
      });
      return true;
    });
  }

  addPhotos(
    productId: number,
    urls: string[],
    createdBy: number,
  ): Promise<ProductPhotoRecord[]> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      // 使用 FOR SHARE 锁定有效商品行，与并发 softDeleteWithPhotos 的行写锁互斥，防止已软删商品残留有效图片
      const lockedProduct = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT id FROM product_info WHERE id = ${productId} AND is_del = 0 FOR SHARE`;
      if (lockedProduct.length === 0) {
        throw new NotFoundException('商品不存在');
      }

      const created: ProductPhotoRecord[] = [];
      for (const img_url of urls) {
        const photo = await tx.photo_info.create({
          data: {
            product_id: productId,
            img_url,
            create_at: now,
            is_del: false,
            created_by: createdBy,
          },
          select: {
            id: true,
            img_url: true,
          },
        });
        created.push(photo);
      }
      return created;
    });
  }

  async findActiveIdsByClassificationId(
    classificationId: number,
  ): Promise<number[]> {
    const rows = await this.prisma.product_info.findMany({
      where: {
        classfication_id: classificationId,
        is_del: false,
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async softDeletePhoto(
    productId: number,
    photoId: number,
    deletedBy: number,
  ): Promise<boolean> {
    const result = await this.prisma.photo_info.updateMany({
      where: {
        id: photoId,
        product_id: productId,
        is_del: false,
      },
      data: {
        is_del: true,
        deleted_by: deletedBy,
      },
    });
    return result.count > 0;
  }
}
