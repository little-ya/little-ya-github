-- ============================================================
-- phase2-time-audit.sql — 第二批：时间字段自动更新、软删除时间与审计字段
-- 目标库：shopping_store
-- 生成日期：2026-12-10
-- 对应设计：docs/db-design/2026-12-10-time-soft-delete-audit.md
--           docs/db-design/2026-12-10-frontend-integration.md
--
-- 内容：
--   1. 18 张表补 deleted_at / created_by / updated_by / deleted_by
--   2. 17 张表的 update_at 加 ON UPDATE CURRENT_TIMESTAMP
--      （forget_admin_password 列名是 update_time，只改属性）
--   3. 每张表 2 个触发器（BEFORE INSERT / BEFORE UPDATE）同步 is_del → deleted_at
--   4. 回填历史 is_del = 1 的 deleted_at
--
-- 执行前：
--   - 用 root 或具备 DDL / TRIGGER 权限的迁移账号；nest_app 只有 DML 权限
--   - 停止旧后端与应用写入，执行完再恢复（避免加列到建触发器之间漏写 deleted_at）
--   - 先按 docs/database-recovery.md 第 4 步保存独立的迁移前备份，记录导出的路径
--   - 本脚本假设目标列与触发器尚不存在；重复执行会在预检查中止
--   - 触发器为单语句写法，不需要 DELIMITER，CLI 和图形客户端都能直接执行
--   - 回填语句带 update_at = update_at 自赋值，避免 ON UPDATE 把历史最后修改时间刷成迁移时间
--     （2026-12-10 首轮执行版本漏了自赋值，822 行 update_at 被刷新；
--     已用 phase2-restore-update-at.sql 从备份恢复）
--
-- 执行方式：
--   mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase2-time-audit.sql
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 执行前检查（预期 0 / 0 / 0） ----------
-- 清单与下方 ALTER TABLE 一致。缺表或同名视图均视为缺少必需列。
WITH phase2_targets (table_name) AS (
  SELECT 'category_info' UNION ALL
  SELECT 'comment_info' UNION ALL
  SELECT 'order_detail_info' UNION ALL
  SELECT 'order_info' UNION ALL
  SELECT 'permission_info' UNION ALL
  SELECT 'photo_info' UNION ALL
  SELECT 'post_img_info' UNION ALL
  SELECT 'post_info' UNION ALL
  SELECT 'product_classfication' UNION ALL
  SELECT 'product_comment' UNION ALL
  SELECT 'product_info' UNION ALL
  SELECT 'role_info' UNION ALL
  SELECT 'role_permission_info' UNION ALL
  SELECT 'shopping_car' UNION ALL
  SELECT 'user_address' UNION ALL
  SELECT 'user_info' UNION ALL
  SELECT 'user_role_info' UNION ALL
  SELECT 'forget_admin_password'
),
phase2_table_checks AS (
  SELECT target.table_name,
         COUNT(CASE WHEN c.COLUMN_NAME IN (
           'is_del', 'create_at',
           IF(target.table_name = 'forget_admin_password', 'update_time', 'update_at')
         ) THEN 1 END) AS base_columns,
         COUNT(CASE WHEN c.COLUMN_NAME IN ('deleted_at', 'created_by', 'updated_by', 'deleted_by')
                    THEN 1 END) AS existing_phase2_columns
  FROM phase2_targets AS target
  LEFT JOIN information_schema.TABLES AS t
    ON t.TABLE_SCHEMA = 'shopping_store' AND t.TABLE_NAME = target.table_name
   AND t.TABLE_TYPE = 'BASE TABLE'
  LEFT JOIN information_schema.COLUMNS AS c
    ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
  GROUP BY target.table_name
)
SELECT SUM(existing_phase2_columns),
       SUM(base_columns <> 3),
       -- MySQL 的触发器名称在库内唯一，即使同名触发器建在其他表上也会冲突。
       (SELECT COUNT(*)
        FROM information_schema.TRIGGERS AS tr
        JOIN phase2_targets AS target ON tr.TRIGGER_NAME IN (
          CONCAT('trg_', target.table_name, '_deleted_bi'),
          CONCAT('trg_', target.table_name, '_deleted_bu')
        )
        WHERE tr.TRIGGER_SCHEMA = 'shopping_store')
INTO @phase2_column_exists, @phase2_tables_missing_base_columns, @phase2_trigger_exists
FROM phase2_table_checks;

SELECT @phase2_column_exists AS phase2_column_exists,
       @phase2_tables_missing_base_columns AS tables_missing_base_columns,
       @phase2_trigger_exists AS phase2_trigger_exists;

-- 任一预检查不满足时中止，避免在部分执行的库上继续加列
DO (SELECT 1 UNION ALL SELECT 1
    WHERE @phase2_column_exists <> 0
       OR @phase2_tables_missing_base_columns <> 0
       OR @phase2_trigger_exists <> 0);

