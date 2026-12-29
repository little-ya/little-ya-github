# 前端联调待办（后端重写策略，2026-12-10）

> **状态：⏳ 持续记录，联调阶段统一处理**
> 最后更新：2026-12-29
> 适用范围：`shoppingstore-pc`、`shoppingstore-app`，以及依赖旧接口的调用方
> 数据库现状：[../database-schema.md](../database-schema.md)

## 背景

后端是按「重写」推进，不是原地改造旧 Express：旧代码只作行为参照，新 Nest 直接按目标设计实现。因此：

- 不再以「零改动兼容旧前端/旧后端」作为硬约束，否则数据库设计会被旧实现锁死。
- 凡是需要前端配合的改动，**先记录在本文件**，后端模块开发期间不改前端；等接口稳定后集中联调，一次性改完。
- 每条记录说明：改了什么、前端现在怎么写、要改成什么、什么时候改。

## 状态总览

| 项 | 来源 | 影响前端 | 状态 |
|---|---|---|---|
| 订单状态改数字类型 | `order_status` → TINYINT | 严格字符串比较全部失效 | ⏳ 待联调 |
| 订单明细数量改数字 | `product_count` → INT（Phase 6 脚本就绪） | 计算/展示的类型变化 | ⏳ 待联调 |
| 商品库存与售罄 | 新增 `product_info.stock`（Phase 6 + 商品/订单模块已实现） | 商品列表/详情需显示库存、售罄状态；下单失败（409）提示 | ⏳ 待联调 |
| 订单模块与 6 状态机重写 | `order` 模块（`0..5` 状态、`/orders` 与 `/admin/orders`、`order_no` 路径） | 下单传参、状态枚举、状态流转按钮与 `order_no` 跳转 | ⏳ 待联调 |
| 时间统一 UTC | datetime 列 | 展示、格式化和筛选 | ⏳ 待决策 |
| 点赞改为关联表 | `post_reaction` 替代 `praise/hate` | 点赞/点踩接口与计数 | ⏳ 待联调 |
| 对外订单号 | `order_no` 替代自增 id | 详情、查询、展示、跳转 | ⏳ 待联调 |
| 权限树改由后端构建 | `permission_info.parent_id` 改 NULL | 前端若自己拼树要删掉 | ⏳ 待联调 |
| 统一响应与异常格式 | 新 Nest Interceptor + 全局异常过滤器（第 3/5 周已完成） | 成功 `{ code: 0, data, message: 'ok' }`；错误极简对称 `{ code: <HTTP状态码>, data: null, message }` + `x-request-id` 头 | ⏳ 待联调 |
| 购物车与结算接口重写 | `cart` 模块 + `POST /orders/from-cart`（第 5 周已完成） | 购物车 REST 路径、布尔 `selected` 与单事务结算 | ⏳ 待联调 |
| 收货地址接口重写 | `address` 模块（`/addresses` REST + 默认/选中互斥端点） | 地址 REST 路径、布尔 `is_default_address`/`is_checked` 与单对象响应 | ⏳ 待联调 |
| 用户管理、头像上传与找回密码重写 | `user` 模块（`/users/me*`、`/users/password-reset/*`、`/admin/users*`、`/admin/users/:id/roles`） | 管理端 REST 路径与分页字段、PC 头像改 `multipart/form-data`、角色分配路径与找回密码页接入 | ⏳ 待联调 |
| RBAC 角色与权限管理重写 | `rbac` 模块（`/admin/roles*`、`/admin/roles/:id/permissions`、`/admin/permissions*`） | 角色/权限 REST 路径与分页字段、修正授权负载拼写 `permission_ids` 与 `409` 防自锁提示 | ⏳ 待联调 |
| API 字段命名统一小驼峰（`camelCase`） | 全后端模块 DTO（当前业务字段 `snake_case` 与分页/认证 `camelCase` 混用） | 后端全部模块迁完、正式切前端联调前，单开跨模块 PR 统一为纯小驼峰 | ⏳ 待决策/待实施 |
| 商品与分类接口重写 | `product` 模块 + Phase 4 分类树 | REST 路径、分页结构、`classification_id` 拼写与上传接口 | ⏳ 待联调 |
| 接口路径与端口变化 | Nest 3002、无 `/api` 前缀差异 | axios baseURL 与接口路径 | ⏳ 待联调 |
| 鉴权头与 token | JWT + Guard | `authorization` 头、过期处理 | ⏳ 待联调 |

