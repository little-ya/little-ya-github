# shopping_store 数据库设计

> 从 `shopping_store.sql` 反解（Navicat 导出，源库 MySQL 5.7.43，含数据）
>
> 变更设计已拆分到 [`docs/db-design/`](db-design/)（按日期归档，含完成状态）；本文件只描述当前库结构。

**18** 张表，**3671** 条记录，字符集 `utf8mb4` / 排序规则 `utf8mb4_general_ci`

全部 18 张表的 `update_at`（`forget_admin_password` 为 `update_time`）已启用 `ON UPDATE CURRENT_TIMESTAMP`；每张表均含 `deleted_at` / `created_by` / `updated_by` / `deleted_by`，并各有 `trg_<table>_deleted_bi` / `trg_<table>_deleted_bu` 两个触发器把 `is_del` 同步到 `deleted_at`（2026-12-10 phase2）。

## 总览

| 表名 | 说明 | 字段 | 记录数 | 外键 |
|---|---|---|---|---|
| category_info | 社区帖子分类 | 9 | 7 | 0 |
| comment_info | 帖子评论 | 12 | 2014 | 2 |
| forget_admin_password | 管理员找回密码 | 10 | 0 | 1 |
| order_detail_info | 订单明细 | 12 | 75 | 2 |
| order_info | 订单 | 20 | 72 | 2 |
| permission_info | 菜单/按钮权限（树形） | 17 | 45 | 0 |
| photo_info | 商品图片 | 10 | 79 | 1 |
| post_img_info | 帖子图片 | 10 | 351 | 1 |
| post_info | 社区帖子 | 13 | 77 | 2 |
| product_classfication | 商品分类（树形） | 11 | 15 | 1 |
| product_comment | 商品评价 | 12 | 5 | 3 |
| product_info | 商品 | 14 | 44 | 1 |
| role_info | 角色 | 9 | 8 | 0 |
| role_permission_info | 角色-权限关联 | 10 | 535 | 2 |
| shopping_car | 购物车 | 12 | 94 | 2 |
| user_address | 收货地址 | 17 | 19 | 1 |
| user_info | 用户/管理员 | 14 | 220 | 0 |
| user_role_info | 用户-角色关联 | 10 | 11 | 2 |

## ER 关系

```mermaid
erDiagram
  comment_info }o--|| post_info : "post_id"
  comment_info }o--|| user_info : "user_id"
  forget_admin_password }o--|| user_info : "admin_id"
  order_detail_info }o--|| order_info : "order_id"
  order_detail_info }o--|| product_info : "product_id"
  order_info }o--|| user_info : "user_id"
  order_info }o--|| user_address : "address_id"
  photo_info }o--|| product_info : "product_id"
  post_img_info }o--|| post_info : "post_id"
  post_info }o--|| category_info : "category_id"
  post_info }o--|| user_info : "user_id"
  product_classfication }o--o| product_classfication : "parent_id"
  product_comment }o--|| product_info : "product_id"
  product_comment }o--|| user_info : "user_id"
  product_comment }o--|| order_info : "order_id"
  product_info }o--|| product_classfication : "classfication_id"
  role_permission_info }o--|| role_info : "role_id"
  role_permission_info }o--|| permission_info : "permission_id"
  shopping_car }o--|| product_info : "product_id"
  shopping_car }o--|| user_info : "user_id"
  user_address }o--|| user_info : "user_id"
  user_role_info }o--|| user_info : "user_id"
  user_role_info }o--|| role_info : "role_id"
```

## 表结构

### category_info — 社区帖子分类（7 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `category_name` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)

### comment_info — 帖子评论（2014 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `comment_text` | longtext | 否 |  |  |
| `user_id` | int(11) | 否 |  |  |
| `post_id` | int(11) | 否 |  |  |
| `is_show` | tinyint(1) | 否 | 1 |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；post_id(post_id)；user_id(user_id)

**外键**：post_id → post_info.id；user_id → user_info.id

