import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { generateOrderNo } from '../domain/order-no.util.js';
import { OrderStatus } from '../domain/order-status.enum.js';
import { OrderRepository } from './order.repository.js';

const LEGACY_ORDER_NO_RE = /^SO[0-9]{12}$/;
const EARLY_PHASE6_ORDER_NO_RE = /^SO[0-9a-f]{32}$/;

interface SimulatedOrderRow {
  id: number;
  order_no: string;
  user_id: number;
  address_id: number;
  order_total_amount: string;
  order_status: string;
  order_status_code: number;
  stock_deducted?: number;
  created_by: number | null;
  is_del: boolean;
  create_at: Date;
  update_at: Date | null;
}

/**
 * 与 prisma/sql/phase6-order-stock-patch.sql 保持完全一致的预检与回填语义。
 */
function applyPhase6PatchRules(rows: SimulatedOrderRow[]): {
  legacyCount: number;
  earlyPhase6Count: number;
  ambiguousCount: number;
} {
  let legacyCount = 0;
  let earlyPhase6Count = 0;
  let ambiguousCount = 0;

  for (const row of rows) {
    const isLegacy =
      row.created_by === null && LEGACY_ORDER_NO_RE.test(row.order_no);
    const isEarlyPhase6 =
      row.created_by !== null &&
      row.created_by === row.user_id &&
      EARLY_PHASE6_ORDER_NO_RE.test(row.order_no);
    if (isLegacy) {
      legacyCount += 1;
    } else if (isEarlyPhase6) {
      earlyPhase6Count += 1;
    } else {
      ambiguousCount += 1;
    }
  }

  if (ambiguousCount > 0) {
    throw new Error(
      `BLOCKED_BY_AMBIGUOUS_ORDERS: ambiguous_stock_orders=${ambiguousCount}`,
    );
  }

  for (const row of rows) {
    // 1) ADD COLUMN stock_deducted DEFAULT 0
    row.stock_deducted = 0;
    // 2) UPDATE SET stock_deducted = 1, update_at = update_at WHERE early Phase 6
    if (
      row.created_by !== null &&
      row.created_by === row.user_id &&
      EARLY_PHASE6_ORDER_NO_RE.test(row.order_no)
    ) {
      row.stock_deducted = 1;
    }
  }

  return { legacyCount, earlyPhase6Count, ambiguousCount };
}

