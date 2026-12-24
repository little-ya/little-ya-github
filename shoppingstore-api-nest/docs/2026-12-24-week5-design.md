# 第 5 周：缓存、BullMQ 延时队列、购物车闭环、日志异常与 Swagger 全覆盖设计

- **日期**：2026-12-24
- **适用项目**：`shoppingstore-api-nest`
- **状态**：已实施（离线单测、离线 E2E、`oxlint`、`nest build` 与真实 Docker Redis 集成测试 `pnpm test:redis` 验证方案完备）

---

## 1. 背景与交付范围

在第 1–4 周完成数据库演进、认证与 RBAC、商品与分类树、订单 6 状态机与高并发防超卖后，第 5 周聚焦工程可观测性、缓存与异步延时任务，并补齐最小可用购物车模块以跑通完整的端到端业务闭环：

1. **Redis 商品详情缓存与跨模块失效策略（`src/cache/`）**
2. **BullMQ 超时未支付订单自动取消与补偿扫描（`src/queue/` + `src/order/workers/`）**
3. **最小可用购物车模块（`src/cart/`）与 `POST /orders/from-cart` 单事务结算闭环**
4. **`pino` 结构化日志 + `x-request-id` 全链路追踪 + 极简对称全局异常过滤器（`src/common/`）**
5. **Swagger 全覆盖与 OpenAPI 自动化守卫（`test/swagger.e2e-spec.ts`）**
6. **双轨验证体系**：离线 `pnpm test` / `pnpm test:e2e`（零外部依赖）+ 真实 Docker Redis 集成测试 `pnpm test:redis`

---

## 2. 本机通过 Docker 运行 Redis 指南

为与第 6 周 Docker Compose 保持一致并避免污染宿主机端口，本地统一使用 Docker 运行 `redis:7-alpine`（仅绑定本机回环地址 `127.0.0.1`）：

```bash
# 1. 首次创建并后台启动 Redis 7 容器
docker run -d --name shoppingstore-redis -p 127.0.0.1:6379:6379 redis:7-alpine

# 2. 验证容器就绪（应输出 PONG）
docker exec shoppingstore-redis redis-cli ping

# 3. 日常停止 / 再次启动
docker stop shoppingstore-redis
docker start shoppingstore-redis
```

环境变量建议（`.env`）：
- 应用开发：`REDIS_URL="redis://127.0.0.1:6379/0"`（留空时自动降级为内存驱动 `memory`；memory 队列仅记录待取消任务、不自动执行超时取消，真实超时取消需启用 Redis + BullMQ 或调用 `reconcileExpiredOrders`）。
- 真实集成测试：`REDIS_TEST_URL="redis://127.0.0.1:6379/15"`（`pnpm test:redis` 强制要求非 0 号独立库且不得与 `REDIS_URL` 相同，同时使用随机键前缀隔离并在测试结束后自动清理）。

---

## 3. 核心架构决策与失效策略

### 3.1 Redis 商品详情缓存（Cache-Aside）
- **缓存键**：`${REDIS_KEY_PREFIX}product:detail:v1:${productId}`。
- **防雪崩**：基础 TTL `300s` + 随机抖动 `0..30s`。
- **防穿透**：商品不存在/已软删写入短 TTL（`30s`）哨兵 `{ kind: 'miss' }`。
- **防击穿**：进程内 `inFlight` Map 实现 Singleflight 请求合并，热点 Key 过期瞬间仅放行 1 次 DB 回源；该在途失效标记仅对当前进程有效，多实例部署时跨实例回源与失效存在竞态，需后续引入版本号或延迟双删（已记入 roadmap 技术债）。
- **容错降级**：`RedisCacheService` 捕获所有连接/超时错误并记 `warn` 日志，自动回源 MySQL；生产故障可通过 `CACHE_DRIVER=noop` 秒级熔断。
- **全量失效点（先写 DB，后删缓存）**：
  1. 商品新增 / 更新 / 软删（`ProductService.create/update/remove`）
  2. 商品图片上传 / 软删（`ProductService.uploadPhotos/removePhoto`）
  3. 分类改名（`ClassificationService.update` 批量失效该分类下有效商品）
  4. 直接下单 / 购物车结算扣库存（`OrderService.create/createFromCart`）
  5. 买家取消 / 管理端取消 / 退货 / 超时自动取消回补库存（`OrderService.cancelByUser/cancelByAdmin/returnByUser/cancelExpiredOrder`）