## 1. 数据库变更带来的联调项

### 1.1 `order_info.order_status` 改 TINYINT

- 现在：`varchar(255)` 存 `'0'`–`'3'`，PC/APP 都用 `order_status === '0'` 这类严格字符串比较。
- 目标：改成 `TINYINT`，mysql2 返回数字。
- 前端要改：所有状态比较改成数字或统一状态常量；状态文案映射同步调整。
- 过渡方案：phase1 已加只读生成列 `order_status_code`，新接口可以先用它返回数字，前端先切读，再改列类型。

### 1.2 `order_detail_info.product_count` 改 INT

- 现在：`varchar(255)`，前端只用于展示和乘法计算。
- 目标：`INT NOT NULL`，返回数字。
- 前端要改：检查是否存在依赖字符串的行为（拼接、正则、`length` 等）。

### 1.3 datetime 统一 UTC

- 现在：全部 `DATETIME`，按本地时间写入。
- 目标：存储 UTC，API 返回 ISO 8601（带 `Z`）。
- 前端要改：时间格式化函数按本地时区转换；筛选条件（按天/按月）要重新核对。
- 待决策：历史数据是否一次性按 `Asia/Shanghai` 转 UTC。不转换则新旧语义不一致。

### 1.4 `post_info.praise/hate` → `post_reaction`

- 现在：长文本存逗号分隔的用户 id，前端拿到计数展示。
- 目标：关联表，计数用 `COUNT(*) GROUP BY reaction` 返回。
- 前端要改：帖子列表/详情的点赞数、点踩数、当前用户是否已点赞的字段来源。

### 1.5 `order_info.order_no`

- 现在：对外暴露自增 `id`。
- 目标：对外用 `order_no`（`SO` 前缀，唯一），`id` 只在内部使用。
- 前端要改：订单详情、订单查询、订单跳转的参数与展示；如果有关联“按 id 查订单”的页面，一并切换。
- 注意：历史单 14 字符（`SO` + 12 位 id），新单 34 字符（`SO` + UUID），前端只能当不透明字符串。

### 1.6 `permission_info.parent_id` 改 NULL

- 现在：根节点用 `parent_id = 0`，旧后端 `buildTreeData(..., 0)` 依赖这个约定。
- 目标：根节点 `parent_id = NULL`，加自引用外键；树由新后端构建后返回。
- 前端要改：如果 PC 端有自己拼树的逻辑，删掉，只消费后端返回的树；`v-permission-check` 依赖的 `permission_key` 字段保持不变。

## 2. 后端重写带来的接口联调项

### 2.1 统一响应格式

- 现在：业务成功时 `resp.data.code !== 0`，拦截器 resolve 整个 `resp.data`；`code === 0` 视为业务错误。
- 目标（2026-12-14 第 3 周 + 2026-12-24 第 5 周已完成）：
  - 全局 `TransformResponseInterceptor` 将所有标准 JSON 成功响应统一包裹为 `{ code: 0, data, message: 'ok' }`（控制器返回 `undefined` 时 `data` 为 `null`；支持 `@SkipTransform()` 透传）。
  - 全局 `AllExceptionsFilter` 将所有异常响应统一为极简对称 3 字段结构 `{ code: <HTTP状态码>, data: null, message }`（保留标准 HTTP 状态码 `400`/`401`/`403`/`404`/`409`/`413`/`500`；`ValidationPipe` 多条校验错误以 `；` 拼接为字符串；`500` 内部异常对外脱敏为 `"服务器内部错误"`）。
  - 全链路请求与响应均透传或生成 `x-request-id` 响应头，排查问题时可凭此头关联后端 `pino` 结构化日志。
