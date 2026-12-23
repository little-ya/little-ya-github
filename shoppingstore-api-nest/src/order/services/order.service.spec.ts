import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { OrderStatus } from '../domain/order-status.enum.js';
import type {
  OrderRecord,
  OrderRepository,
} from '../repositories/order.repository.js';
import { OrderService } from './order.service.js';

function makeOrderRecord(overrides?: Partial<OrderRecord>): OrderRecord {
  return {
    id: 100,
    order_no: 'SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c',
    user_id: 2,
    address_id: 3,
    order_total_amount: '59.97',
    order_status: '0',
    order_status_code: 0,
    pay_at: null,
    ship_at: null,
    return_at: null,
    finish_at: null,
    cancel_at: null,
    stock_deducted: true,
    create_at: new Date('2026-12-21T07:00:00Z'),
    update_at: null,
    user_address: {
      id: 3,
      user_id: 2,
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园路 1 号',
      is_del: false,
    },
    user_info: {
      id: 2,
      account: 'buyer01',
      nick_name: '张三',
    },
    order_detail_info: [
      {
        product_id: 1,
        product_count: 3,
        product_price: '19.99',
        product_info: {
          id: 1,
          product_name: '坚果礼盒',
          product_size: '500g',
          is_del: false,
        },
      },
    ],
    ...overrides,
  };
}

describe('OrderService', () => {
  let repo: {
    findPage: ReturnType<typeof vi.fn>;
    findActiveByOrderNo: ReturnType<typeof vi.fn>;
    createOrder: ReturnType<typeof vi.fn>;
    transitionOrder: ReturnType<typeof vi.fn>;
    softDeleteTerminalOrder: ReturnType<typeof vi.fn>;
  };
  let service: OrderService;

  beforeEach(() => {
    repo = {
      findPage: vi.fn(),
      findActiveByOrderNo: vi.fn(),
      createOrder: vi.fn(),
      transitionOrder: vi.fn(),
      softDeleteTerminalOrder: vi.fn(),
    };
    service = new OrderService(repo as unknown as OrderRepository);
  });

  it('rejects duplicate product_id in create items before touching repository', async () => {
    await expect(
      service.create(
        {
          address_id: 3,
          items: [
            { product_id: 1, product_count: 1 },
            { product_id: 1, product_count: 2 },
          ],
        },
        2,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(repo.createOrder).not.toHaveBeenCalled();
  });

  it('retries createOrder up to 3 times on order_no unique collision and maps exact DTO without exposing internal id', async () => {
    const dupError = {
      code: 'P2002',
      meta: { target: ['uk_order_info_order_no'] },
    };
    repo.createOrder
      .mockRejectedValueOnce(dupError)
      .mockResolvedValueOnce(makeOrderRecord());

    const dto = await service.create(
      {
        address_id: 3,
        items: [{ product_id: 1, product_count: 3 }],
      },
      2,
    );

    expect(repo.createOrder).toHaveBeenCalledTimes(2);
    expect(dto).not.toHaveProperty('id');
    expect(dto.order_status).toBe(OrderStatus.PENDING_PAYMENT);
    expect(dto.order_status_label).toBe('待付款');
    expect(dto.order_total_amount).toBe(59.97);
    expect(dto.items[0].subtotal).toBe(59.97);
  });

  it('preserves soft-deleted address/product markers for historical orders and throws 404 when missing', async () => {
    repo.findActiveByOrderNo.mockResolvedValueOnce(
      makeOrderRecord({
        user_address: {
          id: 9,
          user_id: 2,
          receiver_name: '旧收货人',
          receiver_phone: '13900000000',
          province: '浙江省',
          city: '杭州市',
          area: '西湖区',
          address_detail: '旧地址',
          is_del: true,
        },
        order_detail_info: [
          {
            product_id: 15,
            product_count: 1,
            product_price: '100.00',
            product_info: {
              id: 15,
              product_name: '已下架商品',
              product_size: '1件',
              is_del: true,
            },
          },
        ],
      }),
    );

    const detail = await service.findUserByOrderNo(2, 'SO000000000001');
    expect(detail.address?.is_deleted).toBe(true);
    expect(detail.items[0].product_deleted).toBe(true);

    repo.findActiveByOrderNo.mockResolvedValueOnce(null);
    await expect(service.findUserByOrderNo(2, 'SO_MISSING')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('delegates admin delete and throws 404 when order does not exist', async () => {
    repo.softDeleteTerminalOrder.mockResolvedValueOnce(true);
    await expect(service.removeByAdmin(1, 'SO1')).resolves.toEqual({
      order_no: 'SO1',
      deleted: true,
    });

    repo.softDeleteTerminalOrder.mockResolvedValueOnce(false);
    await expect(service.removeByAdmin(1, 'SO_MISSING')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('throws 500 InternalServerErrorException (not 400) when persisted order amount is corrupted/negative', async () => {
    repo.findActiveByOrderNo.mockResolvedValueOnce(
      makeOrderRecord({ order_total_amount: '-10.00' }),
    );
    await expect(service.findUserByOrderNo(2, 'SO_BAD')).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it('redacts foreign user_address PII as null on buyer endpoints while keeping address visible to RBAC admin', async () => {
    const mismatchedOrder = makeOrderRecord({
      user_id: 2,
      user_address: {
        id: 20,
        user_id: 99,
        receiver_name: '其他用户隐私姓名',
        receiver_phone: '13999998888',
        province: '浙江省',
        city: '杭州市',
        area: '西湖区',
        address_detail: '他人详细地址',
        is_del: false,
      },
    });

    repo.findActiveByOrderNo.mockResolvedValueOnce(mismatchedOrder);
    const buyerDetail = await service.findUserByOrderNo(2, 'SO_MISMATCH');
    expect(buyerDetail.address).toBeNull();

    repo.findPage.mockResolvedValueOnce({ items: [mismatchedOrder], total: 1 });
    const buyerPage = await service.findUserPage(2, {});
    expect(buyerPage.items[0].address).toBeNull();

    repo.transitionOrder.mockResolvedValueOnce(mismatchedOrder);
    const buyerCancelled = await service.cancelByUser(2, 'SO_MISMATCH');
    expect(buyerCancelled.address).toBeNull();

    repo.findActiveByOrderNo.mockResolvedValueOnce(mismatchedOrder);
    const adminDetail = await service.findAdminByOrderNo('SO_MISMATCH');
    expect(adminDetail.address?.receiver_name).toBe('其他用户隐私姓名');
  });
});