### 3.2 BullMQ 超时未支付自动取消
- **模块解耦**：`QueueModule`（`@Global()`）仅提供 `QUEUE_CONFIG` 与 `ORDER_TIMEOUT_SCHEDULER`；`OrderTimeoutWorker` 归属 `OrderModule`，单向依赖 `OrderService` 与 `QUEUE_CONFIG`，零循环依赖。
- **任务标识与连接分离**：队列名 `order-timeout`，确定性 `jobId = order-timeout__${orderNo}`（遵循 BullMQ 禁止冒号约束），默认延时 `1800000ms`（30 分钟，若数据库创建时间向上取整则补足差值），3 次指数退避重试；Queue 生产端使用 `enableOfflineQueue: false` + `maxRetriesPerRequest: 1` + `commandTimeout: 1500` 快速失败降级，Worker 消费端独立使用 `maxRetriesPerRequest: null` 满足阻塞拉取要求，关闭时按连接就绪状态安全退出避免卡死。
- **强幂等消费**：`OrderRepository.cancelPendingOrderIfExpired` 在 `RepeatableRead` 事务内 `SELECT ... FOR UPDATE` 锁单，仅当状态为 `0 待付款` 且 `create_at` 早于超时截止点时才流转为 `5 已取消`（`updated_by = null`，写 `cancel_at`），按 `product_id ASC` 回补库存并失效对应商品缓存；未到期、已支付或已取消订单直接幂等跳过。
- **补偿兜底**：下单成功但 Redis 瞬断导致入队失败时不回滚订单，记录 `error` 告警日志；`OrderService.reconcileExpiredOrders()` 提供按 `id > cursor` 分批推进与单笔异常隔离的幂等补偿入口（供后续第 6 周接入定时任务或运维按需触发）。

### 3.3 购物车与结算闭环
- 复用现有 `shopping_car` 表（零 DDL 迁移）：`GET /cart`、`POST /cart/items`（同商品合并累加并校验库存）、`PATCH /cart/items/:id`、`DELETE /cart/items/:id`。
- 新增 `POST /orders/from-cart`：在同一 `RepeatableRead` 事务内先对用户行加共享锁，再锁购物车项 `FOR UPDATE` → 校验收货地址 `FOR SHARE` → 按 `product_id ASC` 原子扣库存 → 服务端分精度计价建单 → 批量软删已结算购物车项；默认勾选结算跳过已下架商品，与 `GET /cart` 汇总口径一致；提交后清商品缓存并投递超时取消任务。购物车加购先锁用户行串行化同用户并发首次加购，读取侧按 `product_id` 归并兜底历史重复行。

### 3.4 `pino` 结构化日志与极简对称全局异常过滤器
- `RequestContextMiddleware` 校验/生成 `x-request-id` 并通过 `AsyncLocalStorage` 贯穿全链路，响应结束输出 `http_request` 访问日志（剥离 query 参数）。
- `PinoLoggerService` 实现 Nest `LoggerService`，对 `authorization`、`cookie`、`password`、`accessToken`、`token` 等敏感字段强制 `redact`。
- `AllExceptionsFilter` 统一返回极简对称 3 字段错误体 `{ code, data: null, message }`（`ValidationPipe` 数组错误去重后以 `；` 拼接；Prisma `P2025`/`P2002` 映射 404/409，服务端 warn 日志保留 `prismaCode`，仅在诊断文本符合安全格式时记录 `originalErrorMessage`；未知 500 固定脱敏为 `"服务器内部错误"`），排查信息通过响应头 `x-request-id` 关联 pino 日志；CORS 暴露 `x-request-id` 响应头供跨域前端读取。

### 3.5 Swagger 全覆盖
- 全部 7 个 Controller（`App`、`Auth`、`Classification`、`Product`、`Cart`、`Order`、`AdminOrder`）补齐标签、摘要、参数、鉴权与 `ApiErrorResponseDto` 错误模型。
- `test/swagger.e2e-spec.ts` 自动扫描生成的 OpenAPI 文档，守卫路由覆盖、Bearer 鉴权、RBAC 403 与 `4xx` 统一错误模型不回退。
