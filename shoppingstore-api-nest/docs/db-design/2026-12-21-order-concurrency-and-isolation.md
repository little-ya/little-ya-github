# 订单并发防超卖与 MySQL 事务隔离级别分析（2026-12-21）

> **状态：✅ 已完成**
> 最后更新：2026-12-25
> 关联设计：[../2026-12-21-order-design.md](../2026-12-21-order-design.md)
> 关联脚本：[../../prisma/sql/phase6-order-stock.sql](../../prisma/sql/phase6-order-stock.sql)
> 并发测试：[../../test/order-concurrency.integration-spec.ts](../../test/order-concurrency.integration-spec.ts)、[../../test/address-concurrency.integration-spec.ts](../../test/address-concurrency.integration-spec.ts)

## 状态总览

| 项 | 状态 | 完成日期 | 说明 |
|---|---|---|---|
| MySQL 隔离级别与异常现象分析 | ✅ 已完成 | 2026-12-22 | 脏读、不可重复读、幻读与丢失更新在下单扣库存场景下的表现 |
| 防超卖原子更新 + 锁序 DAG | ✅ 已完成 | 2026-12-22 | `OrderRepository` 原子扣减/回补 + `FOR UPDATE` 行锁 |
| 真实 MySQL InnoDB 并发集成测试 | ✅ 已完成 | 2026-12-22 | 50 并发抢 10 库存、20 并发交叉下单、10 并发取消同单全绿 |

---

## 1. MySQL 8 InnoDB 事务隔离级别概览

SQL 标准定义了四种事务隔离级别，MySQL InnoDB 默认隔离级别为 **`REPEATABLE READ`（可重复读）**，通过 **MVCC（多版本并发控制，Read View + Undo Log）** 实现一致性非锁定读（快照读），通过 **行锁 / Gap Lock / Next-Key Lock** 实现当前读与写写互斥：

| 隔离级别 | 脏读（Dirty Read） | 不可重复读（Non-Repeatable Read） | 幻读（Phantom Read） | InnoDB 在本场景特点 |
|---|---|---|---|---|
| `READ UNCOMMITTED` | 可能发生 | 可能发生 | 可能发生 | 读到未提交的库存扣减/订单，若对方回滚会引发资金与库存错乱，生产严禁使用 |
| `READ COMMITTED` | 不会 | 可能发生 | 可能发生 | 每次 `SELECT` 生成新 Read View；无 Gap Lock（减少锁冲突），但同一事务内分页 `COUNT` + `FIND` 可能不一致 |
| `REPEATABLE READ`（默认） | 不会 | 不会（快照读） | 快照读不会；当前读由 Next-Key Lock 抑制 | 同一事务首条普通 `SELECT` 建 Read View，后续快照读一致；**注意：快照读本身不能防止扣库存超卖！** |
| `SERIALIZABLE` | 不会 | 不会 | 不会 | 普通 `SELECT` 隐式转 `FOR SHARE`，高并发下锁等待与死锁剧增，不适合电商下单热点行 |

---

## 2. 脏读、不可重复读、幻读与「丢失更新」在订单场景的真实表现

### 2.1 为什么 `REPEATABLE READ` 仍会超卖？（丢失更新 / TOCTOU 陷阱）
很多初学者误以为“把下单包进 `REPEATABLE READ` 事务，先 `SELECT stock`，判断 `stock >= qty`，再 `UPDATE stock = stock - qty`”就能防超卖。**这是错误的**：

1. 事务 T1 与 T2 同时开启，此时商品库存 `stock = 1`。
2. T1 执行普通 `SELECT stock FROM product_info WHERE id = 1`（**快照读**，不加锁），读到 `1`，校验通过。
3. T2 执行普通 `SELECT stock FROM product_info WHERE id = 1`（**快照读**，不加锁），同样读到 `1`，校验通过。
4. 若应用层算出 `newStock = 1 - 1 = 0` 后执行 `UPDATE product_info SET stock = 0 WHERE id = 1`：T1 提交把库存改为 `0`，T2 拿到行锁后再次把库存覆盖为 `0` —— **两笔订单都成功，实际卖出 2 件，发生超卖（Lost Update）**；若直接执行不带条件守卫的 `UPDATE product_info SET stock = stock - 1 WHERE id = 1`，库存甚至会被扣成 `-1`（被 `chk_product_info_stock` 兜底拦截或导致负库存）。

