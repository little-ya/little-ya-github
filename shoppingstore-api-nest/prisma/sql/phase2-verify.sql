-- Phase 2 时间/软删除/审计校验。只读；使用能查看表、列和触发器的迁移账号。
-- 结构或回填不一致时脚本会中止（DO 子查询返回多行报错）。
-- mysql --batch -u root -p shopping_store < prisma/sql/phase2-verify.sql

USE shopping_store;

-- 1. 第二批列：18 张表 × 4 列，预期 72
SELECT COUNT(*) INTO @phase2_columns
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND COLUMN_NAME IN ('deleted_at', 'created_by', 'updated_by', 'deleted_by')
  AND DATA_TYPE IN ('datetime', 'int');

-- 2. 时间字段自动更新：17 张 update_at + 1 张 update_time，预期 18
SELECT COUNT(*) INTO @on_update_columns
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND ((COLUMN_NAME = 'update_at' AND EXTRA LIKE '%on update CURRENT_TIMESTAMP%')
    OR (COLUMN_NAME = 'update_time' AND EXTRA LIKE '%on update CURRENT_TIMESTAMP%'));

-- 3. 触发器：18 张表 × 2，预期 36
SELECT COUNT(*) INTO @deleted_triggers
FROM information_schema.TRIGGERS
WHERE TRIGGER_SCHEMA = DATABASE()
  AND (TRIGGER_NAME LIKE 'trg\_%\_deleted\_bi' OR TRIGGER_NAME LIKE 'trg\_%\_deleted\_bu');

-- 4. 回填遗漏 deleted_at 的行数，预期 0
SELECT SUM(is_del = 1 AND deleted_at IS NULL) INTO @missing_deleted_at FROM (
  SELECT is_del, deleted_at FROM category_info UNION ALL
  SELECT is_del, deleted_at FROM comment_info UNION ALL
  SELECT is_del, deleted_at FROM order_detail_info UNION ALL
  SELECT is_del, deleted_at FROM order_info UNION ALL
  SELECT is_del, deleted_at FROM permission_info UNION ALL
  SELECT is_del, deleted_at FROM photo_info UNION ALL
  SELECT is_del, deleted_at FROM post_img_info UNION ALL
  SELECT is_del, deleted_at FROM post_info UNION ALL
  SELECT is_del, deleted_at FROM product_classfication UNION ALL
  SELECT is_del, deleted_at FROM product_comment UNION ALL
  SELECT is_del, deleted_at FROM product_info UNION ALL
  SELECT is_del, deleted_at FROM role_info UNION ALL
  SELECT is_del, deleted_at FROM role_permission_info UNION ALL
  SELECT is_del, deleted_at FROM shopping_car UNION ALL
  SELECT is_del, deleted_at FROM user_address UNION ALL
  SELECT is_del, deleted_at FROM user_info UNION ALL
  SELECT is_del, deleted_at FROM user_role_info UNION ALL
  SELECT is_del, deleted_at FROM forget_admin_password
) AS all_rows;

-- 5. 未删除却带 deleted_at 的行数，预期 0
SELECT SUM(is_del = 0 AND deleted_at IS NOT NULL) INTO @unexpected_deleted_at FROM (
  SELECT is_del, deleted_at FROM category_info UNION ALL
  SELECT is_del, deleted_at FROM comment_info UNION ALL
  SELECT is_del, deleted_at FROM order_detail_info UNION ALL
  SELECT is_del, deleted_at FROM order_info UNION ALL
  SELECT is_del, deleted_at FROM permission_info UNION ALL
  SELECT is_del, deleted_at FROM photo_info UNION ALL
  SELECT is_del, deleted_at FROM post_img_info UNION ALL
  SELECT is_del, deleted_at FROM post_info UNION ALL
  SELECT is_del, deleted_at FROM product_classfication UNION ALL
  SELECT is_del, deleted_at FROM product_comment UNION ALL
  SELECT is_del, deleted_at FROM product_info UNION ALL
  SELECT is_del, deleted_at FROM role_info UNION ALL
  SELECT is_del, deleted_at FROM role_permission_info UNION ALL
  SELECT is_del, deleted_at FROM shopping_car UNION ALL
  SELECT is_del, deleted_at FROM user_address UNION ALL
  SELECT is_del, deleted_at FROM user_info UNION ALL
  SELECT is_del, deleted_at FROM user_role_info UNION ALL
  SELECT is_del, deleted_at FROM forget_admin_password
) AS all_rows;

-- 6. 审计字段不应有历史猜测值，预期 0
SELECT SUM(created_by IS NOT NULL OR updated_by IS NOT NULL OR deleted_by IS NOT NULL) INTO @audit_filled_rows FROM (
  SELECT created_by, updated_by, deleted_by FROM category_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM comment_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM order_detail_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM order_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM permission_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM photo_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM post_img_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM post_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM product_classfication UNION ALL
  SELECT created_by, updated_by, deleted_by FROM product_comment UNION ALL
  SELECT created_by, updated_by, deleted_by FROM product_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM role_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM role_permission_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM shopping_car UNION ALL
  SELECT created_by, updated_by, deleted_by FROM user_address UNION ALL
  SELECT created_by, updated_by, deleted_by FROM user_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM user_role_info UNION ALL
  SELECT created_by, updated_by, deleted_by FROM forget_admin_password
) AS all_rows;

SELECT @phase2_columns AS phase2_columns, @on_update_columns AS on_update_columns,
       @deleted_triggers AS deleted_triggers, @missing_deleted_at AS missing_deleted_at,
       @unexpected_deleted_at AS unexpected_deleted_at, @audit_filled_rows AS audit_filled_rows;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @phase2_columns <> 72 OR @on_update_columns <> 18
       OR @deleted_triggers <> 36
       OR @missing_deleted_at <> 0 OR @unexpected_deleted_at <> 0
       OR @audit_filled_rows <> 0);
