-- ============================================================
-- phase1-safe.sql — Phase 1 结构迁移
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
-- 执行前停止 Express、Nest 和后台任务对该库的写入，并按 docs/database-recovery.md 做私有备份。
-- 使用 root 或权限足够的迁移账号（含外键与触发器权限）。nest_app 只有 DML 权限。
-- 适用于尚未应用 Phase 1 的旧库。任一步失败时保持停写，按恢复文档处理已提交的步骤。
--
-- 执行方式：
--   mysql --batch --skip-force -u root -p shopping_store < prisma/sql/phase1-safe.sql
-- 通过结构校验和旧式下单验证后才恢复写入，命令见恢复文档。MySQL DDL 会隐式提交。
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 0. 预检查：任何异常都必须在持久化 DDL 前中止 ----------
SET SESSION foreign_key_checks = 1;

SELECT COUNT(*) INTO @invalid_order_status
FROM order_info
WHERE order_status IS NULL OR CAST(order_status AS BINARY) NOT IN ('0', '1', '2', '3');

SELECT COUNT(*) INTO @orphan_admin_ids
FROM forget_admin_password AS reset_request
LEFT JOIN user_info AS admin ON admin.id = reset_request.admin_id
WHERE admin.id IS NULL;

SET @phase1_objects_present =
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_info'
     AND COLUMN_NAME IN ('order_status_code', 'pay_at', 'ship_at', 'return_at', 'order_no'))
  + (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND ((TABLE_NAME = 'permission_info' AND INDEX_NAME = 'idx_permission_parent')
         OR (TABLE_NAME = 'order_info' AND INDEX_NAME IN ('idx_order_info_status_code', 'uk_order_info_order_no'))
         OR (TABLE_NAME = 'forget_admin_password' AND INDEX_NAME = 'fk_forget_admin_password_admin')))
  + (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'fk_forget_admin_password_admin')
  + (SELECT COUNT(*) FROM information_schema.TRIGGERS
     WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME = 'trg_order_info_order_no_bi');

SELECT @invalid_order_status AS invalid_order_status,
       @orphan_admin_ids AS orphan_admin_ids,
       @phase1_objects_present AS phase1_objects_present;

-- 前面的计数说明原因；有异常时标量子查询返回两行，batch 客户端以错误退出。
DO (SELECT 1 UNION ALL SELECT 1
    WHERE @invalid_order_status + @orphan_admin_ids + @phase1_objects_present <> 0);

-- ---------- 1. permission_info：树形查询索引 ----------
-- 根节点仍用 parent_id = 0；自引用外键等旧后端退役后再评估
CREATE INDEX idx_permission_parent ON permission_info (parent_id);

-- ---------- 2. forget_admin_password：补外键 ----------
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

-- 5.2 先为旧后端安装触发器；创建失败时列仍可空，唯一约束尚未生效。
CREATE TRIGGER trg_order_info_order_no_bi
BEFORE INSERT ON order_info
FOR EACH ROW
SET NEW.order_no = IF(
  NEW.order_no IS NULL OR NEW.order_no = '',
  CONCAT('SO', REPLACE(UUID(), '-', '')),
  NEW.order_no
);

-- 5.3 回填历史订单：SO + 12 位 id，确定性且唯一。
UPDATE order_info
SET order_no = CONCAT('SO', LPAD(id, 12, '0'))
WHERE order_no IS NULL OR order_no = '';

-- 5.4 收紧为 NOT NULL 并加唯一索引。
ALTER TABLE order_info
  MODIFY COLUMN order_no VARCHAR(40) NOT NULL DEFAULT '' COMMENT '对外订单号',
  ADD UNIQUE KEY uk_order_info_order_no (order_no);

-- 完成后运行 phase1-verify.sql 和 phase1-verify-order-insert.sql，再恢复写入。

-- ---------- 完整迁移的回滚参考 ----------
-- 部分迁移只撤销实际存在的对象；操作前保持停写并确认备份，详见 docs/database-recovery.md。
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