-- 待回填行数，仅在预检查确认目标表和必需列都存在后统计
SELECT SUM(is_del = 1) AS rows_to_backfill FROM (
  SELECT is_del FROM category_info UNION ALL
  SELECT is_del FROM comment_info UNION ALL
  SELECT is_del FROM order_detail_info UNION ALL
  SELECT is_del FROM order_info UNION ALL
  SELECT is_del FROM permission_info UNION ALL
  SELECT is_del FROM photo_info UNION ALL
  SELECT is_del FROM post_img_info UNION ALL
  SELECT is_del FROM post_info UNION ALL
  SELECT is_del FROM product_classfication UNION ALL
  SELECT is_del FROM product_comment UNION ALL
  SELECT is_del FROM product_info UNION ALL
  SELECT is_del FROM role_info UNION ALL
  SELECT is_del FROM role_permission_info UNION ALL
  SELECT is_del FROM shopping_car UNION ALL
  SELECT is_del FROM user_address UNION ALL
  SELECT is_del FROM user_info UNION ALL
  SELECT is_del FROM user_role_info UNION ALL
  SELECT is_del FROM forget_admin_password
) AS all_rows;

-- ---------- 1. 加列 ----------
ALTER TABLE category_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE comment_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE order_detail_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE order_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE permission_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE photo_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE post_img_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE post_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE product_classfication
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE product_comment
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE product_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE role_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE role_permission_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE shopping_car
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE user_address
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE user_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

ALTER TABLE user_role_info
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

-- forget_admin_password 没有 update_at，沿用现有 update_time，只加 ON UPDATE
ALTER TABLE forget_admin_password
  MODIFY COLUMN update_time DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;

-- ---------- 2. 触发器：is_del → deleted_at ----------
-- is_del 仍是唯一事实来源；恢复（is_del = 0）时清空 deleted_at / deleted_by

-- category_info
DROP TRIGGER IF EXISTS trg_category_info_deleted_bi;
CREATE TRIGGER trg_category_info_deleted_bi
BEFORE INSERT ON category_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_category_info_deleted_bu;
CREATE TRIGGER trg_category_info_deleted_bu
BEFORE UPDATE ON category_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- comment_info
DROP TRIGGER IF EXISTS trg_comment_info_deleted_bi;
CREATE TRIGGER trg_comment_info_deleted_bi
BEFORE INSERT ON comment_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_comment_info_deleted_bu;
CREATE TRIGGER trg_comment_info_deleted_bu
BEFORE UPDATE ON comment_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- order_detail_info
DROP TRIGGER IF EXISTS trg_order_detail_info_deleted_bi;
CREATE TRIGGER trg_order_detail_info_deleted_bi
BEFORE INSERT ON order_detail_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_order_detail_info_deleted_bu;
CREATE TRIGGER trg_order_detail_info_deleted_bu
BEFORE UPDATE ON order_detail_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- order_info
DROP TRIGGER IF EXISTS trg_order_info_deleted_bi;
CREATE TRIGGER trg_order_info_deleted_bi
BEFORE INSERT ON order_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_order_info_deleted_bu;
CREATE TRIGGER trg_order_info_deleted_bu
BEFORE UPDATE ON order_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- permission_info
DROP TRIGGER IF EXISTS trg_permission_info_deleted_bi;
CREATE TRIGGER trg_permission_info_deleted_bi
BEFORE INSERT ON permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_permission_info_deleted_bu;
CREATE TRIGGER trg_permission_info_deleted_bu
BEFORE UPDATE ON permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- photo_info
DROP TRIGGER IF EXISTS trg_photo_info_deleted_bi;
CREATE TRIGGER trg_photo_info_deleted_bi
BEFORE INSERT ON photo_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_photo_info_deleted_bu;
CREATE TRIGGER trg_photo_info_deleted_bu
BEFORE UPDATE ON photo_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- post_img_info
DROP TRIGGER IF EXISTS trg_post_img_info_deleted_bi;
CREATE TRIGGER trg_post_img_info_deleted_bi
BEFORE INSERT ON post_img_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_post_img_info_deleted_bu;
CREATE TRIGGER trg_post_img_info_deleted_bu
BEFORE UPDATE ON post_img_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- post_info
DROP TRIGGER IF EXISTS trg_post_info_deleted_bi;
CREATE TRIGGER trg_post_info_deleted_bi
BEFORE INSERT ON post_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_post_info_deleted_bu;
CREATE TRIGGER trg_post_info_deleted_bu
BEFORE UPDATE ON post_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- product_classfication
DROP TRIGGER IF EXISTS trg_product_classfication_deleted_bi;
CREATE TRIGGER trg_product_classfication_deleted_bi
BEFORE INSERT ON product_classfication FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_product_classfication_deleted_bu;
CREATE TRIGGER trg_product_classfication_deleted_bu
BEFORE UPDATE ON product_classfication FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- product_comment
DROP TRIGGER IF EXISTS trg_product_comment_deleted_bi;
CREATE TRIGGER trg_product_comment_deleted_bi
BEFORE INSERT ON product_comment FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_product_comment_deleted_bu;
CREATE TRIGGER trg_product_comment_deleted_bu
BEFORE UPDATE ON product_comment FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- product_info
DROP TRIGGER IF EXISTS trg_product_info_deleted_bi;
CREATE TRIGGER trg_product_info_deleted_bi
BEFORE INSERT ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_product_info_deleted_bu;
CREATE TRIGGER trg_product_info_deleted_bu
BEFORE UPDATE ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- role_info
DROP TRIGGER IF EXISTS trg_role_info_deleted_bi;
CREATE TRIGGER trg_role_info_deleted_bi
BEFORE INSERT ON role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_role_info_deleted_bu;
CREATE TRIGGER trg_role_info_deleted_bu
BEFORE UPDATE ON role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- role_permission_info
DROP TRIGGER IF EXISTS trg_role_permission_info_deleted_bi;
CREATE TRIGGER trg_role_permission_info_deleted_bi
BEFORE INSERT ON role_permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_role_permission_info_deleted_bu;
CREATE TRIGGER trg_role_permission_info_deleted_bu
BEFORE UPDATE ON role_permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- shopping_car
DROP TRIGGER IF EXISTS trg_shopping_car_deleted_bi;
CREATE TRIGGER trg_shopping_car_deleted_bi
BEFORE INSERT ON shopping_car FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_shopping_car_deleted_bu;
CREATE TRIGGER trg_shopping_car_deleted_bu
BEFORE UPDATE ON shopping_car FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- user_address
DROP TRIGGER IF EXISTS trg_user_address_deleted_bi;
CREATE TRIGGER trg_user_address_deleted_bi
BEFORE INSERT ON user_address FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_user_address_deleted_bu;
CREATE TRIGGER trg_user_address_deleted_bu
BEFORE UPDATE ON user_address FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- user_info
DROP TRIGGER IF EXISTS trg_user_info_deleted_bi;
CREATE TRIGGER trg_user_info_deleted_bi
BEFORE INSERT ON user_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_user_info_deleted_bu;
CREATE TRIGGER trg_user_info_deleted_bu
BEFORE UPDATE ON user_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- user_role_info
DROP TRIGGER IF EXISTS trg_user_role_info_deleted_bi;
CREATE TRIGGER trg_user_role_info_deleted_bi
BEFORE INSERT ON user_role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_user_role_info_deleted_bu;
CREATE TRIGGER trg_user_role_info_deleted_bu
BEFORE UPDATE ON user_role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- forget_admin_password
DROP TRIGGER IF EXISTS trg_forget_admin_password_deleted_bi;
CREATE TRIGGER trg_forget_admin_password_deleted_bi
BEFORE INSERT ON forget_admin_password FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

