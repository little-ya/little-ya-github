-- ============================================================
-- 02-seed.sql — 脱敏最小演示种子数据（仅限本地 Docker Compose 开发与冒烟演示）
--
-- 预置演示账号（bcrypt 10 轮哈希，生产环境严禁使用）：
--   管理员：admin / Admin123456!
--   买  家：buyer / Buyer123456!
-- ============================================================

SET NAMES utf8mb4;

-- 1. 演示角色
INSERT INTO role_info (id, role_name, create_at) VALUES
  (1, 'admin', NOW()),
  (2, 'buyer', NOW());

-- 2. RBAC 权限点（覆盖所有商品分类、商品与管理端订单接口）
INSERT INTO permission_info (id, permission_name, permission_type, permission_key, icon, route_path, component_path, parent_id, sort, marks, create_at) VALUES
  (1, '商品管理', 1, 'product:menu', 'Goods', '/product', NULL, 0, 10, '演示菜单根节点', NOW()),
  (2, '新增分类', 2, 'productClassfication:add', NULL, NULL, NULL, 1, 11, NULL, NOW()),
  (3, '更新分类', 2, 'productClassfication:update', NULL, NULL, NULL, 1, 12, NULL, NOW()),
  (4, '删除分类', 2, 'productClassfication:deleteById', NULL, NULL, NULL, 1, 13, NULL, NOW()),
  (5, '新增商品', 2, 'productInfo:add', NULL, NULL, NULL, 1, 14, NULL, NOW()),
  (6, '更新商品与上传图片', 2, 'productInfo:update', NULL, NULL, NULL, 1, 15, NULL, NOW()),
  (7, '删除商品', 2, 'productInfo:deleteById', NULL, NULL, NULL, 1, 16, NULL, NOW()),
  (8, '订单管理', 1, 'order:menu', 'Tickets', '/order', NULL, 0, 20, '演示菜单根节点', NOW()),
  (9, '查询订单列表与详情', 2, 'orderInfo:getListByPage', NULL, NULL, NULL, 8, 21, NULL, NOW()),
  (10, '订单发货与取消', 2, 'orderInfo:update', NULL, NULL, NULL, 8, 22, NULL, NOW()),
  (11, '删除终态订单', 2, 'orderInfo:deleteById', NULL, NULL, NULL, 8, 23, NULL, NOW()),
  (12, '用户管理', 1, 'user:menu', 'User', '/user', NULL, 0, 30, '演示菜单根节点', NOW()),
  (13, '查询用户列表与详情', 2, 'userInfo:getListByPage', NULL, NULL, NULL, 12, 31, NULL, NOW()),
  (14, '新增用户', 2, 'userInfo:add', NULL, NULL, NULL, 12, 32, NULL, NOW()),
  (15, '更新用户与上传头像', 2, 'userInfo:update', NULL, NULL, NULL, 12, 33, NULL, NOW()),
  (16, '删除用户', 2, 'userInfo:deleteById', NULL, NULL, NULL, 12, 34, NULL, NOW()),
  (17, '分配用户角色', 2, 'userRoleInfo:saveRoleData', NULL, NULL, NULL, 12, 35, NULL, NOW()),
  (18, '角色管理', 1, 'role:menu', 'Avatar', '/role', NULL, 0, 40, '演示菜单根节点', NOW()),
  (19, '查询角色列表与详情', 2, 'roleInfo:getListByPage', NULL, NULL, NULL, 18, 41, NULL, NOW()),
  (20, '新增角色', 2, 'roleInfo:add', NULL, NULL, NULL, 18, 42, NULL, NOW()),
  (21, '更新角色', 2, 'roleInfo:update', NULL, NULL, NULL, 18, 43, NULL, NOW()),
  (22, '删除角色', 2, 'roleInfo:deleteById', NULL, NULL, NULL, 18, 44, NULL, NOW()),
  (23, '分配角色权限', 2, 'rolePermissionInfo:savePermission', NULL, NULL, NULL, 18, 45, NULL, NOW()),
  (24, '权限管理', 1, 'permission:menu', 'Key', '/permission', NULL, 0, 50, '演示菜单根节点', NOW()),
  (25, '查询权限树与详情', 2, 'permissionInfo:getPermissionTreeData', NULL, NULL, NULL, 24, 51, NULL, NOW()),
  (26, '新增权限', 2, 'permissionInfo:add', NULL, NULL, NULL, 24, 52, NULL, NOW()),
  (27, '更新权限', 2, 'permissionInfo:update', NULL, NULL, NULL, 24, 53, NULL, NOW()),
  (28, '删除权限', 2, 'permissionInfo:deleteById', NULL, NULL, NULL, 24, 54, NULL, NOW());

