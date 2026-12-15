import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface ClassificationRecord {
  id: number;
  product_type: string;
  parent_id: number | null;
  sort: number;
  create_at: Date;
  update_at: Date | null;
}

export interface ClassificationPageFilter {
  product_type?: string;
  parent_id?: number | null;
  filterByParent: boolean;
  page: number;
  pageSize: number;
}

const CLASSIFICATION_SELECT = {
  id: true,
  product_type: true,
  parent_id: true,
  sort: true,
  create_at: true,
  update_at: true,
} as const;

@Injectable()
export class ClassificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAllActive(): Promise<ClassificationRecord[]> {
    return this.prisma.product_classfication.findMany({
      where: { is_del: false },
      select: CLASSIFICATION_SELECT,
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
  }

  async findPage(
    filter: ClassificationPageFilter,
  ): Promise<{ items: ClassificationRecord[]; total: number }> {
    const where: Prisma.product_classficationWhereInput = {
      is_del: false,
      ...(filter.product_type
        ? { product_type: { contains: filter.product_type } }
        : {}),
      ...(filter.filterByParent ? { parent_id: filter.parent_id ?? null } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.product_classfication.count({ where }),
      this.prisma.product_classfication.findMany({
        where,
        select: CLASSIFICATION_SELECT,
        orderBy: [{ sort: 'asc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
    ]);

    return { items, total };
  }

  findActiveById(id: number): Promise<ClassificationRecord | null> {
    return this.prisma.product_classfication.findFirst({
      where: { id, is_del: false },
      select: CLASSIFICATION_SELECT,
    });
  }

  create(data: {
    product_type: string;
    parent_id: number | null;
    sort: number;
    created_by: number;
  }): Promise<ClassificationRecord> {
    if (data.parent_id === null) {
      return this.prisma.product_classfication.create({
        data: {
          product_type: data.product_type,
          parent_id: null,
          sort: data.sort,
          create_at: new Date(),
          is_del: false,
          created_by: data.created_by,
        },
        select: CLASSIFICATION_SELECT,
      });
    }

    const parentId = data.parent_id;
    return this.prisma.$transaction(async (tx) => {
      // 事务内以 FOR SHARE 锁定父分类，与并发 softDeleteIfUnused 的 FOR UPDATE 互斥
      const lockedParent = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT id FROM product_classfication WHERE id = ${parentId} AND is_del = 0 FOR SHARE`;
      if (lockedParent.length === 0) {
        throw new BadRequestException('父分类不存在');
      }

      return tx.product_classfication.create({
        data: {
          product_type: data.product_type,
          parent_id: parentId,
          sort: data.sort,
          create_at: new Date(),
          is_del: false,
          created_by: data.created_by,
        },
        select: CLASSIFICATION_SELECT,
      });
    });
  }

  updateActive(
    id: number,
    data: {
      product_type?: string;
      parent_id?: number | null;
      sort?: number;
      updated_by: number;
    },
  ): Promise<ClassificationRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      if (data.parent_id !== undefined && data.parent_id !== null) {
        // 在事务内锁定有效分类行读取最新已提交父级关系，防止并发修改形成循环（如 1->2 与 2->1 写偏斜）
        const activeRows = await tx.$queryRaw<
          Array<{ id: number; parent_id: number | null }>
        >`SELECT id, parent_id FROM product_classfication WHERE is_del = 0 ORDER BY id ASC FOR UPDATE`;

        const parentMap = new Map<number, number | null>(
          activeRows.map((row) => [
            Number(row.id),
            row.parent_id === null || Number(row.parent_id) === 0
              ? null
              : Number(row.parent_id),
          ]),
        );

        // 先校验目标分类存在性（不存在返回 null -> 404），再校验自引用与父级防环（400）
        if (!parentMap.has(id)) {
          return null;
        }
        if (data.parent_id === id) {
          throw new BadRequestException('不能将分类设置为自身或子分类的下级');
        }
        if (!parentMap.has(data.parent_id)) {
          throw new BadRequestException('父分类不存在');
        }

        let cursor: number | null | undefined = data.parent_id;
        const visited = new Set<number>([id]);
        while (cursor !== null && cursor !== undefined) {
          if (visited.has(cursor)) {
            throw new BadRequestException('不能将分类设置为自身或子分类的下级');
          }
          visited.add(cursor);
          cursor = parentMap.get(cursor);
        }
      }

      const result = await tx.product_classfication.updateMany({
        where: { id, is_del: false },
        data,
      });
      if (result.count === 0) {
        return null;
      }
      return tx.product_classfication.findFirst({
        where: { id, is_del: false },
        select: CLASSIFICATION_SELECT,
      });
    });
  }

  softDeleteIfUnused(id: number, deletedBy: number): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      // 行级锁防止并发挂接子分类/商品或修改父级绕过依赖校验
      const locked = await tx.$queryRaw<
        Array<{ id: number }>
      >`SELECT id FROM product_classfication WHERE id = ${id} AND is_del = 0 FOR UPDATE`;
      if (locked.length === 0) {
        throw new NotFoundException('商品分类不存在');
      }

      const [childCount, productCount] = await Promise.all([
        tx.product_classfication.count({
          where: { parent_id: id, is_del: false },
        }),
        tx.product_info.count({
          where: { classfication_id: id, is_del: false },
        }),
      ]);

      if (childCount > 0) {
        throw new ConflictException('该分类下存在未删除的子分类，无法删除');
      }
      if (productCount > 0) {
        throw new ConflictException('该分类下仍有关联商品，无法删除');
      }

      const deleted = await tx.product_classfication.updateMany({
        where: { id, is_del: false },
        data: {
          is_del: true,
          deleted_by: deletedBy,
        },
      });
      if (deleted.count === 0) {
        throw new NotFoundException('商品分类不存在');
      }
    });
  }
}
