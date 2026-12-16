-- Phase 5 搜索与高频筛选索引校验（核对索引名、索引类型与列顺序）。只读。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase5-search-indexes-verify.sql

USE shopping_store;

SELECT COUNT(*) INTO @product_btree_ok
FROM (
  SELECT INDEX_NAME,
         GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS cols
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'product_info'
    AND INDEX_TYPE = 'BTREE'
    AND INDEX_NAME IN (
      'idx_product_info_del_cls_price',
      'idx_product_info_del_create_at',
      'idx_product_info_name'
    )
  GROUP BY INDEX_NAME
) idx
WHERE (idx.INDEX_NAME = 'idx_product_info_del_cls_price'
       AND idx.cols = 'is_del,classfication_id,product_price')
   OR (idx.INDEX_NAME = 'idx_product_info_del_create_at'
       AND idx.cols = 'is_del,create_at,id')
   OR (idx.INDEX_NAME = 'idx_product_info_name'
       AND idx.cols = 'product_name');

SELECT COUNT(*) INTO @product_fulltext_ok
FROM (
  SELECT INDEX_NAME,
         GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS cols
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'product_info'
    AND INDEX_TYPE = 'FULLTEXT'
    AND INDEX_NAME = 'ft_product_info_search'
  GROUP BY INDEX_NAME
) idx
WHERE idx.cols = 'product_name,product_detail,product_size';

SELECT COUNT(*) INTO @user_btree_ok
FROM (
  SELECT INDEX_NAME,
         GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS cols
  FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'user_info'
    AND INDEX_TYPE = 'BTREE'
    AND INDEX_NAME IN (
      'idx_user_info_account_del',
      'idx_user_info_telephone'
    )
  GROUP BY INDEX_NAME
) idx
WHERE (idx.INDEX_NAME = 'idx_user_info_account_del'
       AND idx.cols = 'account,is_del')
   OR (idx.INDEX_NAME = 'idx_user_info_telephone'
       AND idx.cols = 'telephone');

SELECT COUNT(*) INTO @product_rows FROM product_info;
SELECT COUNT(*) INTO @user_rows FROM user_info;

SELECT @product_btree_ok AS product_btree_ok,
       @product_fulltext_ok AS product_fulltext_ok,
       @user_btree_ok AS user_btree_ok,
       @product_rows AS product_rows,
       @user_rows AS user_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @product_btree_ok <> 3
       OR @product_fulltext_ok <> 1
       OR @user_btree_ok <> 2
       OR @product_rows = 0
       OR @user_rows = 0);