DROP TRIGGER IF EXISTS trg_forget_admin_password_deleted_bu;
CREATE TRIGGER trg_forget_admin_password_deleted_bu
BEFORE UPDATE ON forget_admin_password FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

-- ---------- 3. 回填历史删除时间 ----------
-- 优先 update_at（旧代码删除时多数会写），其次 create_at，最后 NOW() 兜底
-- update_at 自赋值抑制 ON UPDATE，回填不改变历史最后修改时间
UPDATE category_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE comment_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE order_detail_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE order_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE permission_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE photo_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE post_img_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE post_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE product_classfication
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE product_comment
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE product_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE role_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE role_permission_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE shopping_car
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE user_address
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE user_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

UPDATE user_role_info
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;

-- forget_admin_password 用 update_time
UPDATE forget_admin_password
SET deleted_at = COALESCE(update_time, create_at, NOW()),
    update_time = update_time
WHERE is_del = 1 AND deleted_at IS NULL;

-- ---------- 4. 验证 ----------
-- 以下查询应与 phase2-verify.sql 的结论一致
SHOW CREATE TABLE order_info;
SHOW TRIGGERS;

SELECT SUM(is_del = 1 AND deleted_at IS NULL) AS missing_deleted_at,
       SUM(is_del = 0 AND deleted_at IS NOT NULL) AS unexpected_deleted_at
FROM (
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

-- ---------- 5. 回滚 ----------
-- 按表执行；先删触发器，再删列，最后还原 update_at 属性
-- DROP TRIGGER IF EXISTS trg_forget_admin_password_deleted_bi;
-- DROP TRIGGER IF EXISTS trg_forget_admin_password_deleted_bu;
-- ALTER TABLE forget_admin_password
--   MODIFY COLUMN update_time DATETIME NULL DEFAULT NULL,
--   DROP COLUMN deleted_by,
--   DROP COLUMN updated_by,
--   DROP COLUMN created_by,
--   DROP COLUMN deleted_at;
--
-- 其余 17 张表，T 替换为表名：
-- DROP TRIGGER IF EXISTS trg_T_deleted_bi;
-- DROP TRIGGER IF EXISTS trg_T_deleted_bu;
-- ALTER TABLE T
--   MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL,
--   DROP COLUMN deleted_by,
--   DROP COLUMN updated_by,
--   DROP COLUMN created_by,
--   DROP COLUMN deleted_at;
--
-- 说明：回填只写新增列，回滚后业务数据不受影响。