### forget_admin_password — 管理员找回密码（0 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `random_temp` | varchar(36) | 否 |  |  |
| `admin_id` | int(11) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_time` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；fk_forget_admin_password_admin(admin_id)

**外键**：admin_id → user_info.id

### order_detail_info — 订单明细（75 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `order_id` | int(11) | 否 |  | 订单号 外键 |
| `product_id` | int(11) | 否 |  | 商品id 外键 |
| `product_count` | int | 否 | 1 | 购买数量（CHECK `product_count > 0`，2026-12-22 phase6） |
| `product_price` | decimal(10, 2) | 否 |  | 成交单价（CHECK `product_price >= 0`，2026-12-22 phase6） |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；order_id(order_id)；product_id(product_id)

**外键**：order_id → order_info.id；product_id → product_info.id

### order_info — 订单（72 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `order_no` | varchar(40) | 否 | '' | 对外订单号，唯一 |
| `user_id` | int(11) | 否 |  | 用户id 外键 |
| `address_id` | int(11) | 否 |  | 地址外键 |
| `order_total_amount` | decimal(10, 2) | 否 |  | 订单总金额（CHECK `order_total_amount >= 0`，2026-12-22 phase6） |
| `order_status` | varchar(255) | 否 |  | 订单状态：0待付款 1待发货 2已发货 3已退货 4已完成 5已取消 |
| `order_status_code` | tinyint | 是 | 生成列 | `CAST(order_status AS UNSIGNED)` 的 STORED 生成列，只读 |
| `pay_at` | datetime | 是 | NULL | 支付时间 |
| `ship_at` | datetime | 是 | NULL | 发货时间 |
| `return_at` | datetime | 是 | NULL | 退货时间 |
| `finish_at` | datetime | 是 | NULL | 完成时间（2026-12-22 phase6） |
| `cancel_at` | datetime | 是 | NULL | 取消时间（2026-12-22 phase6） |
| `stock_deducted` | tinyint(1) | 否 | 0 | 是否已扣减库存：0历史未扣 1新单已扣（2026-12-22 phase6） |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；UNIQUE uk_order_info_order_no(order_no)；user_id(user_id)；address_id(address_id)；idx_order_info_status_code(order_status_code)

**触发器**：`trg_order_info_order_no_bi`（BEFORE INSERT）在 `order_no` 为空时生成 `SO` + 32 位 UUID

**外键**：user_id → user_info.id；address_id → user_address.id

### permission_info — 菜单/按钮权限（树形）（45 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `permission_name` | varchar(255) | 否 |  | 权限名称 |
| `permission_type` | int(11) | 否 |  | 0代表目录，1代表页面，2代表按钮 |
| `permission_key` | varchar(255) | 否 |  | 权限标识 |
| `icon` | varchar(255) | 是 | NULL | 图标 |
| `route_path` | varchar(255) | 是 | NULL | 路由路径 |
| `component_path` | varchar(255) | 是 | NULL | 组件路径 |
| `parent_id` | int(11) | 否 |  | 父级路径 |
| `sort` | int(11) | 否 | 0 | 排序 |
| `marks` | varchar(255) | 是 | NULL | 权限备注 |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；idx_permission_parent(parent_id)

**外键**：无（根节点用 `parent_id = 0` 表示，自引用外键需先改数据，见 [db-design/2026-12-10-foreign-keys.md](db-design/2026-12-10-foreign-keys.md)）

### photo_info — 商品图片（79 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `product_id` | int(11) | 否 |  | 外键 商品id |
| `img_url` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；product_id(product_id)

**外键**：product_id → product_info.id

### post_img_info — 帖子图片（351 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `post_id` | int(11) | 否 |  |  |
| `img_url` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；post_id(post_id)

**外键**：post_id → post_info.id

### post_info — 社区帖子（77 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `user_id` | int(11) | 否 |  |  |
| `post_content` | longtext | 否 |  |  |
| `category_id` | int(11) | 否 |  |  |
| `praise` | longtext | 是 |  |  |
| `hate` | longtext | 是 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；category_id(category_id)；user_id(user_id)

**外键**：category_id → category_info.id；user_id → user_info.id

### product_classfication — 商品分类（树形）（15 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `product_type` | varchar(255) | 否 |  |  |
| `parent_id` | int | 是 | NULL | 父分类 id，NULL 表示顶级分类 |
| `sort` | int | 否 | 0 | 同级排序（升序） |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；idx_product_classfication_parent(parent_id)

**外键**：parent_id → product_classfication.id

### product_comment — 商品评价（5 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `product_id` | int(11) | 否 |  | 外键 商品id |
| `user_id` | int(11) | 否 |  | 外键 用户id |
| `order_id` | int(11) | 否 |  | 订单id 外键 |
| `comment` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；product_id(product_id)；user_id(user_id)；order_id(order_id)

**外键**：product_id → product_info.id；user_id → user_info.id；order_id → order_info.id

### product_info — 商品（44 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `product_name` | varchar(255) | 否 |  |  |
| `product_size` | varchar(255) | 否 |  |  |
| `product_price` | decimal(10, 2) | 否 |  |  |
| `stock` | int | 否 | 0 | 可售库存（CHECK `stock >= 0`，2026-12-22 phase6 存量回填 100） |
| `product_detail` | varchar(255) | 否 |  | 商品详情 |
| `classfication_id` | int(11) | 否 |  | 商品分类的id 外键 |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；classfication_id(classfication_id)；idx_product_info_del_cls_price(is_del, classfication_id, product_price)；idx_product_info_del_create_at(is_del, create_at, id)；idx_product_info_name(product_name)；FULLTEXT(ngram) ft_product_info_search(product_name, product_detail, product_size)

**外键**：classfication_id → product_classfication.id

### role_info — 角色（8 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `role_name` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)

### role_permission_info — 角色-权限关联（535 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `role_id` | int(11) | 否 |  |  |
| `permission_id` | int(11) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；role_id(role_id)；permission_id(permission_id)

**外键**：role_id → role_info.id；permission_id → permission_info.id

### shopping_car — 购物车（94 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `product_id` | int(11) | 否 |  |  外键 商品id |
| `user_id` | int(11) | 否 |  | 外键 用户id |
| `selected` | int(11) | 否 | 0 | 0未选择，1是选中 |
| `count` | int(11) | 否 |  | 数量 |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；product_id(product_id)；user_id(user_id)

**外键**：product_id → product_info.id；user_id → user_info.id

### user_address — 收货地址（19 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `receiver_name` | varchar(255) | 否 |  | 收货人姓名 |
| `receiver_phone` | varchar(255) | 否 |  | 收货人电话 |
| `is_default_address` | tinyint(1) | 否 |  | 是否为默认地址 1为是 0为否 |
| `is_checked` | tinyint(1) | 否 |  |  |
| `user_id` | int(11) | 否 |  | 用户id 外键 |
| `province` | varchar(255) | 否 |  |  |
| `city` | varchar(255) | 否 |  |  |
| `area` | varchar(255) | 否 |  |  |
| `address_detail` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；user_province(province)；user_city(city)；user_area(area)；user_address_detail(address_detail)；user_id(user_id)

**外键**：user_id → user_info.id

### user_info — 用户/管理员（220 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `account` | varchar(255) | 否 |  |  |
| `password` | varchar(255) | 否 |  | 密码哈希（bcrypt，兼容历史 MD5 惰性升级） |
| `nick_name` | varchar(255) | 否 |  |  |
| `avatar` | varchar(255) | 否 |  |  |
| `telephone` | varchar(255) | 否 |  |  |
| `email` | varchar(255) | 否 |  |  |
| `create_at` | datetime | 否 |  |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；idx_user_info_account_del(account, is_del)；idx_user_info_telephone(telephone)

### user_role_info — 用户-角色关联（11 行）

| 字段 | 类型 | 允许空 | 默认 | 说明 |
|---|---|---|---|---|
| `id` | int(11) | 否 |  | 自增 |
| `user_id` | int(11) | 否 |  |  |
| `role_id` | int(11) | 否 |  |  |
| `create_at` | datetime | 是 | NULL |  |
| `update_at` | datetime | 是 | NULL |  |
| `is_del` | tinyint(1) | 否 | 0 |  |
| `deleted_at` | datetime | 是 | NULL | 逻辑删除时间 |
| `created_by` | int | 是 | NULL | 创建人 user_info.id |
| `updated_by` | int | 是 | NULL | 最后修改人 user_info.id |
| `deleted_by` | int | 是 | NULL | 删除人 user_info.id |

**索引**：UNIQUE PRIMARY(id)；user_id(user_id)；role_id(role_id)

**外键**：user_id → user_info.id；role_id → role_info.id

## 发现的问题

> 修复方案已拆分到 [`docs/db-design/`](db-design/)：外键见 [2026-12-10-foreign-keys.md](db-design/2026-12-10-foreign-keys.md)，其他结构问题见 [2026-12-10-structure-fixes.md](db-design/2026-12-10-structure-fixes.md)；唯一约束暂缓。

### 外键缺失
- `permission_info.parent_id` 已补索引，但自引用外键仍暂缓：根节点用 `parent_id = 0`，库里没有 `id = 0` 的行

### 唯一约束（按业务规则确认）
- 建议加：`permission_info.permission_key`（权限标识重复会导致鉴权错乱）、`role_info.role_name`、`category_info.category_name`
- 待评估：`permission_info.permission_name` 没有唯一约束
- 待评估：`product_info.product_name` 没有唯一约束
- 待评估：`user_address.receiver_name` 没有唯一约束
- 待评估：`user_address.receiver_phone` 没有唯一约束
- 待评估：`user_info.nick_name` 没有唯一约束
- 待评估：`user_info.email` 没有唯一约束

### 其他
- `product_info` 没有库存字段，下单时无法扣减库存，也无法防超卖
- `order_info.order_status` 仍用 varchar 存数字状态；已加只读生成列 `order_status_code` 过渡，第二阶段改 tinyint
- `order_detail_info.product_count` 用 varchar 存数量，参与计算和排序会出错
- `post_info.praise` / `post_info.hate` 用 `longtext` 存点赞/点踩的用户列表，无法索引、无法统计、并发下会丢更新，应改为关联表
- 全部 `datetime` 字段无时区语义，跨时区部署需要统一按 UTC 存取
- `int(11)` 是旧版的显示宽度写法，MySQL 8.0.19+ 已废弃，新版本会忽略

> 已修复项（订单号、履约时间、`forget_admin_password` 外键、`permission_info` 索引）不再列在这里，执行记录见 db-design 目录。

## 设计评价

**做得好的地方**

- 命名统一：表名 `_info` 后缀、字段 `_id` 外键、`create_at/update_at/is_del` 三件套基本一致
- 全库用 `utf8mb4`，没有 emoji 问题
- 关键表都建了外键和对应索引，删除策略统一 `RESTRICT`
- 权限做成了 parent_id 树形结构，支持目录/页面/按钮三级
- 软删除（`is_del`）全库一致

**可以改进的地方**

- 缺少业务唯一约束（分类名、权限标识可能重复）
- 帖子点赞用长文本存列表，是最明显的一处反范式
- 时间字段自动更新、审计字段与 `deleted_at` 已于 2026-12-10 phase2 补齐，见 [时间字段、软删除与审计](db-design/2026-12-10-time-soft-delete-audit.md)

## 相关设计文档

变更设计按日期拆分在 [db-design/](db-design/)：

| 日期 | 文档 | 状态 |
|---|---|---|
| 2026-12-10 | [时间字段、软删除与审计](db-design/2026-12-10-time-soft-delete-audit.md) | ✅ 已完成 |
| 2026-12-10 | [外键缺失](db-design/2026-12-10-foreign-keys.md) | 🚧 部分完成 |
| 2026-12-10 | [其他结构问题](db-design/2026-12-10-structure-fixes.md) | 🚧 部分完成 |
| 2026-12-11 | [认证与 RBAC 鉴权底座设计](2026-12-11-auth-design.md)（Phase 3 密码列扩容） | ✅ 已完成 |
| 2026-12-14 | [商品模块与统一响应底座设计](2026-12-14-product-design.md)（Phase 4 商品分类树） | ✅ 已完成 |
| 2026-12-16 | [模糊搜索索引与 10 万行 EXPLAIN 实验](db-design/2026-12-16-search-indexes-and-explain.md)（Phase 5 搜索与排序索引） | ✅ 已完成 |

命名与状态约定见 [db-design/README.md](db-design/README.md)。
