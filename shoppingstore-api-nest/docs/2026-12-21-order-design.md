# 第 4 周：订单模块、库存防超卖与状态机设计 Spec

- **日期**：2026-12-21
- **适用项目**：`shoppingstore-api-nest`
- **风险等级**：高风险（数据库 Phase 6 结构与约束迁移、高并发库存原子扣减与防死锁、订单状态机与库存回补、公共 REST 契约与资源归属/RBAC 鉴权）
- **状态**：已实施（2026-12-22，本机 Phase 6 SQL 迁移、`prisma db pull`、离线单测/E2E 与真实 MySQL 并发集成测试均已通过）

---

## 1. 背景、目标与非目标

### 背景
`shoppingstore-api-nest` 已完成第 1–3 周交付（数据库 Phase 1–5、Prisma 7、JWT + RBAC 鉴权底座、商品与多级分类树、图片上传、全局统一响应拦截器、全文 ngram 与排序索引优化），现进入 `shoppingstore-api-nest/docs/roadmap.md` 第 4 周核心里程碑——**订单模块迁移与库存防超卖体系**。

### 目标
1. **数据库 Phase 6 迁移（`phase6-order-stock.sql` + 只读校验 `phase6-order-stock-verify.sql`）**：
   - `product_info` 新增 `stock INT NOT NULL DEFAULT 0` + `CHECK (stock >= 0)`，存量 44 条商品一次性回填为 `100`（并用 `update_at = update_at` 避免刷新历史修改时间）。
   - `order_detail_info.product_count` 由 `VARCHAR(255)` 迁移为 `INT NOT NULL DEFAULT 1` + `CHECK (product_count > 0)`。
   - `order_info` 新增 `finish_at DATETIME NULL` 与 `cancel_at DATETIME NULL` 履约时间列，保留 Phase 1 既有 `order_no`、`order_status`（`VARCHAR` 写入源）、`order_status_code`（`STORED` 生成列只读）及 `pay_at` / `ship_at` / `return_at`。
   - 同步 `prisma/schema.prisma`、`docs/database-schema.md`、`docs/database-recovery.md`、`docs/db-design/README.md`、`docs/db-design/2026-12-10-structure-fixes.md`。
2. **商品模块库存增量支持**：
   - `ProductItemDto`、`CreateProductDto`、`UpdateProductDto` 及 `ProductService` / `ProductRepository` 同步接入 `stock` 字段，支持查看与维护库存。
3. **订单模块核心实现（`src/order/`，Controller / Service / Repository / Domain 分层）**：
   - **对外订单号**：应用层生成不透明唯一订单号 `SO` + 32 位无连字符 UUID（34 字符，≤ 40），对外所有订单路由与响应统一使用 `order_no`，不暴露内部自增 `order_info.id`；数据库触发器 `trg_order_info_order_no_bi` 保留作旧写入兜底。
   - **下单事务与防超卖**：在 `prisma.$transaction` 内按严格锁序完成收货地址归属校验 → 商品按 `product_id ASC` 顺序原子条件扣减库存（`UPDATE product_info SET stock = stock - ? WHERE id = ? AND is_del = 0 AND stock >= ?`）→ 服务端权威计价（按分整数运算防浮点精度漂移）→ 建 `order_info` 与 `order_detail_info`。
   - **订单状态机（6 状态兼容模型）**：保留历史 `0–3`（`0` 待付款、`1` 待发货、`2` 已发货、`3` 已退货）并扩展 `4` 已完成、`5` 已取消；提供买家侧（下单、列表、详情、模拟支付、取消、确认收货、退货）与管理侧（全量列表、详情、发货、取消、终态软删）完整接口，取消/退货在行锁保护下原子回补库存，严防并发双回补。
4. **并发防超卖验证与事务隔离级别记录**：
   - 保持 `pnpm test` 与 `pnpm test:e2e` 离线独立运行（不依赖 MySQL 与 `.env`）。
   - 新增真实 MySQL 并发集成测试（`pnpm test:concurrency`），覆盖 50 并发抢购 10 库存、多商品交叉并发防死锁、10 并发取消防双回补三大场景。
   - 产出技术记录文档 `docs/db-design/2026-12-21-order-concurrency-and-isolation.md`，结合实测数据说明 MySQL 事务隔离级别、脏读/不可重复读/幻读/丢失更新在本场景的表现与防超卖原理。
5. **联调文档与 Roadmap 同步**：
   - 更新 `docs/db-design/2026-12-10-frontend-integration.md`、`docs/roadmap.md` 与 `shoppingstore-api-nest/README.md`。

