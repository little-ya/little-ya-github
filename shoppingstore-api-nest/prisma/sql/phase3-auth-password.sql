-- Phase 3 认证模块：扩容 user_info.password 列以容纳 60 字符 bcrypt 哈希。
-- 仅放宽列宽，不修改行数据，不会触发 update_at 刷新。
-- 执行前请先备份 shopping_store（见 docs/database-recovery.md）。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase3-auth-password.sql

USE shopping_store;

-- 预检查：确认 user_info.password 存在且为 varchar
SELECT COUNT(*) INTO @has_password_col
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'user_info'
  AND COLUMN_NAME = 'password'
  AND DATA_TYPE = 'varchar';

DO (SELECT 1 UNION ALL SELECT 1 WHERE @has_password_col <> 1);

ALTER TABLE user_info
  MODIFY COLUMN password VARCHAR(255) NOT NULL
  COMMENT '密码哈希（bcrypt，兼容历史 MD5 惰性升级）';
