-- ============================================================
-- phase2-restore-update-at.sql — 一次性修复 phase2 首轮回填刷新的 update_at
-- 目标库：shopping_store；备份库：shopping_store_pre_phase2
-- 生成日期：2026-12-10
--
-- 背景：phase2 首轮脚本在启用 ON UPDATE 之后回填，822 行 is_del = 1 的
--       update_at（forget_admin_password 为 update_time）被刷成迁移时刻。
--       当前脚本已改为 update_at = update_at 自赋值，本文件只修复已执行的那次。
--
-- 执行步骤（root）：
--   1) 选首轮迁移前留存的快照，把 phase2_snapshot 设为实际路径：
--      phase2_snapshot='backups/phase2.XXXXXXXX/shopping_store.sql'
--      旧路径下的迁移前备份也可使用。若旧导出含 GTID_PURGED，先在私有副本中
--      移除对应的 SET 语句，再将 phase2_snapshot 指向该副本。
--   2) 建临时库并导入：
--      mysql -u root -p -e "CREATE DATABASE shopping_store_pre_phase2 CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci" &&
--      mysql -u root -p shopping_store_pre_phase2 < "$phase2_snapshot"
--   3) 执行本文件：
--      mysql -u root -p shopping_store < prisma/sql/phase2-restore-update-at.sql
--   4) 确认验证结果为 0 后清理：
--      mysql -u root -p -e "DROP DATABASE shopping_store_pre_phase2"
-- ============================================================

USE shopping_store;
SET NAMES utf8mb4;

-- ---------- 修复 ----------
-- 显式赋值 update_at，不会触发 ON UPDATE，恢复到备份中的历史值
UPDATE category_info t JOIN shopping_store_pre_phase2.category_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE comment_info t JOIN shopping_store_pre_phase2.comment_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE order_detail_info t JOIN shopping_store_pre_phase2.order_detail_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE order_info t JOIN shopping_store_pre_phase2.order_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE permission_info t JOIN shopping_store_pre_phase2.permission_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE photo_info t JOIN shopping_store_pre_phase2.photo_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE post_img_info t JOIN shopping_store_pre_phase2.post_img_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE post_info t JOIN shopping_store_pre_phase2.post_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE product_classfication t JOIN shopping_store_pre_phase2.product_classfication b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE product_comment t JOIN shopping_store_pre_phase2.product_comment b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE product_info t JOIN shopping_store_pre_phase2.product_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE role_info t JOIN shopping_store_pre_phase2.role_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE role_permission_info t JOIN shopping_store_pre_phase2.role_permission_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE shopping_car t JOIN shopping_store_pre_phase2.shopping_car b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE user_address t JOIN shopping_store_pre_phase2.user_address b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE user_info t JOIN shopping_store_pre_phase2.user_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE user_role_info t JOIN shopping_store_pre_phase2.user_role_info b ON b.id = t.id
SET t.update_at = b.update_at
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at);

UPDATE forget_admin_password t JOIN shopping_store_pre_phase2.forget_admin_password b ON b.id = t.id
SET t.update_time = b.update_time
WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_time <=> b.update_time);

-- ---------- 验证（预期全部为 0） ----------
SELECT 'category_info' AS table_name, COUNT(*) AS diff_rows
  FROM category_info t JOIN shopping_store_pre_phase2.category_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'comment_info' AS table_name, COUNT(*) AS diff_rows
  FROM comment_info t JOIN shopping_store_pre_phase2.comment_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'order_detail_info' AS table_name, COUNT(*) AS diff_rows
  FROM order_detail_info t JOIN shopping_store_pre_phase2.order_detail_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'order_info' AS table_name, COUNT(*) AS diff_rows
  FROM order_info t JOIN shopping_store_pre_phase2.order_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'permission_info' AS table_name, COUNT(*) AS diff_rows
  FROM permission_info t JOIN shopping_store_pre_phase2.permission_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'photo_info' AS table_name, COUNT(*) AS diff_rows
  FROM photo_info t JOIN shopping_store_pre_phase2.photo_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'post_img_info' AS table_name, COUNT(*) AS diff_rows
  FROM post_img_info t JOIN shopping_store_pre_phase2.post_img_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'post_info' AS table_name, COUNT(*) AS diff_rows
  FROM post_info t JOIN shopping_store_pre_phase2.post_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'product_classfication' AS table_name, COUNT(*) AS diff_rows
  FROM product_classfication t JOIN shopping_store_pre_phase2.product_classfication b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'product_comment' AS table_name, COUNT(*) AS diff_rows
  FROM product_comment t JOIN shopping_store_pre_phase2.product_comment b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'product_info' AS table_name, COUNT(*) AS diff_rows
  FROM product_info t JOIN shopping_store_pre_phase2.product_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'role_info' AS table_name, COUNT(*) AS diff_rows
  FROM role_info t JOIN shopping_store_pre_phase2.role_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'role_permission_info' AS table_name, COUNT(*) AS diff_rows
  FROM role_permission_info t JOIN shopping_store_pre_phase2.role_permission_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'shopping_car' AS table_name, COUNT(*) AS diff_rows
  FROM shopping_car t JOIN shopping_store_pre_phase2.shopping_car b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'user_address' AS table_name, COUNT(*) AS diff_rows
  FROM user_address t JOIN shopping_store_pre_phase2.user_address b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'user_info' AS table_name, COUNT(*) AS diff_rows
  FROM user_info t JOIN shopping_store_pre_phase2.user_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'user_role_info' AS table_name, COUNT(*) AS diff_rows
  FROM user_role_info t JOIN shopping_store_pre_phase2.user_role_info b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_at <=> b.update_at)
UNION ALL SELECT 'forget_admin_password', COUNT(*)
  FROM forget_admin_password t JOIN shopping_store_pre_phase2.forget_admin_password b ON b.id = t.id
  WHERE t.is_del = 1 AND b.is_del = 1 AND NOT (t.update_time <=> b.update_time);