### 非目标
- **不迁移**购物车（`cart` / `shopping_car`）、收货地址管理 CRUD（`address` / `user_address`）和商品评价（`product_comment`）。
- **不引入** BullMQ 超时未支付自动取消队列、Redis 缓存、结构化日志 `pino` 或全局异常过滤器（均属第 5 周）。
- **不接入**真实第三方支付网关（支付宝/微信回调）；本轮通过 `POST /orders/:orderNo/pay` 实现受状态机保护的模拟支付。
- **不执行** `order_status` 第二阶段改 `TINYINT` 并删除生成列（按既定路线等前端切换完成后执行）。
- **不修改** `shoppingstore-pc` 与 `shoppingstore-app` 前端源码（接口变化统一登记到前端联调待办文档）。

---

## 2. 已确认业务决策与仓库事实

### 已确认决策（Grilling Handoff）

| 决策项 | 已确认方案 | 反转条件（触发重开） |
|---|---|---|
| 订单状态机编码与履约时间列 | **保留历史 `0–3`（含 `3=退货`）并扩展 `4=已完成`、`5=已取消`，同时给 `order_info` 新增 `finish_at` / `cancel_at` 列** | 需彻底废弃退货状态并改造历史 `order_status = '3'` 数据，或禁止向 `order_info` 新增时间列 |
| `product_info.stock` 默认值与存量回填 | **列定义 `INT NOT NULL DEFAULT 0` + `CHECK (stock >= 0)`；迁移时将存量 44 条商品一次性回填为 `100`（使用 `update_at = update_at` 保护历史修改时间）** | 要求存量商品全部保持 `0`（售罄）等待人工逐条补录，或要求新建商品漏传库存时默认大于 `0` |

### 已核对的仓库事实与约束
- **运行时与模块规范**：ESM + `NodeNext` + TypeScript `strict: true`，所有 TS 源码相对导入必须显式带 `.js` 后缀。
- **数据现状（来自 `backups/before_phase5.sql` 与 `prisma/schema.prisma`）**：
  - `order_info`：72 行，`order_status` 分布为 `'0'`（48）、`'1'`（19）、`'2'`（3）、`'3'`（2）；已具备 `order_no VARCHAR(40) NOT NULL DEFAULT ''`（唯一索引 `uk_order_info_order_no` + `BEFORE INSERT` 触发器 `trg_order_info_order_no_bi`）、只读生成列 `order_status_code TINYINT`（`CAST(order_status AS UNSIGNED)`，`TINYINT` 范围 `-128..127` 可无改动兼容 `'4'`/`'5'`）+ 索引 `idx_order_info_status_code`，以及 `pay_at`、`ship_at`、`return_at`。
  - `order_detail_info`：75 行，`product_count` 当前为 `VARCHAR(255)`，全部值为 `'1'`/`'2'`/`'3'`，无非法非数字或 ≤ 0 值；外键 `order_id` → `order_info.id`、`product_id` → `product_info.id`。
  - `product_info`：44 行，当前无 `stock` 列；带 `is_del` 软删除与 Phase 2 触发器（更新 `is_del` 自动同步 `deleted_at`）、`update_at ON UPDATE CURRENT_TIMESTAMP`。
  - `user_address`：19 行，含 `user_id`、`receiver_name`、`receiver_phone`、`province`、`city`、`area`、`address_detail`、`is_del`。
- **已有权限键（来自 `permission_info`）**：`orderInfo:getListByPage`、`orderInfo:update`、`orderInfo:deleteById`。直接复用现有权限键，无需变更角色权限种子数据。
- **全局基础设施**：`JwtAuthGuard`（默认全接口需登录）、`PermissionsGuard`（校验 `@Permissions`）、`ValidationPipe`（`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`）、`TransformResponseInterceptor`（统一包装 `{ code: 0, data, message: 'ok' }`）。
- **离线测试契约**：`pnpm test` 与 `pnpm test:e2e` 必须在无 MySQL、无 `.env` 环境下独立通过。

---

## 3. 数据库 Phase 6 迁移与回滚方案

### 迁移与校验脚本
- 迁移脚本：`shoppingstore-api-nest/prisma/sql/phase6-order-stock.sql`
- 只读校验脚本：`shoppingstore-api-nest/prisma/sql/phase6-order-stock-verify.sql`

### DDL 与回填步骤（Fail-Fast 预检查先行）
1. **预检查（任何异常即中止，不执行任何 DDL）**：
   - 确认目标表 `product_info`、`order_detail_info`、`order_info` 均存在；
   - 确认 `product_info.stock`、`order_info.finish_at`、`order_info.cancel_at` 均尚未存在，且 `chk_product_info_stock` / `chk_order_detail_count` 均尚未存在；
   - 确认 `order_detail_info.product_count` 当前仍为字符串类型（避免重复执行），且所有行的 `product_count` 严格匹配正整数（`WHERE product_count IS NULL OR CAST(product_count AS BINARY) NOT REGEXP '^[1-9][0-9]*$'` 计数必须为 `0`，同时最大值 ≤ `2147483647`）；
   - 确认 `order_info.order_status` 全部在 `'0'..'5'` 范围内（异常计数为 `0`）。
