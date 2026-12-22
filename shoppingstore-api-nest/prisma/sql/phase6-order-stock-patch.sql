-- ============================================================
-- phase6-order-stock-patch.sql — Phase 6 增量补丁（适用于已执行早期 Phase 6 的库）
-- 目标库：shopping_store
-- 生成日期：2026-12-22
--
-- 内容：
--   1. order_info 新增 stock_deducted (TINYINT(1) NOT NULL DEFAULT 0) 标记历史未扣库存订单
--   2. 预检查并补充 order_info.order_total_amount >= 0 与 order_detail_info.product_price >= 0 约束
--
-- 执行方式：
--   mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase6-order-stock-patch.sql
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 0. 预检查：确认基础 Phase 6 列已存在，补丁对象尚未存在且无负金额 ----------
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

SELECT @base_phase6_ready AS base_phase6_ready,
       @patch_cols_present AS patch_cols_present,
       @patch_checks_present AS patch_checks_present,
       @negative_order_total_rows AS negative_order_total_rows,
       @negative_detail_price_rows AS negative_detail_price_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @base_phase6_ready <> 3
       OR @patch_cols_present <> 0
       OR @patch_checks_present <> 0
       OR @negative_order_total_rows <> 0
       OR @negative_detail_price_rows <> 0);

-- ---------- 1. order_info：新增 stock_deducted 与总金额非负约束 ----------
ALTER TABLE order_info
  ADD COLUMN stock_deducted TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已扣减库存：0历史未扣 1已扣库存' AFTER cancel_at,
  ADD CONSTRAINT chk_order_info_total_amount CHECK (order_total_amount >= 0);

-- ---------- 2. order_detail_info：新增单价非负约束 ----------
ALTER TABLE order_detail_info
  ADD CONSTRAINT chk_order_detail_price CHECK (product_price >= 0);
