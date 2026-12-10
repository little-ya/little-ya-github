-- ============================================================
-- phase1-safe.sql — 第一批：低风险、零兼容影响的 DDL
-- 目标库：shopping_store
-- 生成日期：2026-12-10
-- 对应设计：docs/db-design/2026-12-10-foreign-keys.md
--           docs/db-design/2026-12-10-structure-fixes.md
--
-- 内容：
--   1. permission_info.parent_id 索引
--   2. forget_admin_password.admin_id 外键
--   3. order_info.order_status_code 生成列 + 索引
--   4. order_info 履约时间列（pay_at / ship_at / return_at）
--   5. order_info.order_no 加列 + 回填 + 唯一索引 + 触发器
--
-- 执行前：
--   - 使用 root 或具备 DDL 权限的迁移账号；nest_app 只有 DML 权限
--   - 先备份：
--     mysqldump -u root -p --single-transaction shopping_store \
--       > /tmp/shopping_store_backup_before_phase1.sql
--   - 本脚本假设相关对象尚不存在，只执行一次；重复执行会报 Duplicate 错误
--   - MySQL DDL 会隐式提交，不能整体回滚；回滚语句见文件末尾
--
-- 执行方式：
--   mysql -u root -p shopping_store < prisma/sql/phase1-safe.sql
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 执行前检查（预期全部为 0） ----------
SELECT COUNT(*) AS permission_index_exists
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = 'shopping_store'
  AND TABLE_NAME = 'permission_info'
  AND INDEX_NAME = 'idx_permission_parent';

-- order_status_code 生成列依赖值域；执行前必须确认返回 0，否则先修数据再执行
-- （本次执行前已确认 72 行全部为 '0'–'3'）
-- SELECT COUNT(*) AS invalid_order_status
-- FROM order_info
-- WHERE order_status NOT IN ('0', '1', '2', '3');

SELECT COUNT(*) AS admin_fk_exists
FROM information_schema.TABLE_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = 'shopping_store'
  AND TABLE_NAME = 'forget_admin_password'
  AND CONSTRAINT_NAME = 'fk_forget_admin_password_admin';

SELECT COUNT(*) AS status_code_exists
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'shopping_store'
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'order_status_code';

SELECT COUNT(*) AS order_no_exists
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = 'shopping_store'
  AND TABLE_NAME = 'order_info'
  AND COLUMN_NAME = 'order_no';

-- ---------- 1. permission_info：树形查询索引 ----------
-- 根节点仍用 parent_id = 0；自引用外键等旧后端退役后再评估
CREATE INDEX idx_permission_parent ON permission_info (parent_id);

-- ---------- 2. forget_admin_password：补外键（表当前为空） ----------
ALTER TABLE forget_admin_password
  ADD CONSTRAINT fk_forget_admin_password_admin
  FOREIGN KEY (admin_id) REFERENCES user_info (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------- 3. order_info：订单状态码生成列 ----------
-- 旧 varchar 仍是写入源，生成列只读，前端和旧后端零改动
ALTER TABLE order_info
  ADD COLUMN order_status_code TINYINT
    GENERATED ALWAYS AS (CAST(order_status AS UNSIGNED)) STORED
    COMMENT '订单状态码：0 待付款 1 待发货 2 已发货 3 退货'
    AFTER order_status,
  ADD INDEX idx_order_info_status_code (order_status_code);

-- ---------- 4. order_info：履约时间 ----------
ALTER TABLE order_info
  ADD COLUMN pay_at DATETIME NULL COMMENT '支付时间' AFTER order_status_code,
  ADD COLUMN ship_at DATETIME NULL COMMENT '发货时间' AFTER pay_at,
  ADD COLUMN return_at DATETIME NULL COMMENT '退货时间' AFTER ship_at;

-- ---------- 5. order_info：对外订单号 ----------
-- 5.1 先允许 NULL，便于回填
ALTER TABLE order_info
  ADD COLUMN order_no VARCHAR(40) NULL COMMENT '对外订单号' AFTER id;

-- 5.2 回填历史订单：SO + 12 位 id，确定性且唯一
UPDATE order_info
SET order_no = CONCAT('SO', LPAD(id, 12, '0'))
WHERE order_no IS NULL;

-- 5.3 收紧为 NOT NULL 并加唯一索引
ALTER TABLE order_info
  MODIFY COLUMN order_no VARCHAR(40) NOT NULL DEFAULT '' COMMENT '对外订单号',
  ADD UNIQUE KEY uk_order_info_order_no (order_no);

-- 5.4 旧后端插入不带 order_no，用触发器兜底
-- 单语句触发器，不需要 DELIMITER，CLI 和图形客户端都能直接执行
DROP TRIGGER IF EXISTS trg_order_info_order_no_bi;
CREATE TRIGGER trg_order_info_order_no_bi
BEFORE INSERT ON order_info
FOR EACH ROW
SET NEW.order_no = IF(
  NEW.order_no IS NULL OR NEW.order_no = '',
  CONCAT('SO', REPLACE(UUID(), '-', '')),
  NEW.order_no
);

-- ---------- 6. 验证 ----------
SHOW CREATE TABLE permission_info;
SHOW CREATE TABLE forget_admin_password;
SHOW CREATE TABLE order_info;

SELECT id, order_no, order_status, order_status_code, pay_at, ship_at, return_at
FROM order_info
ORDER BY id
LIMIT 5;

-- 触发器验证（事务内插入一条再回滚；会消耗一个自增 id）
-- START TRANSACTION;
-- INSERT INTO order_info (user_id, address_id, order_total_amount, order_status, create_at)
-- SELECT user_id, address_id, 0.01, '0', NOW() FROM order_info LIMIT 1;
-- SELECT order_no, order_status_code FROM order_info ORDER BY id DESC LIMIT 1;
-- ROLLBACK;

-- ---------- 7. 回滚 ----------
-- DROP TRIGGER IF EXISTS trg_order_info_order_no_bi;
--
-- ALTER TABLE order_info
--   DROP INDEX uk_order_info_order_no,
--   DROP COLUMN order_no,
--   DROP COLUMN return_at,
--   DROP COLUMN ship_at,
--   DROP COLUMN pay_at,
--   DROP INDEX idx_order_info_status_code,
--   DROP COLUMN order_status_code;
--
-- ALTER TABLE forget_admin_password
--   DROP FOREIGN KEY fk_forget_admin_password_admin;
-- -- InnoDB 建外键时自动建的索引不会随外键删除，需单独删除
-- ALTER TABLE forget_admin_password
--   DROP INDEX fk_forget_admin_password_admin;
--
-- DROP INDEX idx_permission_parent ON permission_info;
--
-- 说明：order_no 的回填数据随列删除，不残留业务数据；资金/库存等业务列不在本批。
