-- Phase 5 搜索与高频筛选索引校验（核对索引名、索引类型、列顺序及 ngram 解析器实效）。只读。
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

-- 核对 ngram_token_size = 2，并用连续中文商品名的词中 2 字子串验证解析器确为 WITH PARSER ngram
-- （information_schema.STATISTICS 无法区分普通 FULLTEXT 与 ngram FULLTEXT；
--   普通 FULLTEXT 按空白分词且默认最小词长 3，无法命中无空白词中的 2 字子串。）
SELECT @@ngram_token_size INTO @ngram_token_size;

SET @probe_id := NULL;
SET @probe_bigram := NULL;
SELECT id, SUBSTRING(REGEXP_SUBSTR(product_name, '\\p{Han}{4,}'), 2, 2)
  INTO @probe_id, @probe_bigram
FROM product_info
WHERE product_name REGEXP '\\p{Han}{4,}'
ORDER BY id ASC
LIMIT 1;

SELECT COUNT(*) INTO @ngram_probe_ok
FROM product_info
WHERE id = @probe_id
  AND @probe_bigram IS NOT NULL
  AND MATCH(product_name, product_detail, product_size)
      AGAINST(CONCAT('+"', @probe_bigram, '"') IN BOOLEAN MODE);

SELECT COUNT(*) INTO @product_rows FROM product_info;
SELECT COUNT(*) INTO @user_rows FROM user_info;

SELECT @product_btree_ok AS product_btree_ok,
       @product_fulltext_ok AS product_fulltext_ok,
       @ngram_token_size AS ngram_token_size,
       @probe_id AS ngram_probe_id,
       @probe_bigram AS ngram_probe_bigram,
       @ngram_probe_ok AS ngram_probe_ok,
       @user_btree_ok AS user_btree_ok,
       @product_rows AS product_rows,
       @user_rows AS user_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @product_btree_ok <> 3
       OR @product_fulltext_ok <> 1
       OR @ngram_token_size <> 2
       OR @ngram_probe_ok <> 1
       OR @user_btree_ok <> 2
       OR @product_rows = 0
       OR @user_rows = 0);