- 前端要改：PC/APP 的 axios 响应拦截器判定逻辑必须反转（改为 `resp.data.code === 0` 成功并取 `resp.data.data`，HTTP 非 2xx 走错误分支直接展示 `error.response.data.message`）；PC 弹 ElMessage 与 401/403 跳转、APP 错误分支行为同步理顺。

### 2.2 接口路径与端口

- 现在：两个前端都指向旧 Express（`http://127.0.0.1:9977`），APP 额外加 `/api` 前缀。
- 目标：Nest 默认 `http://127.0.0.1:3002`，路由前缀统一后 APP 的 `/api` 处理方式要说清。
- 前端要改：`VITE_API_URL` 和各模块接口路径。

### 2.3 鉴权

- 现在：
  - 请求头 `authorization` 直接传裸 token（取自 store）。
  - PC 登录走 `GET /userInfo/checkLogin`（query 参数传密码），APP 登录走 `POST /userInfo/userCheckLogin`。
  - PC 登录响应依赖 `result.data.permissionList` 构建动态路由。
- 目标（2026-12-11 认证模块已实现）：
  - 统一使用 `Authorization: Bearer <accessToken>` 请求头。
  - 登录统一为 `POST /auth/login`（返回 `200` 及 `{ accessToken, user, roles, permissionKeys, permissionTree }`）；新增注册 `POST /auth/register`（`201`）与刷新当前用户信息/权限树 `GET /auth/me`（`200`）。
  - 鉴权失败统一 HTTP `401 Unauthorized`（未登录、令牌无效/过期或账号已软删）；无角色/权限统一 HTTP `403 Forbidden`。
  - 权限树字段名为 `permissionTree`（按 `sort`、`id` 排序，节点保留 `permission_key`、`route_path`、`component_path`、`children`），另提供扁平 `permissionKeys` 便于 `v-permission-check` 直接判断。
- 前端要改：
  - PC/APP 登录请求改调 `POST /auth/login`，axios 拦截器改为附带 `Authorization: Bearer <token>`；
  - PC 动态路由与菜单读取 `permissionTree`（按钮指令可直接使用 `permissionKeys`）；
  - 401 跳转登录页、403 跳转无权限页（APP 补齐 401 跳登录处理）。

### 2.4 商品、分类树与图片上传

- 现在：
  - 商品接口分散在 `/productInfo/getListByPage`、`/productInfo/getAllListForPage`、`/productInfo/getListByPageForCategory`、`/productInfo/queryByKeyword`、`/productInfo/findProductById/:id`、`/productInfo/addProductAndImage`、`/productInfo/updateProductInfo/:id`、`/productInfo/deleteById/:id`；分类接口在 `/productClassfication/*`。
  - 分页参数为 `pageIndex`，返回 `{ listData, totalCount, pageCount }`；图片字段名为 `photoList`；分类外键字段拼写为 `classfication_id`，且商品分类为一级扁平结构。
- 目标（2026-12-14 商品模块已实现）：
  - 分类接口统一为 REST：
    - `GET /classifications/tree`（`@Public()`，完整多级分类树，含 `parent_id`、`sort`、`children`）
    - `GET /classifications`（`@Public()`，分页与模糊查询）、`GET /classifications/:id`（`@Public()`）
    - `POST /classifications`（`productClassfication:add`）、`PATCH /classifications/:id`（`productClassfication:update`）、`DELETE /classifications/:id`（`productClassfication:deleteById`，存在子分类或商品返回 `409`）
  - 商品与图片接口统一为 REST：
    - `GET /products`（`@Public()`，合并全部列表/分类/关键词/价格区间/排序筛选，支持 `classification_id` 自动包含子分类）
    - `GET /products/:id`（`@Public()`，历史商品引用已软删分类时 `classification` 返回 `null`）
    - `POST /products`（`productInfo:add`）、`PATCH /products/:id`（`productInfo:update`）、`DELETE /products/:id`（`productInfo:deleteById`，级联软删图片）
    - `POST /products/:id/photos`（`productInfo:update`，`multipart/form-data` 字段名 `files`，最多 9 张，返回 `ProductPhotoDto[]`，静态访问前缀 `/uploads/...`）
    - `DELETE /products/:id/photos/:photoId`（`productInfo:update`，软删单张图片）
  - 统一分页参数改为 `page` / `pageSize`，响应 `data` 为 `{ items, total, page, pageSize, totalPages }`；商品字段使用 `classification_id`、`classification`、`photos`。