2. **变更 `product_info` 并回填存量库存**：
   ```sql
   ALTER TABLE product_info
     ADD COLUMN stock INT NOT NULL DEFAULT 0 COMMENT '可售库存' AFTER product_price,
     ADD CONSTRAINT chk_product_info_stock CHECK (stock >= 0);

   -- 一次性将存量商品回填为 100，显式 update_at = update_at 防止触发 ON UPDATE CURRENT_TIMESTAMP
   UPDATE product_info
   SET stock = 100, update_at = update_at;
   ```
3. **变更 `order_detail_info.product_count` 为正整数 `INT` 并加单价非负约束**：
   ```sql
   ALTER TABLE order_detail_info
     MODIFY COLUMN product_count INT NOT NULL DEFAULT 1 COMMENT '购买数量',
     ADD CONSTRAINT chk_order_detail_count CHECK (product_count > 0),
     ADD CONSTRAINT chk_order_detail_price CHECK (product_price >= 0);
   ```
4. **扩展 `order_info` 履约时间列、库存扣减标记与非负金额约束**（不修改 `order_status` 与 `order_status_code` 列定义，避免 MySQL Error 3108；`stock_deducted` 默认 `0` 表示历史未扣库存订单，新单写 `1`，避免取消/退货旧订单凭空增加库存；同时预检查并添加 `order_total_amount >= 0` 与 `order_detail_info.product_price >= 0` 约束）：
   ```sql
   ALTER TABLE order_info
     ADD COLUMN finish_at DATETIME NULL DEFAULT NULL COMMENT '完成时间' AFTER return_at,
     ADD COLUMN cancel_at DATETIME NULL DEFAULT NULL COMMENT '取消时间' AFTER finish_at,
     ADD COLUMN stock_deducted TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已扣减库存：0历史未扣 1已扣库存' AFTER cancel_at,
     ADD CONSTRAINT chk_order_info_total_amount CHECK (order_total_amount >= 0);
   ```

### 执行顺序与校验标准
1. 停写后执行私有备份到 `shoppingstore-api-nest/backups/before_phase6.sql`（`.gitignore` 已忽略，禁止提交）。
2. 使用 `root`（或具备 DDL 权限的迁移账号）执行 `phase6-order-stock.sql`。
3. 执行只读校验 `phase6-order-stock-verify.sql`，断言：
   - `product_info.stock` 为 `int`、`IS_NULLABLE = 'NO'`、`COLUMN_DEFAULT = '0'`、`chk_product_info_stock` 存在且无负库存；
   - `order_detail_info.product_count` 为 `int`、`IS_NULLABLE = 'NO'`、`COLUMN_DEFAULT = '1'`、`chk_order_detail_count` 存在且无 ≤ 0 记录；
   - `order_info.finish_at` 与 `order_info.cancel_at` 均为 `datetime`、`IS_NULLABLE = 'YES'`；
   - 三张核心表行数 > 0，输出摘要（存量商品数、库存最小值/最大值、订单明细数、订单各状态分布）供核对（不硬编码固定历史行数，保证后续备份恢复可复用）。
4. 运行 `pnpm prisma:pull` 与 `pnpm prisma:generate`，核对 `prisma/schema.prisma` 仅新增预期字段（并注意检查 `order_status_code` 注释保留说明）。
5. 同步更新 `docs/database-recovery.md` 追加 Phase 6 恢复步骤。

### 部分失败与回滚边界
- **DDL 中途失败**：MySQL 8 单条 `ALTER TABLE` 原子提交，但脚本含 3 条独立 DDL + 1 条 `UPDATE`。若中途失败，保持停写并用 `SHOW CREATE TABLE` 定位已完成步骤，再决定从 `before_phase6.sql` 恢复或续跑剩余语句。
- **原地回滚**（仅限未产生需要保留的新库存/完成取消时间数据时）：
  - `order_info` 删除 `chk_order_info_total_amount`、`stock_deducted`、`cancel_at`、`finish_at`；
  - `order_detail_info` 删除 `chk_order_detail_price`、`chk_order_detail_count` 并 `MODIFY COLUMN product_count VARCHAR(255) NOT NULL`；
  - `product_info` 删除 `chk_product_info_stock` 并 `DROP COLUMN stock`。
- **已有新业务写入后回滚**：删列将永久丢失真实库存与完成/取消时间，必须先备份再从 `before_phase6.sql` 恢复。

