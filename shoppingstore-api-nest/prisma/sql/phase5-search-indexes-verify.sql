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

-- 核对 ngram_token_size = 2，并从 3 个全文索引列中选取探针验证解析器确为 WITH PARSER ngram：
-- 1) 优先取 >= 3 个连续汉字的前 2 字（严格真前缀，例如“充电器”→“充电”）：任何 innodb_ft_min_token_size 下普通 FULLTEXT 均无法命中；
-- 2) 若全表仅有 2 字连续汉字（例如“手机”），当 @@innodb_ft_min_token_size >= 3 时退而使用该 2 字词探针（普通 FULLTEXT 会丢弃 < 3 字符词）。
SELECT @@ngram_token_size INTO @ngram_token_size;
SELECT @@innodb_ft_min_token_size INTO @ft_min_token_size;

SET @probe_id := NULL;
SET @probe_bigram := NULL;
SET @probe_kind := NULL;

SELECT id,
       CASE
         WHEN CONCAT_WS(' ', product_name, product_detail, product_size) REGEXP '\\p{Han}{3,}'
           THEN LEFT(REGEXP_SUBSTR(CONCAT_WS(' ', product_name, product_detail, product_size), '\\p{Han}{3,}'), 2)
         ELSE REGEXP_SUBSTR(CONCAT_WS(' ', product_name, product_detail, product_size), '\\p{Han}{2,}')
       END,
       CASE
         WHEN CONCAT_WS(' ', product_name, product_detail, product_size) REGEXP '\\p{Han}{3,}'
           THEN 'han3_prefix'
         ELSE 'han2_short'
       END
  INTO @probe_id, @probe_bigram, @probe_kind
FROM product_info
WHERE CONCAT_WS(' ', product_name, product_detail, product_size) REGEXP '\\p{Han}{3,}'
   OR (@ft_min_token_size >= 3
       AND CONCAT_WS(' ', product_name, product_detail, product_size) REGEXP '\\p{Han}{2,}')
ORDER BY (CONCAT_WS(' ', product_name, product_detail, product_size) REGEXP '\\p{Han}{3,}') DESC,
         id ASC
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
       @ft_min_token_size AS ft_min_token_size,
       @probe_id AS ngram_probe_id,
       @probe_kind AS ngram_probe_kind,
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
