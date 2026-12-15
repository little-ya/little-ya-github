-- Phase 4 商品模块：为 product_classfication 新增 parent_id（自引用外键与索引）与 sort 列，支持多级商品分类树。
-- 新增列均带安全默认值（parent_id 默认 NULL，sort 默认 0），不修改现有行数据，不会触发 update_at 刷新。
-- 执行前请先备份 shopping_store（见 docs/database-recovery.md）。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase4-product-classification-tree.sql

USE shopping_store;

-- 预检查：确认 product_classfication 存在且 parent_id、sort 均尚未存在
SELECT COUNT(*) INTO @has_table
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication';

SELECT COUNT(*) INTO @has_new_cols
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'product_classfication'
  AND COLUMN_NAME IN ('parent_id', 'sort');

DO (SELECT 1 UNION ALL SELECT 1 WHERE @has_table <> 1 OR @has_new_cols <> 0);

ALTER TABLE product_classfication
  ADD COLUMN parent_id INT NULL DEFAULT NULL COMMENT '父分类 id，NULL 表示顶级分类' AFTER product_type,
  ADD COLUMN sort INT NOT NULL DEFAULT 0 COMMENT '同级排序（升序）' AFTER parent_id,
  ADD KEY idx_product_classfication_parent (parent_id),
  ADD CONSTRAINT fk_product_classfication_parent
    FOREIGN KEY (parent_id) REFERENCES product_classfication (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT;