---

## 4. 架构设计、目录结构与并发模型

### 模块与文件规划
```text
shoppingstore-api-nest/
├── prisma/
│   ├── schema.prisma                                      # 同步 stock / product_count(Int) / finish_at / cancel_at
│   └── sql/
│       ├── phase6-order-stock.sql                         # Phase 6 迁移脚本
│       └── phase6-order-stock-verify.sql                  # Phase 6 只读校验脚本
├── src/
│   ├── app.module.ts                                      # 引入 OrderModule
│   ├── product/                                           # 增量接入 stock 字段（DTO / Repository / Service / 单测）
│   └── order/
│       ├── order.module.ts                                # 注册控制器、服务与仓储
│       ├── domain/
│       │   ├── order-status.enum.ts                       # OrderStatus (0..5) 与中文标签映射
│       │   ├── order-state-machine.ts                     # 纯函数：状态转换校验、目标状态、时间戳字段、是否回补库存
│       │   ├── order-state-machine.spec.ts
│       │   ├── order-no.util.ts                           # 纯函数：generateOrderNo() 与 ORDER_NO_REGEX 校验
│       │   ├── order-no.util.spec.ts
│       │   ├── money.util.ts                              # 纯函数：以分(integer cents)计算行小计与订单总金额，防浮点误差与 DECIMAL(10,2) 溢出
│       │   └── money.util.spec.ts
│       ├── dto/
│       │   ├── create-order.dto.ts                        # { address_id, items: [{ product_id, product_count }] }
│       │   ├── query-order.dto.ts                         # 用户侧分页/状态/单号筛选 DTO
│       │   ├── query-admin-order.dto.ts                   # 管理侧扩展 user_id 筛选 DTO
│       │   └── order-response.dto.ts                      # OrderDetailDto / OrderListItemDto / AdminOrderListItemDto / DeleteOrderResponseDto
│       ├── pipes/
│       │   ├── parse-order-no.pipe.ts                     # 路由参数 :orderNo 校验管道（^[A-Za-z0-9_-]{1,40}$，非法抛 400）
│       │   └── parse-order-no.pipe.spec.ts
│       ├── controllers/
│       │   ├── order.controller.ts                        # /orders（买家侧）
│       │   └── admin-order.controller.ts                  # /admin/orders（管理侧 RBAC）
│       ├── services/
│       │   ├── order.service.ts                           # 业务编排、状态机执行、越权隔离、DTO 映射、订单号冲突重试
│       │   └── order.service.spec.ts
│       └── repositories/
│           ├── order.repository.ts                        # Prisma 事务、原子扣减/回补库存、行锁、分页与详情查询
│           └── order.repository.spec.ts
├── test/
│   ├── order.e2e-spec.ts                                  # 离线 HTTP E2E（mock Prisma）
│   └── order-concurrency.integration-spec.ts              # 真实 MySQL 并发防超卖 / 防死锁 / 防双回补集成测试
├── vitest.config.concurrency.ts                           # 并发集成测试专用配置（由 pnpm test:concurrency 触发）
└── docs/
    ├── 2026-12-21-order-design.md                         # 实施完成后归档的模块设计文档
    └── db-design/
        └── 2026-12-21-order-concurrency-and-isolation.md  # 事务隔离级别、脏读/幻读/丢失更新与实测并发报告
```

### 核心并发与防死锁模型

#### 1. 下单原子扣库存（消除 TOCTOU 超卖）
严禁“先 `SELECT stock` 再 `UPDATE`”。在 `prisma.$transaction` 内按以下确定性步骤执行：
1. **入参规范化**：校验 `items` 非空（1–50 项）、不含重复 `product_id`（重复直接抛 `400 BadRequestException('订单商品明细不能包含重复商品')`），随后将 `items` 按 **`product_id ASC`** 排序。
2. **锁定并校验收货地址**：
   ```sql
   SELECT id FROM user_address
   WHERE id = ? AND user_id = ? AND is_del = 0
   FOR SHARE
   ```
   结果为空则抛 `400 BadRequestException('收货地址不存在或无权使用')`（避免下单过程中地址被并发软删，同时阻止横向越权借用他人地址）。
3. **按 `product_id ASC` 逐项原子条件扣减库存**：
   ```sql
   UPDATE product_info
   SET stock = stock - ?
   WHERE id = ? AND is_del = 0 AND stock >= ?
   ```
   （不覆写 `product_info.updated_by`，避免买家下单覆盖后台商品最后编辑人审计列。）
   - `UPDATE` 走 InnoDB **当前读**并获取该主键行排他锁（X Lock），并发事务在同一商品行上严格串行排队，彻底杜绝超卖。
   - 若某项受影响行数为 `0`：立刻查询该商品现状（`SELECT id, is_del, stock FROM product_info WHERE id = ?`）：
     - 不存在或 `is_del = 1` → 抛 `400 BadRequestException('商品不存在或已下架')`；
     - 存在且 `is_del = 0` 但库存不足 → 抛 `409 ConflictException('商品库存不足')`。
   - 抛出异常立即中止回调并回滚整个 `$transaction`，同笔订单中此前已扣减的其他商品库存一并原子回滚。