### 2.2 本项目的防超卖解法：当前读原子条件更新
在 `OrderRepository.createOrder` 中，我们在 `REPEATABLE READ` 事务内直接执行**带库存下界条件的原子更新**：

```sql
UPDATE product_info
SET stock = stock - ?
WHERE id = ? AND is_del = 0 AND stock >= ?
```

- `UPDATE` 属于 InnoDB **当前读（Current Read）**，会绕过旧 Read View，直接读取最新已提交版本并在主键索引记录上加 **排他行锁（X Lock）**。
- 50 个并发事务竞争同一商品时，在主键行 X 锁上严格排队串行化：前 10 个事务依次扣减 `10 → 9 → ... → 0`（`affectedRows = 1`）；第 11–50 个事务获得行锁时看到的最新 `stock` 已为 `0`，不满足 `stock >= 1`，直接返回 `affectedRows = 0`，抛出 `409 ConflictException('商品库存不足')` 并回滚整单事务。
- 数据库层同时叠加 `CHECK (stock >= 0)`（`chk_product_info_stock`）作为最后一道物理防线。

### 2.3 脏读与未提交价格/地址变更
- **脏读表现**：若隔离级别降至 `READ UNCOMMITTED`，事务 T1 刚修改商品价格或扣减库存但最终因异常回滚，并发事务 T2 若读到该未提交价格建单，就会产生“幽灵价/幽灵库存”脏单。
- **本项目防护**：事务显式运行在 `REPEATABLE READ`，且：
  - 收货地址用 `SELECT id FROM user_address WHERE id = ? AND user_id = ? AND is_del = 0 FOR SHARE` 锁定，阻止下单过程中地址被并发软删除；
  - 商品价格在原子扣减 `UPDATE` 获取行 X 锁**之后**于同一事务内读取，既避免了快照读到过期价格，又彻底阻止下单过程中商品被并发改价或下架。

### 2.4 幻读与并发分页一致性
- **幻读表现**：在 `OrderRepository.findPage` 中需要先后执行 `COUNT(*)` 和 `findMany`。若在 `READ COMMITTED` 或无事务条件下执行，两次查询之间若有新订单提交或被软删除，就会出现 `total` 与当前页 `items` 数量矛盾的幻读现象。
- **本项目防护**：`findPage` 将 `count` 与 `findMany` 包在同一个 `REPEATABLE READ` 事务中，共享同一份 MVCC Read View，保证列表总数与当页记录来自同一一致性快照。
- **并发取消/退货的当前读防护**：在 `OrderRepository.transitionOrder` 中对目标订单行执行 `SELECT ... FROM order_info WHERE order_no = ? AND is_del = 0 FOR UPDATE`（唯一索引 `uk_order_info_order_no` 上的当前读排他记录锁）。10 个并发取消请求同时到达时严格串行：第 1 个将状态从 `0` 改为 `5` 并回补库存；其余 9 个拿到锁后读到最新已提交状态 `5`，被状态机拒绝返回 `409 Conflict`，**彻底避免并发重复回补库存**。

### 2.5 多商品并发交叉下单的死锁与锁序 DAG
若订单 1 先扣商品 A 再扣商品 B，订单 2 先扣商品 B 再扣商品 A，两个事务各自持有第一把 X 锁并等待对方释放第二把 X 锁，InnoDB 会立即检测到环形等待并抛出 **死锁错误（MySQL 1213 `ER_LOCK_DEADLOCK`）**。

