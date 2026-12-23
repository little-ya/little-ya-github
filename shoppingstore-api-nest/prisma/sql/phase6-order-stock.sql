-- ============================================================
-- phase6-order-stock.sql — Phase 6 订单与库存结构迁移（全新库/未应用 Phase 6 适用）
-- 目标库：shopping_store
-- 生成日期：2026-12-21（修订：2026-12-22 补充 stock_deducted 与非负金额约束）
-- 对应设计：docs/2026-12-21-order-design.md
--           docs/db-design/2026-12-10-structure-fixes.md
--
-- 内容：
--   1. product_info 新增 stock (INT NOT NULL DEFAULT 0) + CHECK (stock >= 0)
--   2. 存量商品一次性回填 stock = 100（显式 update_at = update_at 保护历史修改时间）
--   3. order_detail_info.product_count 改为 INT NOT NULL DEFAULT 1 + CHECK (product_count > 0)，并加 product_price >= 0 约束
--   4. order_info 新增 finish_at / cancel_at / stock_deducted (TINYINT(1) NOT NULL DEFAULT 0)，并加 order_total_amount >= 0 约束
--      （历史订单 stock_deducted 默认 0，表示未扣过库存，取消/退货不回补库存）
--
-- 若目标库已执行过早期 Phase 6（已有 stock / finish_at / cancel_at），请改用 prisma/sql/phase6-order-stock-patch.sql。
-- 执行前停止应用写入并备份 shopping_store（见 docs/database-recovery.md）。
-- 执行方式：
--   mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase6-order-stock.sql
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 0. 预检查：任何异常均在执行 DDL 前中止 ----------
SELECT COUNT(*) INTO @has_tables
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('product_info', 'order_detail_info', 'order_info');

SELECT COUNT(*) INTO @has_new_cols
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND ((TABLE_NAME = 'product_info' AND COLUMN_NAME = 'stock')
    OR (TABLE_NAME = 'order_info' AND COLUMN_NAME IN ('finish_at', 'cancel_at', 'stock_deducted')));

SELECT COUNT(*) INTO @has_new_checks
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND CONSTRAINT_TYPE = 'CHECK'
  AND ((TABLE_NAME = 'product_info' AND CONSTRAINT_NAME = 'chk_product_info_stock')
    OR (TABLE_NAME = 'order_detail_info' AND CONSTRAINT_NAME IN ('chk_order_detail_count', 'chk_order_detail_price'))
    OR (TABLE_NAME = 'order_info' AND CONSTRAINT_NAME = 'chk_order_info_total_amount'));

SELECT COUNT(*) INTO @product_count_is_varchar
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_detail_info'
  AND COLUMN_NAME = 'product_count'
  AND DATA_TYPE = 'varchar';

SELECT COUNT(*) INTO @invalid_product_count
FROM order_detail_info
WHERE product_count IS NULL
   OR NOT REGEXP_LIKE(product_count, '^[1-9][0-9]*$', 'c')
   OR CHAR_LENGTH(product_count) > 10
   OR (CASE
         WHEN REGEXP_LIKE(product_count, '^[1-9][0-9]*$', 'c') AND CHAR_LENGTH(product_count) <= 10
           THEN CAST(product_count AS UNSIGNED) > 2147483647
         ELSE 1
       END);

SELECT COUNT(*) INTO @invalid_order_status
FROM order_info
WHERE order_status IS NULL
   OR order_status COLLATE utf8mb4_bin NOT IN ('0', '1', '2', '3', '4', '5');

SELECT COUNT(*) INTO @negative_order_total_rows
FROM order_info
WHERE order_total_amount IS NULL OR order_total_amount < 0;

SELECT COUNT(*) INTO @negative_detail_price_rows
FROM order_detail_info
WHERE product_price IS NULL OR product_price < 0;

SELECT @has_tables AS has_tables,
       @has_new_cols AS has_new_cols,
       @has_new_checks AS has_new_checks,
       @product_count_is_varchar AS product_count_is_varchar,
       @invalid_product_count AS invalid_product_count,
       @invalid_order_status AS invalid_order_status,
       @negative_order_total_rows AS negative_order_total_rows,
       @negative_detail_price_rows AS negative_detail_price_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @has_tables <> 3
       OR @has_new_cols <> 0
       OR @has_new_checks <> 0
       OR @product_count_is_varchar <> 1
       OR @invalid_product_count <> 0
       OR @invalid_order_status <> 0
       OR @negative_order_total_rows <> 0
       OR @negative_detail_price_rows <> 0);

-- ---------- 1. product_info：新增库存列与非负约束 ----------
ALTER TABLE product_info
  ADD COLUMN stock INT NOT NULL DEFAULT 0 COMMENT '可售库存' AFTER product_price,
  ADD CONSTRAINT chk_product_info_stock CHECK (stock >= 0);

-- ---------- 2. product_info：存量商品一次性回填为 100（保护历史 update_at） ----------
UPDATE product_info
SET stock = 100, update_at = update_at;

-- ---------- 3. order_detail_info：购买数量改为正整数 INT + 单价非负约束 ----------
ALTER TABLE order_detail_info
  MODIFY COLUMN product_count INT NOT NULL DEFAULT 1 COMMENT '购买数量',
  ADD CONSTRAINT chk_order_detail_count CHECK (product_count > 0),
  ADD CONSTRAINT chk_order_detail_price CHECK (product_price >= 0);

-- ---------- 4. order_info：新增完成/取消时间、库存扣减标记与总金额非负约束 ----------
-- 不修改 order_status 列，避免触发 MySQL 3108（order_status_code 生成列依赖）；
-- 现有 STORED 生成列 CAST(order_status AS UNSIGNED) 自动支持 0..5；
-- 历史订单 stock_deducted 默认 0（未扣库存），避免取消/退货旧订单凭空增加库存。
ALTER TABLE order_info
  ADD COLUMN finish_at DATETIME NULL DEFAULT NULL COMMENT '完成时间' AFTER return_at,
  ADD COLUMN cancel_at DATETIME NULL DEFAULT NULL COMMENT '取消时间' AFTER finish_at,
  ADD COLUMN stock_deducted TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已扣减库存：0历史未扣 1已扣库存' AFTER cancel_at,
  ADD CONSTRAINT chk_order_info_total_amount CHECK (order_total_amount >= 0);

-- ---------- 完整迁移的回滚参考（仅限无待保留新数据时原地回滚） ----------
-- ALTER TABLE order_info
--   DROP CHECK chk_order_info_total_amount,
--   DROP COLUMN stock_deducted,
--   DROP COLUMN cancel_at,
--   DROP COLUMN finish_at;
--
-- ALTER TABLE order_detail_info
--   DROP CHECK chk_order_detail_price,
--   DROP CHECK chk_order_detail_count,
--   MODIFY COLUMN product_count VARCHAR(255) NOT NULL COMMENT '商品数量';
--
-- ALTER TABLE product_info
--   DROP CHECK chk_product_info_stock,
--   DROP COLUMN stock;