4. **服务端权威计价**：
   - 紧随扣减后在同一事务内读取这批商品的 `id, product_price`（因本事务已更新并持有这些行的 X 锁，直接读到与扣减一致的最新版本，彻底免疫客户端伪造价格与并发改价竞态）。
   - 用 `money.util.ts` 将 `product_price` 转为整数分计算每项小计与 `order_total_amount`；若总额超过 `99999999.99`（`DECIMAL(10, 2)` 上限），抛 `400 BadRequestException('订单总金额超出系统上限')` 并回滚。
5. **写入订单与明细**：
   - 生成 `order_no = generateOrderNo()`（`SO` + 32 位小写十六进制 UUID），写入 `order_info`（`order_status: '0'`，`order_status_code` 由 MySQL 自动生成为 `0`，**绝不向 `order_status_code` 传值**，防止 MySQL 3105 错误）。
   - 写入全部 `order_detail_info`（`product_count` 为 `number`，`product_price` 为下单时刻权威单价快照）。
   - 如极端低概率发生 `uk_order_info_order_no` 唯一键冲突（同时兼容识别 Prisma `P2002` 与 `@prisma/adapter-mariadb` 原始错误码 `1062`），外层重试整个事务（最多 3 次；上次失败事务已完整回滚，不存在重复扣库存）。

#### 2. 状态流转与库存回补（防并发双回补）
所有状态流转（`pay` / `ship` / `confirm` / `cancel` / `return`）均在 `prisma.$transaction` 内执行：
1. **对订单行加排他锁**：
   ```sql
   SELECT id, order_no, user_id, order_status, order_status_code
   FROM order_info
   WHERE order_no = ? AND is_del = 0
   FOR UPDATE
   ```
   - 不存在 → 抛 `404 NotFoundException('订单不存在')`。
   - 买家侧接口若 `user_id !== currentUser.userId` → 统一抛 `404 NotFoundException('订单不存在')`（不返回 `403`，防止通过响应差异枚举他人订单号）。
2. **状态机校验**：调用纯函数 `assertOrderTransition(currentStatus, action)`，非法流转抛 `409 ConflictException`（携带清晰原因，如“当前订单状态为已取消，不允许执行支付操作”）。
3. **更新订单状态与履约时间**：写 `order_status`（数字字符串 `'1'`/`'2'`/`'3'`/`'4'`/`'5'`）、对应时间列（`pay_at` / `ship_at` / `return_at` / `finish_at` / `cancel_at`）与 `updated_by`。
4. **按需回补库存（`cancel` / `return`）**：
   - 仅当目标订单 `stock_deducted = 1`（实际扣过库存的新订单）时执行回补；历史未扣库存订单（`stock_deducted = 0`）仅完成状态流转与时间戳记录，绝不凭空增加库存；
   - 读取该订单下未软删的 `order_detail_info`，按 **`product_id ASC`** 排序；
   - 逐项执行 `UPDATE product_info SET stock = stock + ? WHERE id = ?`（即使商品下单后已被后台软删，仍照常回补该行库存，不阻塞合法取消/退货；同样不覆盖 `product_info.updated_by`）。
   - 因第 1 步持有 `order_info` 行 X 锁，并发的第二个取消请求在锁释放后读到 `order_status = '5'`，直接命中状态机拒绝返回 `409`，**绝不重复回补库存**。

#### 3. 全局锁序 DAG（结构性防死锁）
跨全部写事务保持单向锁序，无环路：
- 下单：`user_address (FOR SHARE)` → `product_info (id ASC, X Lock)` → 插入新 `order_info` / `order_detail_info`
- 取消 / 退货：`order_info (X Lock)` → `product_info (id ASC, X Lock)`
- 支付 / 发货 / 确认收货 / 软删终态订单：`order_info (X Lock)`
- 商品编辑（已有）：`product_info (X Lock)` → `product_classfication (FOR SHARE)`

任何两个并发事务都不会出现相反加锁顺序，消除 AB-BA 死锁（并发集成测试中实测验证 0 次 MySQL 1213 死锁）。

---

## 5. 公共 API 契约、状态机与权限边界

