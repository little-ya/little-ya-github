import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  CartRecord,
  CartRepository,
} from '../repositories/cart.repository.js';
import { CartService } from './cart.service.js';

function makeCartRecord(overrides?: Partial<CartRecord>): CartRecord {
  return {
    id: 10,
    product_id: 1,
    user_id: 2,
    selected: 1,
    count: 2,
    create_at: new Date('2026-12-24T02:00:00Z'),
    update_at: null,
    product_info: {
      id: 1,
      product_name: '坚果礼盒',
      product_size: '500g',
      product_price: '19.99',
      stock: 50,
      is_del: false,
      photo_info: [{ img_url: '/uploads/products/a.png' }],
    },
    ...overrides,
  };
}

describe('CartService', () => {
  let repo: {
    findActiveByUser: ReturnType<typeof vi.fn>;
    addOrMergeItem: ReturnType<typeof vi.fn>;
    updateItem: ReturnType<typeof vi.fn>;
    softDeleteItem: ReturnType<typeof vi.fn>;
  };
  let service: CartService;

  beforeEach(() => {
    repo = {
      findActiveByUser: vi.fn(),
      addOrMergeItem: vi.fn(),
      updateItem: vi.fn(),
      softDeleteItem: vi.fn(),
    };
    service = new CartService(repo as unknown as CartRepository);
  });

  it('按分精度汇总已勾选且未下架商品总金额，忽略未勾选或已下架商品', async () => {
    repo.findActiveByUser.mockResolvedValueOnce([
      makeCartRecord({ id: 1, count: 2, selected: 1 }), // 39.98
      makeCartRecord({
        id: 2,
        product_id: 2,
        count: 3,
        selected: 0,
        product_info: {
          id: 2,
          product_name: '未勾选商品',
          product_size: '1件',
          product_price: '10.00',
          stock: 10,
          is_del: false,
          photo_info: [],
        },
      }),
      makeCartRecord({
        id: 3,
        product_id: 3,
        count: 1,
        selected: 1,
        product_info: {
          id: 3,
          product_name: '已下架商品',
          product_size: '1件',
          product_price: '99.00',
          stock: 10,
          is_del: true,
          photo_info: [],
        },
      }),
    ]);

    const summary = await service.getCart(2);

    expect(summary.items).toHaveLength(3);
    expect(summary.items[0].cover_img).toBe('/uploads/products/a.png');
    expect(summary.items[1].cover_img).toBeNull();
    expect(summary.total_count).toBe(6);
    expect(summary.selected_count).toBe(2);
    expect(summary.selected_total_amount).toBe(39.98);
  });

  it('读取侧按 product_id 归并历史并发产生的重复有效行，数量与金额同步累加', async () => {
    repo.findActiveByUser.mockResolvedValueOnce([
      makeCartRecord({
        id: 12,
        product_id: 1,
        count: 3,
        selected: 0,
        update_at: new Date('2026-12-24T02:05:00Z'),
      }),
      makeCartRecord({
        id: 11,
        product_id: 1,
        count: 2,
        selected: 1,
        update_at: new Date('2026-12-24T02:01:00Z'),
      }),
    ]);

    const summary = await service.getCart(2);

    expect(summary.items).toHaveLength(1);
    expect(summary.items[0]).toMatchObject({
      id: 11,
      product_id: 1,
      count: 5,
      selected: true,
      subtotal: 99.95,
    });
    expect(summary.total_count).toBe(5);
    expect(summary.selected_count).toBe(5);
    expect(summary.selected_total_amount).toBe(99.95);
  });

  it('拒绝空 PATCH 更新并透传加购与移除结果', async () => {
    await expect(service.updateItem(2, 10, {})).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.updateItem).not.toHaveBeenCalled();

    repo.addOrMergeItem.mockResolvedValueOnce(makeCartRecord({ count: 3 }));
    const added = await service.addItem(2, { product_id: 1, count: 3 });
    expect(added.count).toBe(3);
    expect(added.subtotal).toBe(59.97);

    repo.softDeleteItem.mockResolvedValueOnce(true);
    await expect(service.removeItem(2, 10)).resolves.toEqual({
      id: 10,
      deleted: true,
    });

    repo.softDeleteItem.mockResolvedValueOnce(false);
    await expect(service.removeItem(2, 999)).rejects.toThrow(NotFoundException);
  });
});