本项目通过**全链路单向锁序 DAG**从结构上消除环路：
- **直接下单（`POST /orders`）**：`user_info (FOR SHARE)` → `user_address (FOR SHARE)` → `product_info (按 product_id ASC 逐行 X Lock)` → 插入新 `order_info` / `order_detail_info`
- **购物车结算（`POST /orders/from-cart`）**：`user_info (FOR SHARE)` → `shopping_car (按 id ASC FOR UPDATE)` → `user_address (FOR SHARE)` → `product_info (按 product_id ASC 逐行 X Lock)` → 插入新 `order_info` / `order_detail_info` → 软删已购 `shopping_car`
- **购物车加购 / 收货地址写操作**：`user_info (FOR UPDATE)` → `shopping_car` / `user_address`（同向依赖 `user_info`，不反向等待下单锁）
- **取消 / 退货**：`order_info (FOR UPDATE)` → `product_info (按 product_id ASC 逐行 X Lock)`
- **支付 / 发货 / 确认收货 / 终态软删**：`order_info (FOR UPDATE)`
- **后台商品编辑**：`product_info (FOR UPDATE)` → `product_classfication (FOR SHARE)`

所有路径的加锁方向严格单调，不构成环路，因此在真实高并发交叉下单中保持 **0 死锁**。

---

## 3. 本机真实 MySQL InnoDB 并发实测记录

执行环境：独立隔离测试库（通过 `CONCURRENCY_TEST_DATABASE_URL` 指定，如 `shopping_store_test`，测试启动时强制拒绝连接 `shopping_store` 或与 `DATABASE_URL` 同库），应用账号 `nest_app`，测试命令 `pnpm test:concurrency`（[order-concurrency.integration-spec.ts](../../test/order-concurrency.integration-spec.ts)）。每次运行创建专属临时用户、地址、商品与订单，清理严格限定为本轮确认创建的订单，绝不按 `product_id` 跨订单删除明细。

| 实测场景 | 并发度 | 预期结果 | 实测结果 | 耗时 | 结论 |
|---|---|---|---|---|---|
| 单品高并发抢购（初始 `stock = 10`，每单买 1 件） | 50 并发 | 成功 10 单、409 拒绝 40 单、最终库存 `0`、10 个 `order_no` 全唯一、明细总数 `10` | `succeeded=10`, `conflict=40`, `unexpected=0`, `finalStock=0`, `uniqueOrderNos=10`, `totalSold=10` | `84ms` | ✅ 零超卖 |
| 多商品交叉并发下单（`[A,B]` 与 `[B,A]` 交替，初始库存各 `5`） | 20 并发 | 成功 5 单、409 拒绝 15 单、0 次 MySQL 1213 死锁、A/B 最终库存均为 `0` | `succeeded=5`, `conflict=15`, `deadlocks=0`, `finalA=0`, `finalB=0` | `24ms` | ✅ 零死锁 |
| 并发取消同一待付款订单（含 3 件商品，下单后库存 `10 → 7`） | 10 并发 | 恰好 1 次成功、9 次 409、最终状态 `5` 且写入 `cancel_at`、库存精确回补至 `10` | `succeeded=1`, `conflict=9`, `order_status_code=5`, `stock_deducted=true`, `cancel_at!=null`, `finalStock=10` | `12ms` | ✅ 零双回补 |
| 新旧订单混合取消（历史单 `stock_deducted=0` 含 2 件 + 新单 `stock_deducted=1` 扣 3 件，初始库存 `100`） | 串行验证 | 取消历史单库存保持 `97`（不涨至 `99`）；取消新单库存精确回补回 `100` | `afterLegacyCancel=97`, `afterNewCancel=100` | `17ms` | ✅ 历史单不误增库存 |

---

## 4. 后续演进建议（第 5 周衔接）

- **热点 SKU 流量削峰**：当前单库 InnoDB 行锁足以支撑常规并发（50 并发 80ms 完成），进入第 5 周引入 Redis 后，可对商品详情读请求增加缓存并设计库存变更失效策略；若未来拓展秒杀场景，可在 Redis 预扣库存 + 队列异步落库与数据库最终原子扣减双保险。
- **超时未支付自动取消**：第 5 周接入 BullMQ 延迟任务时，**不得复用允许取消已付款待发货订单（`1 -> 5`）的 `adminCancel`**，而应在 `order-state-machine.ts` 中新增仅允许从 **`0` 待付款 → `5` 已取消** 流转的专用 `timeoutCancel` 动作（当订单已支付进入 `1` 待发货时返回 `409 Conflict`），再配合 `order_info FOR UPDATE` 行锁，才能真正免疫“用户恰好在超时瞬间支付成功”的竞态冲突。