所有接口均由全局 `TransformResponseInterceptor` 包裹为 `{ code: 0, data, message: 'ok' }`；所有路径参数 `:orderNo` 由 `ParseOrderNoPipe` 校验（`^[A-Za-z0-9_-]{1,40}$`），非法格式直接返回 `400 Bad Request`；动作类 `POST` 接口（`pay` / `cancel` / `confirm` / `return` / `ship`）显式标注 `@HttpCode(HttpStatus.OK)` 返回 `200`。

### 5.1 订单状态枚举与转换矩阵

| 状态码 (`order_status`) | 枚举名 | 中文标签 (`order_status_label`) | 允许流转动作 → 目标状态 | 对应时间列 | 是否回补库存 |
|---|---|---|---|---|---|
| `0` | `PENDING_PAYMENT` | `待付款` | `pay` → `1`；`cancel` / `adminCancel` → `5` | `pay_at` / `cancel_at` | 仅取消回补 |
| `1` | `PENDING_SHIPMENT` | `待发货` | `ship` → `2`；`cancel` / `adminCancel` → `5` | `ship_at` / `cancel_at` | 仅取消回补 |
| `2` | `SHIPPED` | `已发货` | `confirm` → `4`；`return` → `3` | `finish_at` / `return_at` | 仅退货回补 |
| `3` | `RETURNED` | `已退货` | 终态（仅管理端可软删） | `return_at` | — |
| `4` | `COMPLETED` | `已完成` | 终态（仅管理端可软删） | `finish_at` | — |
| `5` | `CANCELLED` | `已取消` | 终态（仅管理端可软删） | `cancel_at` | — |

### 5.2 买家侧订单接口（`/orders`，需登录 JWT，严格限本人订单）

| 方法与路径 | 鉴权 | 入参 | 成功响应（`data`） |
|---|---|---|---|
| `POST /orders` | JWT | Body：`{ address_id: 正整数, items: [{ product_id: 正整数, product_count: 1..9999 }] }`（1–50 项，无重复 `product_id`） | HTTP `201`，`OrderDetailDto` |
| `GET /orders` | JWT | Query：`order_status?`（`0..5`）、`order_no?`（trim 后模糊/精确匹配，最大 40 字符）、`page?`（默认 1）、`pageSize?`（默认 10，最大 100） | HTTP `200`，`PaginatedResponseDto<OrderDetailDto>`（按 `create_at DESC, id DESC` 排序） |
| `GET /orders/:orderNo` | JWT | Param：`orderNo` | HTTP `200`，`OrderDetailDto` |
| `POST /orders/:orderNo/pay` | JWT | Param：`orderNo` | HTTP `200`，更新后 `OrderDetailDto`（`0 -> 1`） |
| `POST /orders/:orderNo/cancel` | JWT | Param：`orderNo` | HTTP `200`，更新后 `OrderDetailDto`（`0/1 -> 5` + 回补库存） |
| `POST /orders/:orderNo/confirm` | JWT | Param：`orderNo` | HTTP `200`，更新后 `OrderDetailDto`（`2 -> 4`） |
| `POST /orders/:orderNo/return` | JWT | Param：`orderNo` | HTTP `200`，更新后 `OrderDetailDto`（`2 -> 3` + 回补库存） |

### 5.3 管理侧订单接口（`/admin/orders`，需登录 JWT + RBAC `@Permissions`）

| 方法与路径 | 权限 | 入参 | 成功响应（`data`） |
|---|---|---|---|
| `GET /admin/orders` | `@Permissions('orderInfo:getListByPage')` | Query：`order_status?`（`0..5`）、`order_no?`、`user_id?`（正整数）、`page?`、`pageSize?` | HTTP `200`，`PaginatedResponseDto<AdminOrderDetailDto>` |
| `GET /admin/orders/:orderNo` | `@Permissions('orderInfo:getListByPage')` | Param：`orderNo` | HTTP `200`，`AdminOrderDetailDto` |
| `POST /admin/orders/:orderNo/ship` | `@Permissions('orderInfo:update')` | Param：`orderNo` | HTTP `200`，更新后 `AdminOrderDetailDto`（`1 -> 2`） |
| `POST /admin/orders/:orderNo/cancel` | `@Permissions('orderInfo:update')` | Param：`orderNo` | HTTP `200`，更新后 `AdminOrderDetailDto`（`0/1 -> 5` + 回补库存） |
| `DELETE /admin/orders/:orderNo` | `@Permissions('orderInfo:deleteById')` | Param：`orderNo` | HTTP `200`，`{ order_no, deleted: true }`（仅限终态 `3`/`4`/`5`，级联软删明细） |