- 前端要改：
  - PC/APP 列表分页参数与返回值字段切换为 `page`/`pageSize` 与 `items`/`total`/`totalPages`；
  - 商品表单与详情读取 `classification_id` / `classification` / `photos`，分类选择器可升级消费 `/classifications/tree`（如 `el-cascader` / `el-tree-select`）；
  - PC 商品编辑页拆分为先保存商品主体（`POST /products` 或 `PATCH /products/:id`），再调用 `POST /products/:id/photos`（字段 `files`）上传图片。
  - 商品新建/编辑表单新增可选非负整数 `stock`（默认 `0`），商品列表与详情读取 `stock` 展示库存与售罄状态。

### 2.5 订单模块、库存扣减与 6 状态机

- 现在：
  - APP 下单调 `POST /orderInfo/add`（客户端直接传 `order_total_amount`、`order_status`、含 `product_price` 的 `productList`），查订单调 `GET /orderInfo/getOrderListForUser`；PC 端调 `GET /orderInfo/getListByPage` 与 `DELETE /orderInfo/deleteById/:id`（按自增 `id` 定位），状态仅 `'0'`–`'3'` 字符串。
- 目标（2026-12-22 订单模块已实现）：
  - 对外统一以不透明唯一订单号 `order_no` 定位订单，响应不再暴露内部自增 `id`；`order_status` 返回数字 `0..5`（`0` 待付款、`1` 待发货、`2` 已发货、`3` 已退货、`4` 已完成、`5` 已取消）并附带 `order_status_label` 与 `pay_at` / `ship_at` / `return_at` / `finish_at` / `cancel_at`；`product_count` 返回整数。
  - 买家侧接口（JWT 鉴权，严格隔离本人订单，他人订单返回 `404`）：
    - `POST /orders`（仅传 `{ address_id, items: [{ product_id, product_count }] }`，服务端原子扣库存并权威计价；库存不足返回 `409 Conflict`）
    - `GET /orders`、`GET /orders/:orderNo`
    - `POST /orders/:orderNo/pay`（`0 -> 1`）、`POST /orders/:orderNo/cancel`（`0/1 -> 5` 回补库存）、`POST /orders/:orderNo/confirm`（`2 -> 4`）、`POST /orders/:orderNo/return`（`2 -> 3` 回补库存）
  - 管理侧接口（RBAC 权限）：
    - `GET /admin/orders`、`GET /admin/orders/:orderNo`（`orderInfo:getListByPage`）
    - `POST /admin/orders/:orderNo/ship`（`1 -> 2`）、`POST /admin/orders/:orderNo/cancel`（`0/1 -> 5` 回补库存）（`orderInfo:update`）
    - `DELETE /admin/orders/:orderNo`（`orderInfo:deleteById`，仅允许软删终态 `3`/`4`/`5`，非终态返回 `409`）
- 前端要改：
  - APP 结算页改为调用 `POST /orders`（不再上传前端计算的 `order_total_amount` / `product_price` / `order_status`），下单后跳转支付调用 `POST /orders/:orderNo/pay`，并对 `409` 库存不足给出明确提示；
  - APP 我的订单页与 PC 订单列表改为消费数字 `order_status`（`0..5`）和 `order_no`，补齐发货、取消、确认收货、退货操作按钮，删除按钮改为调用 `DELETE /admin/orders/:orderNo`。

### 2.6 购物车模块与结算下单

- 现在：
  - APP 购物车调用旧路径 `/shoppingCar/*`，勾选状态使用 `0`/`1` 数字，结算时由前端汇总商品数组再调用下单接口并单独清购物车。
