-- Phase 6 订单与库存结构校验。只读。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase6-order-stock-verify.sql

USE shopping_store;

SELECT COUNT(*) INTO @stock_col_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_info'
  AND COLUMN_NAME = 'stock'
  AND DATA_TYPE = 'int'
  AND IS_NULLABLE = 'NO'
  AND COLUMN_DEFAULT = '0';

SELECT COUNT(*) INTO @stock_chk_ok
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_info'
  AND CONSTRAINT_NAME = 'chk_product_info_stock'
  AND CONSTRAINT_TYPE = 'CHECK';

SELECT COUNT(*) INTO @count_col_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_detail_info'
  AND COLUMN_NAME = 'product_count'
  AND DATA_TYPE = 'int'
  AND IS_NULLABLE = 'NO'
  AND COLUMN_DEFAULT = '1';

SELECT COUNT(*) INTO @count_chk_ok
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_detail_info'
  AND CONSTRAINT_NAME = 'chk_order_detail_count'
  AND CONSTRAINT_TYPE = 'CHECK';

SELECT COUNT(*) INTO @detail_price_chk_ok
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_detail_info'
  AND CONSTRAINT_NAME = 'chk_order_detail_price'
  AND CONSTRAINT_TYPE = 'CHECK';

SELECT COUNT(*) INTO @finish_at_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'finish_at'
  AND DATA_TYPE = 'datetime'
  AND IS_NULLABLE = 'YES';

SELECT COUNT(*) INTO @cancel_at_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'cancel_at'
  AND DATA_TYPE = 'datetime'
  AND IS_NULLABLE = 'YES';

SELECT COUNT(*) INTO @stock_deducted_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'stock_deducted'
  AND DATA_TYPE = 'tinyint'
  AND IS_NULLABLE = 'NO'
  AND COLUMN_DEFAULT = '0';

SELECT COUNT(*) INTO @order_amount_chk_ok
FROM information_schema.TABLE_CONSTRAINTS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'order_info'
  AND CONSTRAINT_NAME = 'chk_order_info_total_amount'
  AND CONSTRAINT_TYPE = 'CHECK';

SELECT COUNT(*) INTO @negative_stock_rows FROM product_info WHERE stock < 0;
SELECT COUNT(*) INTO @non_positive_count_rows FROM order_detail_info WHERE product_count <= 0;
SELECT COUNT(*) INTO @negative_order_total_rows FROM order_info WHERE order_total_amount < 0;
SELECT COUNT(*) INTO @negative_detail_price_rows FROM order_detail_info WHERE product_price < 0;

SELECT COUNT(*), MIN(stock), MAX(stock)
  INTO @product_rows, @min_stock, @max_stock
FROM product_info;

SELECT COUNT(*) INTO @detail_rows FROM order_detail_info;
SELECT COUNT(*) INTO @order_rows FROM order_info;

SELECT @stock_col_ok AS stock_col_ok,
       @stock_chk_ok AS stock_chk_ok,
       @count_col_ok AS count_col_ok,
       @count_chk_ok AS count_chk_ok,
       @detail_price_chk_ok AS detail_price_chk_ok,
       @finish_at_ok AS finish_at_ok,
       @cancel_at_ok AS cancel_at_ok,
       @stock_deducted_ok AS stock_deducted_ok,
       @order_amount_chk_ok AS order_amount_chk_ok,
       @negative_stock_rows AS negative_stock_rows,
       @non_positive_count_rows AS non_positive_count_rows,
       @negative_order_total_rows AS negative_order_total_rows,
       @negative_detail_price_rows AS negative_detail_price_rows,
       @product_rows AS product_rows,
       @min_stock AS min_stock,
       @max_stock AS max_stock,
       @detail_rows AS detail_rows,
       @order_rows AS order_rows;

SELECT order_status, order_status_code, stock_deducted, COUNT(*) AS order_count
FROM order_info
GROUP BY order_status, order_status_code, stock_deducted
ORDER BY order_status_code, stock_deducted;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @stock_col_ok <> 1
       OR @stock_chk_ok <> 1
       OR @count_col_ok <> 1
       OR @count_chk_ok <> 1
       OR @detail_price_chk_ok <> 1
       OR @finish_at_ok <> 1
       OR @cancel_at_ok <> 1
       OR @stock_deducted_ok <> 1
       OR @order_amount_chk_ok <> 1
       OR @negative_stock_rows <> 0
       OR @non_positive_count_rows <> 0
       OR @negative_order_total_rows <> 0
       OR @negative_detail_price_rows <> 0
       OR @product_rows = 0
       OR @detail_rows = 0
       OR @order_rows = 0);