### 5.4 商品模块增量契约变更（向后兼容扩展）
- `ProductItemDto`：新增 `stock: number`（非负整数）。
- `CreateProductDto`：新增可选 `stock?: number`（整数，`0..99999999`，缺省 `0`；上限留足安全余量，避免取消/退货回补库存时触发 32 位有符号 `INT` 溢出）。
- `UpdateProductDto`：新增可选 `stock?: number`（整数，`0..99999999`）；仅传 `{ stock: 50 }` 视为有效非空 PATCH。
- 既有消费方若忽略未知字段则零破坏；前端联调待办同步记录商品展示库存与售罄态。

### 5.5 订单响应结构与历史脏数据兼容
`OrderDetailDto`（隐藏 `id`、`is_del`、`deleted_at`、`created_by`、`updated_by`、`deleted_by`）：
```json
{
  "order_no": "SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c",
  "order_status": 0,
  "order_status_label": "待付款",
  "order_total_amount": 356,
  "address": {
    "id": 3,
    "receiver_name": "张三",
    "receiver_phone": "13800138000",
    "province": "广东省",
    "city": "深圳市",
    "area": "南山区",
    "address_detail": "科技园路 1 号",
    "is_deleted": false
  },
  "items": [
    {
      "product_id": 1,
      "product_name": "三只松鼠大礼包",
      "product_size": "1斤",
      "product_count": 2,
      "product_price": 178,
      "subtotal": 356,
      "product_deleted": false
    }
  ],
  "pay_at": null,
  "ship_at": null,
  "return_at": null,
  "finish_at": null,
  "cancel_at": null,
  "create_at": "2026-12-21T07:00:00.000Z",
  "update_at": null
}
```
- `AdminOrderDetailDto` 在 `OrderDetailDto` 基础上增加 `buyer: { id, account, nick_name }`（隐藏密码与敏感审计列）。
- **历史脏数据兼容与隐私保护**：若历史订单指向已软删的 `user_address` 或 `product_info`，查询时不隐藏订单本身，仍展示既有收货信息/商品名称并通过 `address.is_deleted` 与 `item.product_deleted` 明确标注；**但买家侧全部订单响应均校验 `user_address.user_id === order.user_id`，若历史异常订单关联了他人地址，强制将 `address` 返回 `null` 隐藏全部收货人隐私字段**（仅 RBAC 管理员端保留可见用于排查）。
- **分页快照一致性**：`OrderRepository.findPage` 在单个 `REPEATABLE READ` 事务内执行 `count` + `findMany`，避免并发下单或软删导致 `total` 与 `items` 不一致。

---

## 6. 错误处理与安全矩阵

| 场景 | HTTP 状态码 | 行为与保证 |
|---|---|---|
| 未登录访问 `/orders/*` 或 `/admin/orders/*` | `401 Unauthorized` | `JwtAuthGuard` 拦截 |
| 已登录普通用户访问 `/admin/orders/*` 缺少权限 | `403 Forbidden` | `PermissionsGuard` 拦截 |
| 非法 `orderNo` 格式、`items` 为空/超 50 项/含重复 `product_id`、`product_count <= 0` 或非整数、未知请求体字段、`order_status` 不在 `0..5` | `400 Bad Request` | `ValidationPipe` / 管道拦截 |
| `address_id` 不存在、已软删或归属其他用户 | `400 Bad Request` | 事务回滚，不扣库存、不建单 |
| `items` 中任一商品不存在或已软删 | `400 Bad Request` | 事务回滚，已扣项全部恢复 |
| 订单总金额超过 `99999999.99` | `400 Bad Request` | 事务回滚，不写库 |
| 任一商品库存不足（含并发竞争后不足） | `409 Conflict` | 原子 `UPDATE` 影响 0 行，整单事务回滚，绝不超卖 |
| 非法状态流转（如已取消单再支付、待付款单直接发货、并发二次取消） | `409 Conflict` | 行锁串行校验拒绝，绝不重复回补库存 |
| 管理端尝试删除非终态订单（`0`/`1`/`2`） | `409 Conflict` | 拒绝软删，防止在途订单库存泄漏 |
| 买家访问他人有效 `orderNo` 或不存在/已软删的 `orderNo` | `404 Not Found` | 统一返回“订单不存在”，防止横向越权探测 |
| 极端低概率 `order_no` 唯一索引冲突（`P2002`） | 自动重试（最多 3 次） | 失败事务已回滚，重新生成新单号重试；3 次仍失败抛 `500` |

---

## 7. 测试策略与可重复验收标准

