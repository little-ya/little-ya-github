-- Phase 5 搜索与高频筛选索引：为 product_info 与 user_info 补充模糊搜索、全文检索与分页排序索引。
-- 纯新增索引，不修改任何表数据，不会触发 update_at 刷新，完全兼容现有应用代码。
-- 执行前请先备份 shopping_store（见 docs/database-recovery.md）。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase5-search-indexes.sql

USE shopping_store;

-- 预检查：确认目标表存在且待建的 6 个索引均尚未存在
SELECT COUNT(*) INTO @has_tables
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME IN ('product_info', 'user_info');

SELECT COUNT(DISTINCT CONCAT(TABLE_NAME, '.', INDEX_NAME)) INTO @existing_indexes
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND (
    (TABLE_NAME = 'product_info' AND INDEX_NAME IN (
      'idx_product_info_del_cls_price',
      'idx_product_info_del_create_at',
      'idx_product_info_name',
      'ft_product_info_search'
    ))
    OR
    (TABLE_NAME = 'user_info' AND INDEX_NAME IN (
      'idx_user_info_account_del',
      'idx_user_info_telephone'
    ))
  );

DO (SELECT 1 UNION ALL SELECT 1 WHERE @has_tables <> 2 OR @existing_indexes <> 0);

ALTER TABLE product_info
  ADD KEY idx_product_info_del_cls_price (is_del, classfication_id, product_price),
  ADD KEY idx_product_info_del_create_at (is_del, create_at, id),
  ADD KEY idx_product_info_name (product_name),
  ADD FULLTEXT KEY ft_product_info_search (product_name, product_detail, product_size) WITH PARSER ngram;

ALTER TABLE user_info
  ADD KEY idx_user_info_account_del (account, is_del),
  ADD KEY idx_user_info_telephone (telephone);