- 目标（2026-12-24 第 5 周已完成）：
  - 购物车接口统一为 REST（JWT 鉴权，严格隔离当前用户）：
    - `GET /cart`：返回 `{ items, total_count, selected_count, selected_total_amount }`，每项附带最新单价、库存、首图 `cover_img`、`product_deleted` 与布尔 `selected`；
    - `POST /cart/items`（`{ product_id, count }`）：同商品自动合并累加数量并默认勾选，超库存返回 `409`；
    - `PATCH /cart/items/:id`（`{ count?, selected? }`）：修改数量或勾选状态；
    - `DELETE /cart/items/:id`：软删除单条购物车项。
  - 结算下单新增 `POST /orders/from-cart`（`{ address_id, cart_item_ids? }`）：单事务内完成锁购物车 → 原子扣库存 → 建单 → 软删已购项，并自动投递 30 分钟超时未支付自动取消任务（原 `POST /orders` 保持兼容）。
- 前端要改：APP 购物车页切换至 `/cart` 与 `/cart/items` REST 接口，布尔值处理 `selected`；购物车结算按钮改为直接调用 `POST /orders/from-cart`，不再由前端二次调用删除购物车。

### 2.7 收货地址模块

- 现在：
  - APP 调用旧路径 `/userAddress/add`、`/userAddress/edit`、`/userAddress/getAllListForUser`、`/userAddress/getDetailById`、`/userAddress/getDefaultAddress`、`/userAddress/getCheckedAddress`、`/userAddress/deleteById`；
  - `is_default_address` 与 `is_checked` 使用 `0`/`1` 数字，`getDefaultAddress` / `getCheckedAddress` 返回数组（空数组表示未设置），列表页切换选中地址时回传整条地址对象调 `edit`。
- 目标（2026-12-25 `address` 模块已完成）：
  - 收货地址接口统一为 REST（JWT 鉴权，严格隔离当前用户，非本人资源统一返回 `404`）：
    - `GET /addresses`：返回当前用户全部有效地址列表 `AddressDto[]`（按 `is_default_address DESC, is_checked DESC, create_at DESC, id DESC` 排序）；
    - `GET /addresses/default`、`GET /addresses/checked`：直接返回单条 `AddressDto | null`（未设置时 `data` 为 `null`，不再包单元素数组）；
    - `GET /addresses/:id`：返回单条 `AddressDto`；
    - `POST /addresses`、`PATCH /addresses/:id`：新增与部分更新收货地址（`is_default_address`、`is_checked` 统一为布尔值；设为 `true` 时同事务自动清除该用户其他地址对应标记；单用户上限 50 条）；
    - `POST /addresses/:id/default`、`POST /addresses/:id/check`：一键设为默认/当前选中结算地址；
    - `DELETE /addresses/:id`：软删除单条收货地址，保留历史订单引用，返回 `{ id, deleted: true }`。
- 前端要改：APP 地址列表、编辑页与下单确认页（`AddressList.vue` / `NewAddress.vue` / `OrderPay.vue`）切换至 `/addresses` REST 路径，布尔值处理 `is_default_address` 与 `is_checked`，`default`/`checked` 按单对象或 `null` 消费，选中地址直接调用 `POST /addresses/:id/check`。

### 2.8 用户管理、个人头像与找回密码

- 现在：
  - PC 端用户管理调用 `/userInfo/getListByPage`、`/userInfo/findById/:id`、`/userInfo/add`、`/userInfo/update/:id`、`/userInfo/deleteById/:id`，头像上传调 `POST /userInfo/uploadUserAvatar` 传 JSON `base64`；角色分配调 `/userRoleInfo/getUserRoleByUserId` 与 `PUT /userRoleInfo/saveRoleData/:user_id`（负载 `{ roleList }`）。
  - APP 端 `My.vue` 上传头像调 `POST /api/userInfo/editUserAvater`（`multipart/form-data` 字段 `avatar`），“编辑资料”按钮与登录页“忘记密码”链接尚未对接接口。
