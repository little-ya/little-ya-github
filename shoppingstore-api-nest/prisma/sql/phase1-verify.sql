-- Phase 1 结构和数据校验。只读；使用能查看表、外键和触发器的迁移账号。
-- 另用 phase1-verify-order-insert.sql 验证触发器能实际生成订单号。
-- mysql --batch --skip-force -u root -p shopping_store < prisma/sql/phase1-verify.sql

USE shopping_store;

SELECT COUNT(*) INTO @matching_columns
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_info'
  AND ((COLUMN_NAME = 'order_no' AND DATA_TYPE = 'varchar' AND CHARACTER_MAXIMUM_LENGTH = 40
        AND IS_NULLABLE = 'NO' AND COLUMN_DEFAULT = '')
    OR (COLUMN_NAME = 'order_status_code' AND DATA_TYPE = 'tinyint' AND EXTRA = 'STORED GENERATED')
    OR (COLUMN_NAME IN ('pay_at', 'ship_at', 'return_at') AND DATA_TYPE = 'datetime' AND IS_NULLABLE = 'YES'));

SELECT COUNT(*) INTO @matching_indexes
FROM (
  SELECT TABLE_NAME, INDEX_NAME
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND ((TABLE_NAME = 'permission_info' AND INDEX_NAME = 'idx_permission_parent')
      OR (TABLE_NAME = 'order_info' AND INDEX_NAME IN ('idx_order_info_status_code', 'uk_order_info_order_no'))
      OR (TABLE_NAME = 'forget_admin_password' AND INDEX_NAME = 'fk_forget_admin_password_admin'))
  GROUP BY TABLE_NAME, INDEX_NAME
  HAVING COUNT(*) = 1 AND SUM(CASE
    WHEN INDEX_NAME = 'idx_permission_parent' AND COLUMN_NAME = 'parent_id' THEN 1
    WHEN INDEX_NAME = 'idx_order_info_status_code' AND COLUMN_NAME = 'order_status_code' THEN 1
    WHEN INDEX_NAME = 'uk_order_info_order_no' AND COLUMN_NAME = 'order_no' AND NON_UNIQUE = 0 AND SUB_PART IS NULL THEN 1
    WHEN INDEX_NAME = 'fk_forget_admin_password_admin' AND COLUMN_NAME = 'admin_id' THEN 1
    ELSE 0 END) = 1
) AS expected_indexes;

SELECT COUNT(*) INTO @matching_foreign_key
FROM information_schema.KEY_COLUMN_USAGE
WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'forget_admin_password'
  AND CONSTRAINT_NAME = 'fk_forget_admin_password_admin' AND COLUMN_NAME = 'admin_id'
  AND REFERENCED_TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = 'user_info'
  AND REFERENCED_COLUMN_NAME = 'id';

SELECT COUNT(*) INTO @matching_trigger
FROM information_schema.TRIGGERS
WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = 'order_info'
  AND TRIGGER_NAME = 'trg_order_info_order_no_bi' AND ACTION_TIMING = 'BEFORE'
  AND EVENT_MANIPULATION = 'INSERT';

SELECT @matching_columns AS phase1_columns, @matching_indexes AS phase1_indexes,
       @matching_foreign_key AS phase1_foreign_key, @matching_trigger AS phase1_trigger;

-- 结构不完整时先中止，避免引用尚未创建的列。
DO (SELECT 1 UNION ALL SELECT 1
    WHERE @matching_columns <> 5 OR @matching_indexes <> 4
       OR @matching_foreign_key <> 1 OR @matching_trigger <> 1);

-- 兼容首次 Phase 1 迁移校验（0–3）与已应用 Phase 6 后的业务库恢复校验（0–5）
SELECT COUNT(*) INTO @invalid_orders
FROM order_info
WHERE order_no IS NULL OR order_no = ''
   OR order_status IS NULL OR order_status COLLATE utf8mb4_bin NOT IN ('0', '1', '2', '3', '4', '5')
   OR NOT (order_status_code <=> CAST(order_status AS UNSIGNED));

SELECT @invalid_orders AS invalid_orders;
DO (SELECT 1 UNION ALL SELECT 1 WHERE @invalid_orders <> 0);
