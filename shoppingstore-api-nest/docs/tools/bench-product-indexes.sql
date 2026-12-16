-- 10 万行商品表索引设计与 EXPLAIN / EXPLAIN ANALYZE 对比实验脚本
-- 完全运行在独立临时库 shopping_store_bench，不修改、不污染业务库 shopping_store，末尾自动清理临时库。
-- 执行方式：
--   mysql --protocol=SOCKET --table --skip-force -u root -p < docs/tools/bench-product-indexes.sql > /tmp/bench-product-indexes.txt

SELECT VERSION() AS mysql_version,
       @@ngram_token_size AS ngram_token_size,
       @@innodb_ft_min_token_size AS innodb_ft_min_token_size;

-- 安全前置校验：若本机已存在同名库 shopping_store_bench 则立即报错中止，绝不误删已有数据
SELECT COUNT(*) INTO @bench_db_exists
FROM information_schema.SCHEMATA
WHERE SCHEMA_NAME = 'shopping_store_bench';

DO (SELECT 1 UNION ALL SELECT 1 WHERE @bench_db_exists > 0);

CREATE DATABASE shopping_store_bench
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;
USE shopping_store_bench;

-- 1. 按当前 shopping_store.product_info 结构建表（初始仅有主键和 classfication_id 外键索引）
CREATE TABLE product_info (
  id               INT            NOT NULL AUTO_INCREMENT,
  product_name     VARCHAR(255)   NOT NULL,
  product_size     VARCHAR(255)   NOT NULL,
  product_price    DECIMAL(10, 2) NOT NULL,
  product_detail   VARCHAR(255)   NOT NULL,
  classfication_id INT            NOT NULL,
  create_at        DATETIME       NOT NULL,
  update_at        DATETIME       NULL DEFAULT NULL,
  is_del           TINYINT(1)     NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY classfication_id (classfication_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2. 用递归 CTE 一次性造 100,000 行模拟中文商品数据
--    - 每 500 行出现 1 条含“旗舰手机”+“卫星通信”的稀有商品（共 200 条，选择率 0.2%）
--    - 5% 软删率（is_del = 1），8 个分类均匀分布，价格分布在 19.90 ~ 9999.90
SET SESSION cte_max_recursion_depth = 100005;

INSERT INTO product_info (
  product_name,
  product_size,
  product_price,
  product_detail,
  classfication_id,
  create_at,
  is_del
)
WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 100000
)
SELECT
  CASE
    WHEN n MOD 500 = 0 THEN CONCAT('旗舰手机 Pro 第', n, '款')
    WHEN n MOD 5 = 1 THEN CONCAT('潮流纯棉卫衣 款号', n)
    WHEN n MOD 5 = 2 THEN CONCAT('轻便跑鞋 透气网面 第', n, '代')
    WHEN n MOD 5 = 3 THEN CONCAT('每日坚果零食礼盒 批次', n)
    WHEN n MOD 5 = 4 THEN CONCAT('蓝牙降噪耳机 型号', n)
    ELSE CONCAT('智能家电套装 编号', n)
  END AS product_name,
  CASE n MOD 4
    WHEN 0 THEN '256GB 曜石黑'
    WHEN 1 THEN 'L码 常规装'
    WHEN 2 THEN '500g 家庭装'
    ELSE '标准版'
  END AS product_size,
  ROUND(19.90 + ((n * 73) MOD 9980), 2) AS product_price,
  CASE
    WHEN n MOD 500 = 0 THEN CONCAT('支持卫星通信与钛金属机身，官方质保，编号', n)
    ELSE CONCAT('精选材质品质保障，支持七天无理由退换，商品说明', n)
  END AS product_detail,
  ((n - 1) MOD 8) + 1 AS classfication_id,
  DATE_ADD('2025-01-01 00:00:00', INTERVAL (n * 5) MINUTE) AS create_at,
  IF(n MOD 20 = 0, 1, 0) AS is_del
FROM seq;

ANALYZE TABLE product_info;

SELECT COUNT(*) AS total_rows,
       SUM(is_del = 0) AS active_rows,
       SUM(product_name LIKE '旗舰手机%') AS rare_prefix_rows
FROM product_info;

-- ============================================================
-- 3. 加索引前：EXPLAIN 与 EXPLAIN ANALYZE 基准测试
-- ============================================================
SELECT '=== BEFORE INDEXES ===' AS phase;

SELECT 'Q1_BEFORE: 双端模糊 LIKE %旗舰手机%' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '%旗舰手机%'
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '%旗舰手机%'
LIMIT 20;

SELECT 'Q2_BEFORE: 前缀模糊 LIKE 旗舰手机%' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '旗舰手机%'
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '旗舰手机%'
LIMIT 20;

SELECT 'Q3_BEFORE: 多列 OR 关键词 LIKE %卫星通信%' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0
  AND (product_name LIKE '%卫星通信%' OR product_detail LIKE '%卫星通信%' OR product_size LIKE '%卫星通信%')
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0
  AND (product_name LIKE '%卫星通信%' OR product_detail LIKE '%卫星通信%' OR product_size LIKE '%卫星通信%')
LIMIT 20;

SELECT 'Q4_BEFORE: 分类 + 价格区间 + 价格排序分页' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND classfication_id = 8 AND product_price BETWEEN 100 AND 500
ORDER BY product_price ASC, id DESC
LIMIT 10;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND classfication_id = 8 AND product_price BETWEEN 100 AND 500
ORDER BY product_price ASC, id DESC
LIMIT 10;

SELECT 'Q5_BEFORE: 最新商品按 create_at DESC 分页' AS query_case;
EXPLAIN
SELECT id, product_name, create_at
FROM product_info
WHERE is_del = 0
ORDER BY create_at DESC, id DESC
LIMIT 10;
EXPLAIN ANALYZE
SELECT id, product_name, create_at
FROM product_info
WHERE is_del = 0
ORDER BY create_at DESC, id DESC
LIMIT 10;

-- ============================================================
-- 4. 添加 Phase 5 设计的商品索引（联合索引 + 名称前缀索引 + ngram 全文索引）
-- ============================================================
ALTER TABLE product_info
  ADD KEY idx_product_info_del_cls_price (is_del, classfication_id, product_price),
  ADD KEY idx_product_info_del_create_at (is_del, create_at, id),
  ADD KEY idx_product_info_name (product_name),
  ADD FULLTEXT KEY ft_product_info_search (product_name, product_detail, product_size) WITH PARSER ngram;

ANALYZE TABLE product_info;

-- ============================================================
-- 5. 加索引后：EXPLAIN 与 EXPLAIN ANALYZE 对比测试
-- ============================================================
SELECT '=== AFTER INDEXES ===' AS phase;

SELECT 'Q1_AFTER_LIKE: 双端模糊 LIKE %旗舰手机%（验证 B+Tree 仍失效）' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '%旗舰手机%'
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '%旗舰手机%'
LIMIT 20;

SELECT 'Q2_AFTER_PREFIX: 前缀模糊 LIKE 旗舰手机%（命中 idx_product_info_name）' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '旗舰手机%'
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND product_name LIKE '旗舰手机%'
LIMIT 20;

SELECT 'Q3_AFTER_FULLTEXT: 多列关键词 MATCH...AGAINST ngram（命中 ft_product_info_search）' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0
  AND MATCH(product_name, product_detail, product_size) AGAINST('+卫星通信' IN BOOLEAN MODE)
LIMIT 20;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0
  AND MATCH(product_name, product_detail, product_size) AGAINST('+卫星通信' IN BOOLEAN MODE)
LIMIT 20;

SELECT 'Q4_AFTER: 分类 + 价格区间 + 价格排序分页（命中 idx_product_info_del_cls_price）' AS query_case;
EXPLAIN
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND classfication_id = 8 AND product_price BETWEEN 100 AND 500
ORDER BY product_price ASC, id DESC
LIMIT 10;
EXPLAIN ANALYZE
SELECT id, product_name, product_price
FROM product_info
WHERE is_del = 0 AND classfication_id = 8 AND product_price BETWEEN 100 AND 500
ORDER BY product_price ASC, id DESC
LIMIT 10;

SELECT 'Q5_AFTER: 最新商品按 create_at DESC 分页（命中 idx_product_info_del_create_at）' AS query_case;
EXPLAIN
SELECT id, product_name, create_at
FROM product_info
WHERE is_del = 0
ORDER BY create_at DESC, id DESC
LIMIT 10;
EXPLAIN ANALYZE
SELECT id, product_name, create_at
FROM product_info
WHERE is_del = 0
ORDER BY create_at DESC, id DESC
LIMIT 10;

-- 6. 清理临时实验库，确保本机零残留
DROP DATABASE IF EXISTS shopping_store_bench;