### 验收测试接缝
1. **纯函数与单元测试（`pnpm test`，离线零 MySQL 依赖）**：
   - `order-state-machine.spec.ts`：覆盖全部 `6 × 6` 状态与动作组合、合法目标状态、对应时间列、库存回补标志、非法转换抛 `409`。
   - `order-no.util.spec.ts`：覆盖格式（`SO` + 32 位 hex，长度 34）、多次调用唯一性、`assertValidOrderNo` 合法与非法输入。
   - `money.util.spec.ts`：覆盖 `0.1 + 0.2` / `19.99 * 3` 精度精确性、多行求和与超过 `99999999.99` 上限拦截。
   - `order.service.spec.ts` & `order.repository.spec.ts`：覆盖下单编排、重复商品拒绝、按 `product_id ASC` 排序、库存不足 409 回滚、地址越权/不存在 400、买家越权查/改他人订单 404、`order_no` 唯一键冲突重试、状态机执行与回补、删除非终态订单 409、终态级联软删。
   - 同步补充 `product.service.spec.ts`、`product.repository.spec.ts` 的 `stock` 读写用例。
2. **离线 HTTP E2E 测试（`pnpm test:e2e`，mock Prisma，无需 MySQL 与 `.env`）**：
   - 新增 `test/order.e2e-spec.ts`：覆盖 `/orders` 与 `/admin/orders` 全部路由、统一响应包裹 `{ code: 0, data, message: 'ok' }`、401/403 鉴权、买家越权 404、下单 201 与服务端计价（忽略/拒绝客户端非法字段）、库存不足 409、完整生命周期流转（`0 -> 1 -> 2 -> 4`、`0 -> 5`、`1 -> 5`、`2 -> 3`）与非法流转 409、终态软删 200 与非终态软删 409、Swagger `/docs-json` 包含 `/orders` 与 `/admin/orders` 路径。
   - 同步更新 `test/product.e2e-spec.ts` 验证 `stock` 创建/更新/返回。
3. **真实 MySQL 并发集成测试（`pnpm test:concurrency`，强制连接 `CONCURRENCY_TEST_DATABASE_URL` 指定的独立隔离测试库）**：
   - 新增 `test/order-concurrency.integration-spec.ts`（`vitest.config.concurrency.ts`），启动前校验目标库禁止指向 `shopping_store` 或与 `DATABASE_URL` 同库，每轮创建专属临时用户/地址/商品，仅清理本轮确认创建的订单：
     - **50 并发抢购 10 件库存**：断言成功数 === 10、409 失败数 === 40、最终 `stock === 0`、落库订单数 === 10 且 `order_no` 全唯一；
     - **20 并发多商品交叉下单（`[A,B]` vs `[B,A]`）**：断言 0 次死锁（MySQL 1213）、成功数 === 5、两商品最终 `stock === 0`；
     - **10 并发取消同一待付款订单**：断言恰好 1 次成功、9 次 `409`、库存恰好回补 1 倍（无双回补）；
     - **新旧订单混合取消**：历史未扣库存订单（`stock_deducted = 0`）取消不增加库存，同商品新订单（`stock_deducted = 1`）取消精确回补库存。
4. **数据库迁移与静态检查验收**：
   - 本地备份 `before_phase6.sql` → 执行 `phase6-order-stock.sql` → 执行 `phase6-order-stock-verify.sql`（退出码 0）→ `pnpm prisma:pull` & `pnpm prisma:generate`。
   - `pnpm build`、`pnpm lint`、`pnpm test`、`pnpm test:e2e`、`pnpm test:concurrency` 全部退出码 0。
   - 产出隔离级别分析与实测报告 `docs/db-design/2026-12-21-order-concurrency-and-isolation.md` 并同步更新 `docs/roadmap.md`、`docs/database-schema.md`、`docs/database-recovery.md`、`docs/db-design/2026-12-10-frontend-integration.md`、`README.md`。

---

## 8. 风险、取舍与回滚

- **订单地址与商品快照取舍**：现有表结构 `order_info` 仅存 `address_id` 外键、`order_detail_info` 仅存 `product_id` + `product_price`（无 `product_name` / 收货人文本快照列）。本轮保持既有表结构不额外冗余快照列，通过 `product_price` 锁定成交价，并在查询已软删外键记录时保留历史文本 + 标注 `is_deleted` / `product_deleted`；若后续业务要求修改地址不影响历史订单展示，可在后续 Phase 单独增加快照列。
- **MySQL 并发测试隔离保障**：`pnpm test:concurrency` 强制要求通过 `CONCURRENCY_TEST_DATABASE_URL` 连接独立测试库（如 `shopping_store_test`），禁止连接应用库 `shopping_store`，且仅清理本轮专属测试账号确认创建的订单；CI 无 MySQL 时只跑 `pnpm test` 与 `pnpm test:e2e`，两者完全解耦。
- **应用层与数据库回滚**：
  - 应用层改动均在独立特性分支开发，不修改前端项目，可整分支回退。
  - 数据库层按第 3 节回滚边界操作；若已写入真实业务库存或新状态订单，先备份再从 `before_phase6.sql` 恢复。