INSERT INTO role_permission_info (role_id, permission_id, create_at) VALUES
  (1, 1, NOW()),
  (1, 2, NOW()),
  (1, 3, NOW()),
  (1, 4, NOW()),
  (1, 5, NOW()),
  (1, 6, NOW()),
  (1, 7, NOW()),
  (1, 8, NOW()),
  (1, 9, NOW()),
  (1, 10, NOW()),
  (1, 11, NOW()),
  (1, 12, NOW()),
  (1, 13, NOW()),
  (1, 14, NOW()),
  (1, 15, NOW()),
  (1, 16, NOW()),
  (1, 17, NOW()),
  (1, 18, NOW()),
  (1, 19, NOW()),
  (1, 20, NOW()),
  (1, 21, NOW()),
  (1, 22, NOW()),
  (1, 23, NOW()),
  (1, 24, NOW()),
  (1, 25, NOW()),
  (1, 26, NOW()),
  (1, 27, NOW()),
  (1, 28, NOW());

-- 3. 演示用户（脱敏占位信息）
INSERT INTO user_info (id, account, password, nick_name, avatar, telephone, email, create_at) VALUES
  (1, 'admin', '$2b$10$.65uJdgV/dNYWjqO9ly4U.h8L2lrWi8ahwFbLWcnSJR1c9le9kAU.', '演示管理员', '', '13800000001', 'admin@example.com', NOW()),
  (2, 'buyer', '$2b$10$JTkN9/.HvgYAYEzkpOuVHuNblXtYD29MAlzdLtIYqPjmiA0qNNFPi', '演示买家', '', '13800000002', 'buyer@example.com', NOW());

INSERT INTO user_role_info (user_id, role_id, create_at) VALUES
  (1, 1, NOW()),
  (2, 2, NOW());

-- 4. 买家默认收货地址
INSERT INTO user_address (id, receiver_name, receiver_phone, is_default_address, is_checked, user_id, province, city, area, address_detail, create_at, created_by) VALUES
  (1, '演示收货人', '13800000002', 1, 1, 2, '上海市', '上海市', '浦东新区', '张江高科演示路 100 号', NOW(), 2);

-- 5. 两级商品分类树
INSERT INTO product_classfication (id, product_type, parent_id, sort, create_at, created_by) VALUES
  (1, '数码电子', NULL, 10, NOW(), 1),
  (2, '生活日用', NULL, 20, NOW(), 1),
  (3, '无线耳机', 1, 10, NOW(), 1),
  (4, '机械键盘', 1, 20, NOW(), 1),
  (5, '保温杯', 2, 10, NOW(), 1);

-- 6. 演示商品（含充足库存，支持中文 ngram 搜索、加购与下单验证）
INSERT INTO product_info (id, product_name, product_size, product_price, stock, product_detail, classfication_id, create_at, created_by) VALUES
  (1, 'AirWave 主动降噪蓝牙耳机', '标准版 / 曜石黑', 399.00, 100, '支持蓝牙 5.4 与 45dB 深度主动降噪，续航 36 小时', 3, NOW(), 1),
  (2, 'KeyCraft 87键热插拔机械键盘', '87键 / 静音茶轴', 289.50, 80, '全键热插拔三模无线机械键盘，PBT 双色键帽', 4, NOW(), 1),
  (3, 'HydroPure 316不锈钢保温杯', '500ml / 雾霾蓝', 89.00, 150, '食品级 316 不锈钢内胆，12 小时锁温保冷', 5, NOW(), 1),
  (4, 'AirWave Pro 旗舰空间音频耳机', '旗舰版 / 陶瓷白', 699.00, 50, '双单元 Hi-Res 无线降噪耳机，支持多设备无缝切换', 3, NOW(), 1);
