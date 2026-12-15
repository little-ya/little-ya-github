-- Phase 4 商品分类树列、索引与自引用外键校验。只读。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase4-product-classification-tree-verify.sql

USE shopping_store;

SELECT COUNT(*) INTO @parent_col_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication'
  AND COLUMN_NAME = 'parent_id'
  AND DATA_TYPE = 'int'
  AND IS_NULLABLE = 'YES'
  AND COLUMN_DEFAULT IS NULL;

SELECT COUNT(*) INTO @sort_col_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication'
  AND COLUMN_NAME = 'sort'
  AND DATA_TYPE = 'int'
  AND IS_NULLABLE = 'NO'
  AND COLUMN_DEFAULT = '0';

SELECT COUNT(*) INTO @parent_idx_ok
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication'
  AND INDEX_NAME = 'idx_product_classfication_parent'
  AND COLUMN_NAME = 'parent_id';

SELECT COUNT(*) INTO @parent_fk_ok
FROM information_schema.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication'
  AND CONSTRAINT_NAME = 'fk_product_classfication_parent'
  AND COLUMN_NAME = 'parent_id'
  AND REFERENCED_TABLE_NAME = 'product_classfication'
  AND REFERENCED_COLUMN_NAME = 'id';

SELECT COUNT(*) INTO @total_rows FROM product_classfication;
SELECT COUNT(*) INTO @active_rows FROM product_classfication WHERE is_del = 0;
SELECT COUNT(*) INTO @non_null_parent_rows FROM product_classfication WHERE parent_id IS NOT NULL;

SELECT @parent_col_ok AS parent_col_ok,
       @sort_col_ok AS sort_col_ok,
       @parent_idx_ok AS parent_idx_ok,
       @parent_fk_ok AS parent_fk_ok,
       @total_rows AS total_rows,
       @active_rows AS active_rows,
       @non_null_parent_rows AS non_null_parent_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @parent_col_ok <> 1
       OR @sort_col_ok <> 1
       OR @parent_idx_ok <> 1
       OR @parent_fk_ok <> 1
       OR @total_rows = 0);