describe('Phase 6 incremental patch cross-version migration', () => {
  it('verifies phase6-order-stock-patch.sql enforces ambiguous-source fail-fast guard and backfills early Phase 6 orders', () => {
    const patchSqlPath = path.resolve(
      process.cwd(),
      'prisma/sql/phase6-order-stock-patch.sql',
    );
    const sql = readFileSync(patchSqlPath, 'utf8');

    expect(sql).toContain("REGEXP_LIKE(order_no, '^SO[0-9]{12}$', 'c')");
    expect(sql).toContain("REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c')");
    expect(sql).toContain('@ambiguous_stock_orders <> 0');
    expect(sql).toContain('SET stock_deducted = 1, update_at = update_at');
  });

  it('backfills early Phase 6 (50c95d1) orders to stock_deducted=1 so post-upgrade cancel restores stock, while legacy orders stay 0', async () => {
    let stock = 100;
    const earlyOrderNo = generateOrderNo();
    const legacyOrderNo = 'SO000000000001';

    // 模拟 50c95d1 下单已扣减 3 件库存（100 -> 97），同时库中存在历史旧单（未扣库存）
    stock -= 3;
    expect(stock).toBe(97);

    const rows: SimulatedOrderRow[] = [
      {
        id: 1,
        order_no: legacyOrderNo,
        user_id: 2,
        address_id: 10,
        order_total_amount: '100.00',
        order_status: '1',
        order_status_code: 1,
        created_by: null,
        is_del: false,
        create_at: new Date('2024-01-01T00:00:00Z'),
        update_at: new Date('2024-01-01T00:00:00Z'),
      },
      {
        id: 2,
        order_no: earlyOrderNo,
        user_id: 2,
        address_id: 10,
        order_total_amount: '150.00',
        order_status: '0',
        order_status_code: 0,
        created_by: 2,
        is_del: false,
        create_at: new Date('2026-12-22T08:00:00Z'),
        update_at: null,
      },
    ];
    const details = [
      { order_id: 1, product_id: 1, product_count: 2, is_del: false },
      { order_id: 2, product_id: 1, product_count: 3, is_del: false },
    ];

    // 执行增量补丁分类与回填
    const summary = applyPhase6PatchRules(rows);
    expect(summary).toEqual({
      legacyCount: 1,
      earlyPhase6Count: 1,
      ambiguousCount: 0,
    });
    expect(rows[0].stock_deducted).toBe(0);
    expect(rows[1].stock_deducted).toBe(1);

    // 用当前真实 OrderRepository 执行取消
    const tx = {
      $queryRaw: vi.fn(
        async (_strings: TemplateStringsArray, orderNo: string) => {
          const found = rows.find((r) => r.order_no === orderNo && !r.is_del);
          return found ? [found] : [];
        },
      ),
      $executeRaw: vi.fn(async (strings: TemplateStringsArray, qty: number) => {
        if (strings.join('?').includes('SET stock = stock +')) {
          stock += qty;
          return 1;
        }
        return 0;
      }),
      order_info: {
        update: vi.fn(
          async ({
            where,
            data,
          }: {
            where: { id: number };
            data: { order_status: string };
          }) => {
            const target = rows.find((r) => r.id === where.id)!;
            target.order_status = data.order_status;
            target.order_status_code = Number(data.order_status);
            return target;
          },
        ),
        findFirst: vi.fn(async ({ where }: { where: { id: number } }) => {
          const target = rows.find((r) => r.id === where.id)!;
          return {
            ...target,
            stock_deducted: Boolean(target.stock_deducted),
            pay_at: null,
            ship_at: null,
            return_at: null,
            finish_at: null,
            cancel_at: new Date(),
            user_address: {
              id: 10,
              user_id: 2,
              receiver_name: '张三',
              receiver_phone: '13800138000',
              province: '广东省',
              city: '深圳市',
              area: '南山区',
              address_detail: '科技园路 1 号',
              is_del: false,
            },
            user_info: { id: 2, account: 'buyer01', nick_name: '张三' },
            order_detail_info: [],
          };
        }),
      },
      order_detail_info: {
        findMany: vi.fn(
          async ({ where }: { where: { order_id: number; is_del: boolean } }) =>
            details.filter(
              (d) => d.order_id === where.order_id && d.is_del === where.is_del,
            ),
        ),
      },
    };

    const repo = new OrderRepository({
      $transaction: vi.fn(async (cb: (client: typeof tx) => unknown) => cb(tx)),
    } as unknown as PrismaService);

    // 取消早期 Phase 6 新单：库存从 97 精确回补至 100
    const cancelledEarly = await repo.transitionOrder({
      orderNo: earlyOrderNo,
      action: 'cancel',
      actorUserId: 2,
      ownerUserId: 2,
    });
    expect(cancelledEarly.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(stock).toBe(100);

    // 取消历史旧单：库存保持 100，不得涨为 102
    const cancelledLegacy = await repo.transitionOrder({
      orderNo: legacyOrderNo,
      action: 'cancel',
      actorUserId: 2,
      ownerUserId: 2,
    });
    expect(cancelledLegacy.order_status_code).toBe(OrderStatus.CANCELLED);
    expect(stock).toBe(100);
  });

  it('blocks patch upgrade when orders have ambiguous stock-deduction provenance', () => {
    const ambiguousTriggerOrder: SimulatedOrderRow = {
      id: 99,
      order_no: generateOrderNo(),
      user_id: 2,
      address_id: 10,
      order_total_amount: '50.00',
      order_status: '0',
      order_status_code: 0,
      created_by: null, // Phase 1 后旧接口/触发器写入，无法确证是否扣过库存
      is_del: false,
      create_at: new Date('2026-12-20T00:00:00Z'),
      update_at: null,
    };

    expect(() => applyPhase6PatchRules([ambiguousTriggerOrder])).toThrow(
      'BLOCKED_BY_AMBIGUOUS_ORDERS',
    );
  });
});
