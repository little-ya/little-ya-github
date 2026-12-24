import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { centsToYuanNumber, toCents } from '../../common/utils/money.util.js';
import type { AddCartItemDto } from '../dto/add-cart-item.dto.js';
import type {
  CartItemDto,
  CartSummaryDto,
  DeleteCartItemResponseDto,
} from '../dto/cart-response.dto.js';
import type { UpdateCartItemDto } from '../dto/update-cart-item.dto.js';
import {
  CartRepository,
  type CartRecord,
} from '../repositories/cart.repository.js';

function parseProductPriceCents(value: unknown): number {
  try {
    return toCents(value);
  } catch (error) {
    throw new InternalServerErrorException('商品价格数据异常', {
      cause: error,
    });
  }
}

function toCartItemDto(record: CartRecord): {
  dto: CartItemDto;
  subtotalCents: number;
} {
  const unitCents = parseProductPriceCents(record.product_info.product_price);
  const subtotalCents = unitCents * record.count;

  return {
    dto: {
      id: record.id,
      product_id: record.product_id,
      product_name: record.product_info.product_name,
      product_size: record.product_info.product_size,
      product_price: centsToYuanNumber(unitCents),
      stock: record.product_info.stock,
      product_deleted: record.product_info.is_del,
      cover_img: record.product_info.photo_info[0]?.img_url ?? null,
      count: record.count,
      selected: record.selected !== 0,
      subtotal: centsToYuanNumber(subtotalCents),
      create_at: record.create_at.toISOString(),
      update_at: record.update_at ? record.update_at.toISOString() : null,
    },
    subtotalCents,
  };
}

// 防御历史并发首次加购遗留的同商品重复有效行：读取侧按 product_id 归并，与加购写路径口径一致
function mergeDuplicateCartRecords(records: CartRecord[]): CartRecord[] {
  const groups = new Map<number, CartRecord[]>();
  for (const record of records) {
    const group = groups.get(record.product_id);
    if (group) {
      group.push(record);
    } else {
      groups.set(record.product_id, [record]);
    }
  }

  return Array.from(groups.values()).map((group) => {
    if (group.length === 1) {
      return group[0];
    }
    const canonical = group.reduce((lowest, current) =>
      current.id < lowest.id ? current : lowest,
    );
    const latestUpdatedAt = group.reduce<Date | null>((latest, item) => {
      if (!item.update_at) {
        return latest;
      }
      return !latest || item.update_at > latest ? item.update_at : latest;
    }, null);
    return {
      ...canonical,
      count: group.reduce((sum, item) => sum + item.count, 0),
      selected: group.some((item) => item.selected !== 0) ? 1 : 0,
      update_at: latestUpdatedAt,
    };
  });
}

@Injectable()
export class CartService {
  constructor(private readonly cartRepository: CartRepository) {}

  async getCart(userId: number): Promise<CartSummaryDto> {
    const records = mergeDuplicateCartRecords(
      await this.cartRepository.findActiveByUser(userId),
    );
    const items: CartItemDto[] = [];
    let totalCount = 0;
    let selectedCount = 0;
    let selectedTotalCents = 0;

    for (const record of records) {
      const { dto, subtotalCents } = toCartItemDto(record);
      items.push(dto);
      totalCount += dto.count;
      if (dto.selected && !dto.product_deleted) {
        selectedCount += dto.count;
        selectedTotalCents += subtotalCents;
      }
    }

    return {
      items,
      total_count: totalCount,
      selected_count: selectedCount,
      selected_total_amount: centsToYuanNumber(selectedTotalCents),
    };
  }

  async addItem(userId: number, dto: AddCartItemDto): Promise<CartItemDto> {
    const record = await this.cartRepository.addOrMergeItem({
      userId,
      productId: dto.product_id,
      count: dto.count,
    });
    return toCartItemDto(record).dto;
  }

  async updateItem(
    userId: number,
    cartItemId: number,
    dto: UpdateCartItemDto,
  ): Promise<CartItemDto> {
    if (dto.count === undefined && dto.selected === undefined) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }
    const record = await this.cartRepository.updateItem({
      userId,
      cartItemId,
      count: dto.count,
      selected: dto.selected,
    });
    return toCartItemDto(record).dto;
  }

  async removeItem(
    userId: number,
    cartItemId: number,
  ): Promise<DeleteCartItemResponseDto> {
    const deleted = await this.cartRepository.softDeleteItem(
      userId,
      cartItemId,
    );
    if (!deleted) {
      throw new NotFoundException('购物车商品不存在');
    }
    return { id: cartItemId, deleted: true };
  }
}
