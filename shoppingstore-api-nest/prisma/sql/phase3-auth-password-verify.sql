-- Phase 3 认证模块密码列校验。只读。
-- mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store < prisma/sql/phase3-auth-password-verify.sql

USE shopping_store;

SELECT COUNT(*) INTO @password_col_ok
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
  AND TABLE_NAME = 'user_info'
  AND COLUMN_NAME = 'password'
  AND DATA_TYPE = 'varchar'
  AND CHARACTER_MAXIMUM_LENGTH = 255
  AND IS_NULLABLE = 'NO';

SELECT COUNT(*) INTO @total_users FROM user_info;
SELECT COUNT(*) INTO @empty_passwords FROM user_info WHERE password = '';

SELECT @password_col_ok AS password_col_ok,
       @total_users AS total_users,
       @empty_passwords AS empty_passwords;

DO (SELECT 1 UNION ALL SELECT 1
    WHERE @password_col_ok <> 1
       OR @total_users = 0
       OR @empty_passwords <> 0);
