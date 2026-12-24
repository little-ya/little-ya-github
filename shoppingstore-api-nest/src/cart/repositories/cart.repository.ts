import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MAX_ORDER_ITEM_COUNT } from '../../common/constants/order-limits.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export interface CartRecord {
  id: number;
  product_id: number;
  user_id: number;
  selected: number;
  count: number;
  create_at: Date;
  update_at: Date | null;
  product_info: {
    id: number;
    product_name: string;
    product_size: string;
    product_price: unknown;
    stock: number;
    is_del: boolean;
    photo_info: Array<{
      img_url: string;
    }>;
  };
}

const CART_INCLUDE = {
  product_info: {
    select: {
      id: true,
      product_name: true,
      product_size: true,
      product_price: true,
      stock: true,
      is_del: true,
      photo_info: {
        where: { is_del: false },
        select: { img_url: true },
        orderBy: { id: 'asc' as const },
        take: 1,
      },
    },
  },
} as const;

@Injectable()
export class CartRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveByUser(userId: number): Promise<CartRecord[]> {
    return this.prisma.shopping_car.findMany({
      where: {
        user_id: userId,
        is_del: false,
      },
      include: CART_INCLUDE,
      orderBy: [{ create_at: 'desc' }, { id: 'desc' }],
    });
  }

  addOrMergeItem(input: {
    userId: number;
    productId: number;
    count: number;
  }): Promise<CartRecord> {
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        // 空购物车没有可锁的明细，同一用户先锁用户行，再按购物车、商品的顺序加锁。
        const users = await tx.$queryRaw<Array<{ id: number }>>`
          SELECT id FROM user_info WHERE id = ${input.userId} AND is_del = 0 FOR UPDATE
        `;
        if (!users.length) throw new NotFoundException('用户不存在');
        const existingRows = await tx.$queryRaw<
          Array<{ id: number; count: number }>
        >`
          SELECT id, count
          FROM shopping_car
          WHERE user_id = ${input.userId}
            AND product_id = ${input.productId}
            AND is_del = 0
          ORDER BY id ASC
          FOR UPDATE
        `;

        const products = await tx.$queryRaw<
          Array<{ id: number; stock: number; is_del: number | boolean }>
        >`
          SELECT id, stock, is_del
          FROM product_info
          WHERE id = ${input.productId}
          FOR SHARE
        `;
        if (products.length === 0 || Boolean(products[0].is_del)) {
          throw new BadRequestException('商品不存在或已下架');
        }
        const stock = Number(products[0].stock);

        let targetId: number;
        if (existingRows.length > 0) {
          const existingSum = existingRows.reduce(
            (sum, row) => sum + Number(row.count),
            0,
          );
          const mergedCount = existingSum + input.count;
          if (mergedCount > MAX_ORDER_ITEM_COUNT) {
            throw new BadRequestException(
              `单品加购数量不能超过 ${MAX_ORDER_ITEM_COUNT}`,
            );
          }
          if (mergedCount > stock) {
            throw new ConflictException('商品库存不足');
          }

          targetId = Number(existingRows[0].id);
          await tx.shopping_car.update({
            where: { id: targetId },
            data: {
              count: mergedCount,
              selected: 1,
              updated_by: input.userId,
            },
          });

          if (existingRows.length > 1) {
            const duplicateIds = existingRows
              .slice(1)
              .map((row) => Number(row.id));
            await tx.shopping_car.updateMany({
              where: { id: { in: duplicateIds }, is_del: false },
              data: {
                is_del: true,
                deleted_by: input.userId,
              },
            });
          }
        } else {
          if (input.count > stock) {
            throw new ConflictException('商品库存不足');
          }
          const created = await tx.shopping_car.create({
            data: {
              user_id: input.userId,
              product_id: input.productId,
              count: input.count,
              selected: 1,
              create_at: now,
              is_del: false,
              created_by: input.userId,
            },
            select: { id: true },
          });
          targetId = created.id;
        }

        const record = await tx.shopping_car.findFirst({
          where: { id: targetId, is_del: false },
          include: CART_INCLUDE,
        });
        if (!record) {
          throw new NotFoundException('购物车商品不存在');
        }
        return record;
      },
      // ReadCommitted 下 0 行 FOR UPDATE 不加 Gap Lock，避免空购物车并发首次加购触发
      // Gap Lock + Insert Intention Lock 的 InnoDB 死锁；已有行仍加精确行 X 锁，且上方已自动归并重复行
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  updateItem(input: {
    userId: number;
    cartItemId: number;
    count?: number;
    selected?: boolean;
  }): Promise<CartRecord> {
    return this.prisma.$transaction(
      async (tx) => {
        const targetRows = await tx.$queryRaw<Array<{ product_id: number }>>`
          SELECT product_id
          FROM shopping_car
          WHERE id = ${input.cartItemId}
            AND user_id = ${input.userId}
            AND is_del = 0
        `;
        if (targetRows.length === 0) {
          throw new NotFoundException('购物车商品不存在');
        }
        const productId = Number(targetRows[0].product_id);

        // 与 addOrMergeItem 保持同一锁序（按 id ASC 锁同商品全部有效行），
        // 同时归并历史并发遗留的重复有效行
        const lockedRows = await tx.$queryRaw<
          Array<{ id: number; count: number; selected: number }>
        >`
          SELECT id, count, selected
          FROM shopping_car
          WHERE user_id = ${input.userId}
            AND product_id = ${productId}
            AND is_del = 0
          ORDER BY id ASC
          FOR UPDATE
        `;
        const targetRow = lockedRows.find(
          (row) => Number(row.id) === input.cartItemId,
        );
        if (!targetRow) {
          throw new NotFoundException('购物车商品不存在');
        }

        const nextCount =
          input.count !== undefined
            ? input.count
            : lockedRows.reduce((sum, row) => sum + Number(row.count), 0);
        if (nextCount > MAX_ORDER_ITEM_COUNT) {
          throw new BadRequestException(
            `单品数量不能超过 ${MAX_ORDER_ITEM_COUNT}`,
          );
        }

        if (input.count !== undefined) {
          const products = await tx.$queryRaw<
            Array<{ id: number; stock: number; is_del: number | boolean }>
          >`
            SELECT id, stock, is_del
            FROM product_info
            WHERE id = ${productId}
            FOR SHARE
          `;
          if (products.length === 0 || Boolean(products[0].is_del)) {
            throw new BadRequestException('商品不存在或已下架');
          }
          if (input.count > Number(products[0].stock)) {
            throw new ConflictException('商品库存不足');
          }
        }

        await tx.shopping_car.update({
          where: { id: input.cartItemId },
          data: {
            count: nextCount,
            selected:
              (input.selected ??
              lockedRows.some((row) => Number(row.selected) !== 0))
                ? 1
                : 0,
            updated_by: input.userId,
          },
        });

        const duplicateIds = lockedRows
          .filter((row) => Number(row.id) !== input.cartItemId)
          .map((row) => Number(row.id));
        if (duplicateIds.length > 0) {
          await tx.shopping_car.updateMany({
            where: { id: { in: duplicateIds }, is_del: false },
            data: {
              is_del: true,
              deleted_by: input.userId,
            },
          });
        }

        const updated = await tx.shopping_car.findFirst({
          where: { id: input.cartItemId, is_del: false },
          include: CART_INCLUDE,
        });
        if (!updated) {
          throw new NotFoundException('购物车商品不存在');
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async softDeleteItem(userId: number, cartItemId: number): Promise<boolean> {
    const target = await this.prisma.shopping_car.findFirst({
      where: { id: cartItemId, user_id: userId, is_del: false },
      select: { product_id: true },
    });
    if (!target) {
      return false;
    }
    // 同商品历史重复有效行一并软删，避免删除后残留一条“幽灵”购物车项
    const result = await this.prisma.shopping_car.updateMany({
      where: {
        user_id: userId,
        product_id: target.product_id,
        is_del: false,
      },
      data: {
        is_del: true,
        deleted_by: userId,
      },
    });
    return result.count > 0;
  }
}