- 目标（2026-12-28 `user` 模块已完成）：
  - **用户自助（JWT 鉴权）**：
    - `PATCH /users/me`：更新当前用户 `nick_name` / `telephone` / `email` / `avatar`，返回 `SafeUserDto`；
    - `POST /users/me/avatar`：`multipart/form-data`（字段 `avatar`）上传并更新头像，返回 `SafeUserDto`；
    - `POST /users/me/password`：传 `{ current_password, new_password }` 修改密码（旧密码错误返回 `400` 避免误触 401 登出）。
  - **找回密码（`@Public()`）**：
    - `POST /users/password-reset/request`（`{ account }`）：统一返回 `{ accepted: true }` 防枚举，向绑定邮箱发送含 `?token=` 的 30 分钟一次性链接；
    - `POST /users/password-reset/confirm`（`{ token, new_password }`）：校验令牌并更新密码。
  - **管理端用户与角色（RBAC 鉴权）**：
    - `GET /admin/users`（`page`/`pageSize`/`account`/`telephone`，返回 `{ items, total, page, pageSize, totalPages }`，每项聚合有效 `roles: [{ id, role_name }]`）、`GET /admin/users/:id`（`userInfo:getListByPage`）；
    - `POST /admin/users`（`userInfo:add`，支持可选 `role_ids`，未传时自动绑定默认普通用户角色 `id=2`）；
    - `PATCH /admin/users/:id`、`POST /admin/users/avatar`（`userInfo:update`，改为 `multipart/form-data` 字段 `avatar`，返回 `{ url }`）；
    - `DELETE /admin/users/:id`（`userInfo:deleteById`，禁删当前登录账号 `409`，软删后目标 JWT 即时失效）；
    - `GET /admin/users/:id/roles`、`PUT /admin/users/:id/roles`（`userRoleInfo:saveRoleData`，请求体 `{ role_ids: number[] }`，返回最新 `[{ id, role_name }]`）。
- 前端要改：
  - PC `UserInfoList.vue` / `AddUserInfo.vue` / `EditUserInfo.vue` 切换至 `/admin/users` REST 路径与统一分页结构；`vue-cropper` 改为 `getCropBlob` + `FormData`（字段 `avatar`）调用 `POST /admin/users/avatar` 取 `data.url`；`AuthRole.vue` 切换至 `GET/PUT /admin/users/:id/roles` 并传 `{ role_ids }`；
  - APP `My.vue` 头像上传切换至 `POST /users/me/avatar` 取 `data.avatar`，后续可按需接入 `PATCH /users/me`、`POST /users/me/password` 与找回密码页面。

### 2.9 RBAC 角色与权限管理模块

- 现在：
  - PC 端角色管理调用 `/roleInfo/getListByPage`、`/roleInfo/getAllList`、`/roleInfo/findById/:id`、`/roleInfo/add`、`/roleInfo/update/:id`、`/roleInfo/deleteById/:id`；
  - 角色授权调用 `GET /rolePermissionInfo/getPermissionListByRoleId/:role_id` 与 `PUT /rolePermissionInfo/savePermission/:role_id`（负载拼写为 `{ permisssionIdList }`）；
  - 权限管理调用 `/permissionInfo/getPermissionTreeData`、`/permissionInfo/findById/:id`、`/permissionInfo/add`、`/permissionInfo/update/:id`、`/permissionInfo/deleteById/:id`。
