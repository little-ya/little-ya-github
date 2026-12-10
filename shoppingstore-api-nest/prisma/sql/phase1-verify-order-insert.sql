-- 在停写的恢复目标上用应用账号验证旧下单 SQL。回滚订单行，自增编号仍会推进。
USE shopping_store;

SELECT COUNT(*) INTO @transactional_orders
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_info' AND ENGINE = 'InnoDB';

SET @probe_user_id = NULL, @probe_address_id = NULL;
SELECT address.user_id, address.id INTO @probe_user_id, @probe_address_id
FROM user_address AS address
JOIN user_info AS customer ON customer.id = address.user_id
WHERE address.is_del = FALSE AND customer.is_del = FALSE
ORDER BY address.id
LIMIT 1;

SELECT @transactional_orders AS innodb_order_table,
       @probe_address_id IS NOT NULL AS has_probe_address;
DO (SELECT 1 UNION ALL SELECT 1
    WHERE @transactional_orders <> 1 OR @probe_address_id IS NULL);

START TRANSACTION;

INSERT INTO order_info (user_id, address_id, order_total_amount, order_status, create_at)
VALUES (@probe_user_id, @probe_address_id, 0.01, '0', NOW());
SET @first_probe_order = LAST_INSERT_ID();

INSERT INTO order_info (user_id, address_id, order_total_amount, order_status, create_at)
VALUES (@probe_user_id, @probe_address_id, 0.01, '1', NOW());
SET @second_probe_order = LAST_INSERT_ID();

SELECT COUNT(DISTINCT order_no) INTO @generated_order_numbers
FROM order_info
WHERE id IN (@first_probe_order, @second_probe_order)
  AND REGEXP_LIKE(order_no, '^SO[0-9a-f]{32}$', 'c')
  AND order_status_code = CAST(order_status AS UNSIGNED);

ROLLBACK;

SELECT @generated_order_numbers AS valid_distinct_order_numbers;
DO (SELECT 1 UNION ALL SELECT 1 WHERE @generated_order_numbers <> 2);
