-- ============================================================
-- phase6-order-stock-patch.sql — Phase 6 增量补丁（适用于已执行早期 Phase 6 的库）
-- 目标库：shopping_store
-- 生成日期：2026-12-22
--
-- 内容：
--   1. 预检查：核对全部存量订单来源，仅允许两类可确证来源直接升级：
--        - 历史未扣库存旧单：created_by IS NULL 且 order_no 匹配 ^SO[0-9]{12}$  -> stock_deducted = 0
--        - 早期 Phase 6 新单：created_by = user_id 且 order_no 匹配 ^SO[0-9a-f]{32}$ -> stock_deducted = 1
--      若存在无法确证是否扣过库存的订单（@ambiguous_stock_orders > 0），预检查直接中止阻止升级。
--   2. order_info 新增 stock_deducted (TINYINT(1) NOT NULL DEFAULT 0) 并对早期 Phase 6 新单精确回填为 1（保护 update_at）
--   3. 预检查并补充 order_info.order_total_amount >= 0 与 order_detail_info.product_price >= 0 约束
--
-- 执行方式：
--   mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase6-order-stock-patch.sql
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 0. 预检查：确认基础 Phase 6 列已存在、补丁对象未存在、无负金额且无来源不明订单 ----------
SELECT COUNT(*) INTO @base_phase6_ready
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND ((TABLE_NAME = 'product_info' AND COLUMN_NAME = 'stock')
    OR (TABLE_NAME = 'order_info' AND COLUMN_NAME IN ('finish_at', 'cancel_at')));

SELECT COUNT(*) INTO @patch_cols_present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'stock_deducted';

SELECT COUNT(*) INTO @patch_checks_present
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND CONSTRAINT_TYPE = 'CHECK'
  AND ((TABLE_NAME = 'order_info' AND CONSTRAINT_NAME = 'chk_order_info_total_amount')
    OR (TABLE_NAME = 'order_detail_info' AND CONSTRAINT_NAME = 'chk_order_detail_price'));

SELECT COUNT(*) INTO @negative_order_total_rows
FROM order_info
WHERE order_total_amount IS NULL OR order_total_amount < 0;

SELECT COUNT(*) INTO @negative_detail_price_rows
FROM order_detail_info
WHERE product_price IS NULL OR product_price < 0;

-- 按来源分类盘点：历史未扣库存旧单 vs 早期 Phase 6 已扣库存新单 vs 来源无法确认的订单
SELECT COUNT(*) INTO @legacy_unstocked_orders
FROM order_info
WHERE created_by IS NULL
  AND REGEXP_LIKE(order_no, '^SO[0-9]{12}$', 'c');

SELECT COUNT(*) INTO @early_phase6_stocked_orders
FROM order_info
WHERE created_by IS NOT NULL
  AND created_by = user_id
  AND REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c');

SELECT COUNT(*) INTO @ambiguous_stock_orders
FROM order_info
WHERE NOT (
  (created_by IS NULL AND REGEXP_LIKE(order_no, '^SO[0-9]{12}$', 'c'))
  OR (created_by IS NOT NULL AND created_by = user_id AND REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c'))
);

SELECT @base_phase6_ready AS base_phase6_ready,
       @patch_cols_present AS patch_cols_present,
       @patch_checks_present AS patch_checks_present,
       @negative_order_total_rows AS negative_order_total_rows,
       @negative_detail_price_rows AS negative_detail_price_rows,
       @legacy_unstocked_orders AS legacy_unstocked_orders,
       @early_phase6_stocked_orders AS early_phase6_stocked_orders,
       @ambiguous_stock_orders AS ambiguous_stock_orders;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @base_phase6_ready <> 3
       OR @patch_cols_present <> 0
       OR @patch_checks_present <> 0
       OR @negative_order_total_rows <> 0
       OR @negative_detail_price_rows <> 0
       OR @ambiguous_stock_orders <> 0);

-- ---------- 1. order_info：新增 stock_deducted 与总金额非负约束 ----------
ALTER TABLE order_info
  ADD COLUMN stock_deducted TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已扣减库存：0历史未扣 1已扣库存' AFTER cancel_at,
  ADD CONSTRAINT chk_order_info_total_amount CHECK (order_total_amount >= 0);

-- ---------- 2. 精确回填早期 Phase 6 已扣库存订单（stock_deducted = 1，保护历史 update_at） ----------
UPDATE order_info
SET stock_deducted = 1, update_at = update_at
WHERE created_by IS NOT NULL
  AND created_by = user_id
  AND REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c');

-- ---------- 3. order_detail_info：新增单价非负约束 ----------
ALTER TABLE order_detail_info
  ADD CONSTRAINT chk_order_detail_price CHECK (product_price >= 0);