- 目标（2026-12-29 `rbac` 模块已完成）：
  - **角色管理与授权（RBAC 鉴权）**：
    - `GET /admin/roles`（`roleInfo:getListByPage`，`page`/`pageSize`/`role_name`，返回 `{ items, total, page, pageSize, totalPages }`）、`GET /admin/roles/:id`（`roleInfo:getListByPage`）；
    - `GET /admin/roles/all`（`roleInfo:getListByPage` **或** `userRoleInfo:saveRoleData`，返回 `[{ id, role_name }]` 供角色管理与用户分配角色复用）；
    - `POST /admin/roles`（`roleInfo:add`，重名返 `409`）、`PATCH /admin/roles/:id`（`roleInfo:update`，重名返 `409`）；
    - `DELETE /admin/roles/:id`（`roleInfo:deleteById`，级联软删关联用户角色与角色权限，内置默认买家角色 `id=2` 与防自锁返 `409`）；
    - `GET /admin/roles/:id/permissions`、`PUT /admin/roles/:id/permissions`（`rolePermissionInfo:savePermission`，请求体修正为 `{ permission_ids: number[] }`，返回 `{ role_id, permission_ids, permissions }`，防自锁返 `409`）。
  - **权限树与权限管理（RBAC 鉴权）**：
    - `GET /admin/permissions/tree`（`permissionInfo:getPermissionTreeData` **或** `rolePermissionInfo:savePermission`，返回按 `sort/id` 排序的多级权限树）；
    - `GET /admin/permissions/:id`（`permissionInfo:getPermissionTreeData`）；
    - `POST /admin/permissions`（`permissionInfo:add`，`parent_id` 支持 `0` 或 `null` 表示根节点，`permission_key` 冲突返 `409`）；
    - `PATCH /admin/permissions/:id`（`permissionInfo:update`，含父级防环 `400`、冲突与防自锁 `409`）；
    - `DELETE /admin/permissions/:id`（`permissionInfo:deleteById`，有子权限或防自锁返 `409`，无子权限级联软删关联 `role_permission_info`）。
- 前端要改：
  - PC `RoleInfoList.vue` / `AddRoleInfo.vue` / `EditRoleInfo.vue` / `AuthRole.vue` 切换至 `/admin/roles` 与 `/admin/roles/all` REST 路径及统一分页结构；其中 `EditRoleInfo.vue` 调用 `PATCH /admin/roles/:id` 时仅在路径参数传 `id`，请求体移除 `id`（仅提交 `{ role_name }`，后端已开启白名单严格校验）；
  - `AssignPermission.vue` 切换至 `GET/PUT /admin/roles/:id/permissions`，读取 `data.permission_ids` 回显勾选，提交 `{ permission_ids }` 替代旧拼写 `permisssionIdList`；
  - `PermissionInfoList.vue` / `EditPermissionInfo.vue` / `AssignPermission.vue` 切换至 `/admin/permissions/tree` 与 `/admin/permissions` REST 路径，排序列字段从 `order` 修正为 `sort`；权限树节点不再返回旧版 `label` / `value` 兼容字段，前端树选择器需改由 `permission_name` / `id` 映射（如 `props: { label: 'permission_name', value: 'id', children: 'children' }`）。

### 2.10 全后端 API 命名统一为小驼峰（`camelCase`）（联调前专项）

- 现状：当前新 Nest 后端业务字段沿用旧库与旧前端习惯的 `snake_case`（如 `role_name`、`role_ids`、`permission_ids`、`nick_name`、`product_name`、`address_id`、`cart_item_ids`），而分页与认证顶层字段使用了 `camelCase`（`pageSize`、`totalPages`、`accessToken`、`permissionKeys`、`permissionTree`），存在命名风格混用。
- 目标：在剩余业务模块（`post`、`comment`）迁移完成、正式切换 `shoppingstore-pc` 与 `shoppingstore-app` 联调之前，**单开一次跨模块规范化 PR**，将全部接口的请求参数、请求体与响应体统一为标准 `camelCase`（如 `permissionIds`、`roleIds`、`roleName`、`nickName`、`addressId`、`productId` 等），避免逐模块局部修改造成接口契约分裂。
- 实施范围：覆盖 `auth`、`user`、`rbac`、`product`、`cart`、`address`、`order`、`post`、`comment` 的 DTO、序列化映射、Swagger 文档、单测/E2E 与本文档联调清单；前端联调阶段直接按统一后的 `camelCase` 契约一次性对接。

## 3. 持续补充规则

- 后端开发中发现新的前端影响，**先追加到本文件**，不直接改前端。
- 联调阶段按本文档逐条处理，处理完成的项标注日期和对应 PR。
- 需要业务决策的项（时区历史数据、库存初始值）单独标注，不混在纯技术改动里。
