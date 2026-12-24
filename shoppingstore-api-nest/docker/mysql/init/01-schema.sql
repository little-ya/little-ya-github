-- ============================================================
-- 01-schema.sql — ShoppingStore 完整基线建表脚本（对齐 Phase 1–6 与 prisma/schema.prisma）
-- 仅用于 Docker Compose 首次启动初始化空库（由 MySQL 容器自动在 $MYSQL_DATABASE 上执行）。
-- 不包含任何历史生产/业务数据。
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. user_info
CREATE TABLE user_info (
  id INT NOT NULL AUTO_INCREMENT,
  account VARCHAR(255) NOT NULL,
  password VARCHAR(255) NOT NULL,
  nick_name VARCHAR(255) NOT NULL,
  avatar VARCHAR(255) NOT NULL,
  telephone VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY idx_user_info_account_del (account, is_del),
  KEY idx_user_info_telephone (telephone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 2. role_info
CREATE TABLE role_info (
  id INT NOT NULL AUTO_INCREMENT,
  role_name VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 3. permission_info
CREATE TABLE permission_info (
  id INT NOT NULL AUTO_INCREMENT,
  permission_name VARCHAR(255) NOT NULL,
  permission_type INT NOT NULL,
  permission_key VARCHAR(255) NOT NULL,
  icon VARCHAR(255) NULL DEFAULT NULL,
  route_path VARCHAR(255) NULL DEFAULT NULL,
  component_path VARCHAR(255) NULL DEFAULT NULL,
  parent_id INT NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  marks VARCHAR(255) NULL DEFAULT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY idx_permission_parent (parent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 4. category_info
CREATE TABLE category_info (
  id INT NOT NULL AUTO_INCREMENT,
  category_name VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 5. product_classfication
CREATE TABLE product_classfication (
  id INT NOT NULL AUTO_INCREMENT,
  product_type VARCHAR(255) NOT NULL,
  parent_id INT NULL DEFAULT NULL COMMENT '父分类 ID（顶级为 NULL）',
  sort INT NOT NULL DEFAULT 0 COMMENT '同级排序值（升序）',
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY idx_product_classfication_parent (parent_id),
  CONSTRAINT fk_product_classfication_parent
    FOREIGN KEY (parent_id) REFERENCES product_classfication (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 6. role_permission_info
CREATE TABLE role_permission_info (
  id INT NOT NULL AUTO_INCREMENT,
  role_id INT NOT NULL,
  permission_id INT NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY permission_id (permission_id),
  KEY role_id (role_id),
  CONSTRAINT role_permission_info_ibfk_1
    FOREIGN KEY (role_id) REFERENCES role_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT role_permission_info_ibfk_2
    FOREIGN KEY (permission_id) REFERENCES permission_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 7. user_role_info
CREATE TABLE user_role_info (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  role_id INT NOT NULL,
  create_at DATETIME NULL DEFAULT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY role_id (role_id),
  KEY user_id (user_id),
  CONSTRAINT user_role_info_ibfk_1
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT user_role_info_ibfk_2
    FOREIGN KEY (role_id) REFERENCES role_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 8. forget_admin_password
CREATE TABLE forget_admin_password (
  id INT NOT NULL AUTO_INCREMENT,
  random_temp VARCHAR(36) NOT NULL,
  admin_id INT NOT NULL,
  create_at DATETIME NOT NULL,
  update_time DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY fk_forget_admin_password_admin (admin_id),
  CONSTRAINT fk_forget_admin_password_admin
    FOREIGN KEY (admin_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 9. user_address
CREATE TABLE user_address (
  id INT NOT NULL AUTO_INCREMENT,
  receiver_name VARCHAR(255) NOT NULL,
  receiver_phone VARCHAR(255) NOT NULL,
  is_default_address TINYINT(1) NOT NULL,
  is_checked TINYINT(1) NOT NULL,
  user_id INT NOT NULL,
  province VARCHAR(255) NOT NULL,
  city VARCHAR(255) NOT NULL,
  area VARCHAR(255) NOT NULL,
  address_detail VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY user_address_detail (address_detail),
  KEY user_area (area),
  KEY user_city (city),
  KEY user_id (user_id),
  KEY user_province (province),
  CONSTRAINT user_address_ibfk_1
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 10. product_info
CREATE TABLE product_info (
  id INT NOT NULL AUTO_INCREMENT,
  product_name VARCHAR(255) NOT NULL,
  product_size VARCHAR(255) NOT NULL,
  product_price DECIMAL(10, 2) NOT NULL,
  stock INT NOT NULL DEFAULT 0 COMMENT '可售库存',
  product_detail VARCHAR(255) NOT NULL,
  classfication_id INT NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY classfication_id (classfication_id),
  KEY idx_product_info_del_cls_price (is_del, classfication_id, product_price),
  KEY idx_product_info_del_create_at (is_del, create_at, id),
  KEY idx_product_info_name (product_name),
  FULLTEXT KEY ft_product_info_search (product_name, product_detail, product_size) WITH PARSER ngram,
  CONSTRAINT chk_product_info_stock CHECK (stock >= 0),
  CONSTRAINT product_info_ibfk_1
    FOREIGN KEY (classfication_id) REFERENCES product_classfication (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 11. photo_info
CREATE TABLE photo_info (
  id INT NOT NULL AUTO_INCREMENT,
  product_id INT NOT NULL,
  img_url VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY product_id (product_id),
  CONSTRAINT photo_info_ibfk_1
    FOREIGN KEY (product_id) REFERENCES product_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 12. shopping_car
CREATE TABLE shopping_car (
  id INT NOT NULL AUTO_INCREMENT,
  product_id INT NOT NULL,
  user_id INT NOT NULL,
  selected INT NOT NULL DEFAULT 0,
  count INT NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY product_id (product_id),
  KEY user_id (user_id),
  CONSTRAINT shopping_car_ibfk_1
    FOREIGN KEY (product_id) REFERENCES product_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT shopping_car_ibfk_2
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 13. order_info
CREATE TABLE order_info (
  id INT NOT NULL AUTO_INCREMENT,
  order_no VARCHAR(40) NOT NULL DEFAULT '' COMMENT '对外订单号',
  user_id INT NOT NULL,
  address_id INT NOT NULL,
  order_total_amount DECIMAL(10, 2) NOT NULL,
  order_status VARCHAR(255) NOT NULL,
  order_status_code TINYINT GENERATED ALWAYS AS (CAST(order_status AS UNSIGNED)) STORED
    COMMENT '订单状态码：0待付款 1待发货 2已发货 3已退货 4已完成 5已取消',
  pay_at DATETIME NULL DEFAULT NULL COMMENT '支付时间',
  ship_at DATETIME NULL DEFAULT NULL COMMENT '发货时间',
  return_at DATETIME NULL DEFAULT NULL COMMENT '退货时间',
  finish_at DATETIME NULL DEFAULT NULL COMMENT '完成时间',
  cancel_at DATETIME NULL DEFAULT NULL COMMENT '取消时间',
  stock_deducted TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已扣减库存：0历史未扣 1已扣库存',
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  UNIQUE KEY uk_order_info_order_no (order_no),
  KEY address_id (address_id),
  KEY user_id (user_id),
  KEY idx_order_info_status_code (order_status_code),
  CONSTRAINT chk_order_info_total_amount CHECK (order_total_amount >= 0),
  CONSTRAINT order_info_ibfk_1
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT order_info_ibfk_2
    FOREIGN KEY (address_id) REFERENCES user_address (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 14. order_detail_info
CREATE TABLE order_detail_info (
  id INT NOT NULL AUTO_INCREMENT,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  product_count INT NOT NULL DEFAULT 1 COMMENT '购买数量',
  product_price DECIMAL(10, 2) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY order_id (order_id),
  KEY product_id (product_id),
  CONSTRAINT chk_order_detail_count CHECK (product_count > 0),
  CONSTRAINT chk_order_detail_price CHECK (product_price >= 0),
  CONSTRAINT order_detail_info_ibfk_1
    FOREIGN KEY (order_id) REFERENCES order_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT order_detail_info_ibfk_2
    FOREIGN KEY (product_id) REFERENCES product_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 15. product_comment
CREATE TABLE product_comment (
  id INT NOT NULL AUTO_INCREMENT,
  product_id INT NOT NULL,
  user_id INT NOT NULL,
  order_id INT NOT NULL,
  comment VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY order_id (order_id),
  KEY product_id (product_id),
  KEY user_id (user_id),
  CONSTRAINT product_comment_ibfk_1
    FOREIGN KEY (product_id) REFERENCES product_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT product_comment_ibfk_2
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT product_comment_ibfk_3
    FOREIGN KEY (order_id) REFERENCES order_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 16. post_info
CREATE TABLE post_info (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  post_content LONGTEXT NOT NULL,
  category_id INT NOT NULL,
  praise LONGTEXT NULL DEFAULT NULL,
  hate LONGTEXT NULL DEFAULT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY category_id (category_id),
  KEY user_id (user_id),
  CONSTRAINT post_info_ibfk_1
    FOREIGN KEY (category_id) REFERENCES category_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT post_info_ibfk_2
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 17. post_img_info
CREATE TABLE post_img_info (
  id INT NOT NULL AUTO_INCREMENT,
  post_id INT NOT NULL,
  img_url VARCHAR(255) NOT NULL,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY post_id (post_id),
  CONSTRAINT post_img_info_ibfk_1
    FOREIGN KEY (post_id) REFERENCES post_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 18. comment_info
CREATE TABLE comment_info (
  id INT NOT NULL AUTO_INCREMENT,
  comment_text LONGTEXT NOT NULL,
  user_id INT NOT NULL,
  post_id INT NOT NULL,
  is_show TINYINT(1) NOT NULL DEFAULT 1,
  create_at DATETIME NOT NULL,
  update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  is_del TINYINT(1) NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间',
  created_by INT NULL COMMENT '创建人 user_info.id',
  updated_by INT NULL COMMENT '最后修改人 user_info.id',
  deleted_by INT NULL COMMENT '逻辑删除人 user_info.id',
  PRIMARY KEY (id),
  KEY post_id (post_id),
  KEY user_id (user_id),
  CONSTRAINT comment_info_ibfk_1
    FOREIGN KEY (post_id) REFERENCES post_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT comment_info_ibfk_2
    FOREIGN KEY (user_id) REFERENCES user_info (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ============================================================
-- 触发器：1 个 order_no 生成触发器 + 18 张表软删除时间同步触发器（共 37 个）
-- ============================================================

CREATE TRIGGER trg_order_info_order_no_bi
BEFORE INSERT ON order_info FOR EACH ROW
SET NEW.order_no = IF(
  NEW.order_no IS NULL OR NEW.order_no = '',
  CONCAT('SO', REPLACE(UUID(), '-', '')),
  NEW.order_no
);

CREATE TRIGGER trg_category_info_deleted_bi
BEFORE INSERT ON category_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_category_info_deleted_bu
BEFORE UPDATE ON category_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_comment_info_deleted_bi
BEFORE INSERT ON comment_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_comment_info_deleted_bu
BEFORE UPDATE ON comment_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_forget_admin_password_deleted_bi
BEFORE INSERT ON forget_admin_password FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_forget_admin_password_deleted_bu
BEFORE UPDATE ON forget_admin_password FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_order_detail_info_deleted_bi
BEFORE INSERT ON order_detail_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_order_detail_info_deleted_bu
BEFORE UPDATE ON order_detail_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_order_info_deleted_bi
BEFORE INSERT ON order_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_order_info_deleted_bu
BEFORE UPDATE ON order_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_permission_info_deleted_bi
BEFORE INSERT ON permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_permission_info_deleted_bu
BEFORE UPDATE ON permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_photo_info_deleted_bi
BEFORE INSERT ON photo_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_photo_info_deleted_bu
BEFORE UPDATE ON photo_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_post_img_info_deleted_bi
BEFORE INSERT ON post_img_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_post_img_info_deleted_bu
BEFORE UPDATE ON post_img_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_post_info_deleted_bi
BEFORE INSERT ON post_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_post_info_deleted_bu
BEFORE UPDATE ON post_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_product_classfication_deleted_bi
BEFORE INSERT ON product_classfication FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_product_classfication_deleted_bu
BEFORE UPDATE ON product_classfication FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_product_comment_deleted_bi
BEFORE INSERT ON product_comment FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_product_comment_deleted_bu
BEFORE UPDATE ON product_comment FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_product_info_deleted_bi
BEFORE INSERT ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_product_info_deleted_bu
BEFORE UPDATE ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_role_info_deleted_bi
BEFORE INSERT ON role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_role_info_deleted_bu
BEFORE UPDATE ON role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_role_permission_info_deleted_bi
BEFORE INSERT ON role_permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_role_permission_info_deleted_bu
BEFORE UPDATE ON role_permission_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_shopping_car_deleted_bi
BEFORE INSERT ON shopping_car FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_shopping_car_deleted_bu
BEFORE UPDATE ON shopping_car FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_user_address_deleted_bi
BEFORE INSERT ON user_address FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_user_address_deleted_bu
BEFORE UPDATE ON user_address FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_user_info_deleted_bi
BEFORE INSERT ON user_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_user_info_deleted_bu
BEFORE UPDATE ON user_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);

CREATE TRIGGER trg_user_role_info_deleted_bi
BEFORE INSERT ON user_role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_user_role_info_deleted_bu
BEFORE UPDATE ON user_role_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL, IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);
