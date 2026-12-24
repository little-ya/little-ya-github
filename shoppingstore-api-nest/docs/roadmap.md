# 迁移与学习清单

目标：6 周内完成 `shoppingstore-api` 核心链路（认证、商品、购物车、订单）向 NestJS 的迁移，并补上原项目缺失的工程能力。
每天 2 小时，每周一个可验证的产出。

> 范围说明：`post` / `comment` / `address` / `user` CRUD 与 `rbac` 管理 CRUD 不在 6 周排期内，整体迁移状态见 [README 的「迁移范围」表](../README.md#迁移范围)。

## 环境前置（已完成）

- [x] Node.js / pnpm
- [x] MySQL 26.10（本地 3306）
- [x] Git + GitHub 私有仓库 `little-ya-github`
- [x] 数据库导入 `shopping_store.sql`
- [x] 数据库账号：不要再让应用用 root 连接

## 第 1 周：TypeScript + 数据库改造

- [ ] 用 TypeScript 写 3 个练习：接口、泛型、装饰器
- [x] 读懂 `docs/database-schema.md` 里的 18 张表
- [x] 按查询场景补索引：`permission_info.parent_id`、`order_info.order_status_code`、`order_info.order_no` 唯一索引（phase1，见 `docs/db-design/`）
- [x] 给 `product_info.product_name` 等模糊搜索列设计索引（phase5：`product_info` 全文 ngram + 筛选排序联合索引，`user_info` 账号/手机索引，见 `docs/db-design/2026-12-16-search-indexes-and-explain.md`）
- [x] 用 `EXPLAIN` 对比加索引前后的执行计划（10 万行 `EXPLAIN` / `EXPLAIN ANALYZE` 实测对比，见 `docs/db-design/2026-12-16-search-indexes-and-explain.md`）
- [x] 造 10 万行数据，跑一次慢查询，记录耗时（独立临时库 `shopping_store_bench` 实测：`OR LIKE` 28.6ms → ngram 0.204ms、`create_at DESC` 19.0ms → 0.025ms）
- [x] 连接池（Prisma 驱动适配器）与 CORS 配置
- [x] 密码哈希：随认证模块迁移改用 bcrypt（第 2 周，新注册写 bcrypt，旧账号登录惰性升级）
- [x] phase1：`permission_info` 索引、`forget_admin_password` 外键、订单号、状态码生成列、`pay_at/ship_at/return_at`
- [x] phase2：18 表 `deleted_at` / 审计字段、时间字段自动更新（`forget_admin_password` 为 `update_time`）、36 个触发器、822 行回填（见 `docs/db-design/2026-12-10-time-soft-delete-audit.md`）

## 第 2 周：NestJS 骨架 + 认证

- [x] 初始化 Nest 项目（strict 模式）
- [x] `ConfigModule` 管理环境变量（数据库连接已接入）
- [x] 接入 Prisma，`prisma db pull` 反向生成模型
- [x] JWT 密钥放进 `.env`（随认证模块）
- [x] 迁移登录/注册：DTO 校验、bcrypt 哈希、JWT 签发
- [x] 实现 JWT Guard + 角色 Guard（对应原 `permissionCheck`）
- [x] 加 `@nestjs/swagger`，生成登录接口文档

## 第 3 周：商品模块

- [x] 商品 CRUD（Module / Controller / Service / Repository 分层）
- [x] 分页 + 模糊搜索（对应原 `paramsInit` 的能力，新增 `normalizeQuery`）
- [x] 商品分类树（Phase 4 扩表 `parent_id` + `sort`，`buildClassificationTree` 对应原 `buildTreeData`）
- [x] 图片上传（Multer 魔数校验 + 抽象 `StorageService` 接口 + 本地磁盘实现；第 6 周已接入 MinIO 对象存储并保留本地磁盘双轨）
- [x] 用 Interceptor 统一响应格式（`TransformResponseInterceptor`，替代原 `ResultJson`）
- [x] 补 `product`、`common`、`storage` 模块的单元测试与离线 E2E 测试

## 第 4 周：订单模块（核心）

- [x] 新增库存字段与扣减逻辑，防超卖（Phase 6 `product_info.stock` + 存量回填 `100` + `UPDATE ... WHERE stock >= ?` 原子扣减）
- [x] 用 `prisma.$transaction` 实现下单：校验库存 → 扣减 → 建订单 → 建明细（含 `user_address FOR SHARE` 归属校验、按 `product_id ASC` 锁序防死锁与服务端整数分计价）
- [x] 生成对外订单号（不用自增 id：应用层 `SO` + 32 位 hex UUID + 唯一冲突重试，对外全路由按 `:orderNo` 定位）
- [x] 订单状态机（保留历史 `0` 待付款 / `1` 待发货 / `2` 已发货 / `3` 已退货并扩展 `4` 已完成 / `5` 已取消，补 `finish_at` / `cancel_at` 与取消/退货回补库存）
- [x] 写一个并发下单测试，验证不会超卖（真实 MySQL 集成测试 `pnpm test:concurrency`：50 并发抢 10 库存零超卖、20 并发交叉下单零死锁、10 并发取消零双回补）
- [x] 记录：事务隔离级别、脏读/幻读在本场景的表现（见 `docs/db-design/2026-12-21-order-concurrency-and-isolation.md`）

## 第 5 周：缓存、队列、测试、文档

- [x] Redis 缓存商品详情，设计缓存失效策略（Cache-Aside + TTL 随机抖动防雪崩 + 短 TTL 负缓存防穿透 + Singleflight 防击穿 + 商品/分类/订单多模块写路径全量失效 + Redis 异常自动降级，见 `docs/2026-12-24-week5-design.md`）
- [x] BullMQ 处理超时未支付订单自动取消（确定性 `order-timeout__<orderNo>` 延时任务、支付/取消撤回、`FOR UPDATE` 强幂等 Worker 回补库存与清缓存、`reconcileExpiredOrders` 补偿扫描及真实 Docker Redis 集成测试 `pnpm test:redis`）
- [x] e2e 测试：登录 → 加购 → 下单 → 查订单（补齐最小可用 `cart` 模块与 `POST /orders/from-cart` 单事务结算，`test/shopping-flow.e2e-spec.ts` 完整串联）
- [x] Swagger 全覆盖（全部 7 个 Controller 补齐标签/鉴权/RBAC 403/统一错误模型 `ApiErrorResponseDto`，并新增 `test/swagger.e2e-spec.ts` OpenAPI 自动化守卫）
- [x] 结构化日志（pino）+ 全局异常过滤器（`PinoLoggerService` + `AsyncLocalStorage` `x-request-id` 透传与敏感字段脱敏 + 极简对称错误体 `{ code, data: null, message }` + 500 脱敏）

## 第 6 周：部署与复盘

- [x] Docker Compose：api + mysql + redis + minio 一键启动（含多阶段非 root `Dockerfile`、脱敏 Phase 1–6 全量建表 SQL + 最小演示种子数据、`minio-init` 自动建桶与健康检查编排，见 `docs/2026-12-24-week6-deploy-minio-ci.md`）
- [x] **TODO(minio)**：新增 `S3StorageService` 对接 MinIO 对象存储，采用 `STORAGE_DRIVER=s3|local` 双轨驱动（Docker Compose 默认 `s3` 对接 MinIO，本地/离线单测保留 `local` 零依赖）
- [x] GitHub Actions：lint + build + test + test:e2e（`.github/workflows/api-ci.yml`，支持路径过滤与同 PR 并发取消）
- [x] `autocannon` 压测，对比 Express 版本（新增可复现脚本 `scripts/benchmark-compare.mjs` / `pnpm bench`，同机同库实测 4 场景 × `c=20/50`：商品详情 Redis 缓存达 13,107 RPS / Express 4.13x–4.73x，直查 DB 领先 51%–64%，高并发下 Express 全线吞吐倒退而 NestJS 连接池稳态运行，见 `docs/2026-12-24-week6-benchmark-and-retrospective.md`）
- [x] 写复盘：NestJS 相比 Express 到底解决了什么（结合 6 周源码演进、压测数据、DI/管线红利与框架适用边界，见 `docs/2026-12-24-week6-benchmark-and-retrospective.md`）

## 已知技术债（来自旧库分析）

- [x] `product_info` 没有库存字段（Phase 6 已加 `stock` 与非负 CHECK 约束，存量回填 `100`）
- [x] `order_info` 没有对外订单号（phase1：`order_no` + 唯一索引 + 触发器）
- [x] `order_status` 用 varchar 存数字：第一阶段只读生成列 `order_status_code` + 索引（phase1）
- [ ] `order_status` 第二阶段：改 `TINYINT` 并删生成列（等前端切到新接口）
- [x] `order_detail_info.product_count` 用 varchar 存数量（Phase 6 已改 `INT NOT NULL DEFAULT 1` + `CHECK (product_count > 0)`）
- [ ] `post_info.praise/hate` 用 longtext 存用户列表
- [x] `permission_info.parent_id` 无索引（phase1 已建 `idx_permission_parent`；自引用外键暂缓）
- [ ] 全库缺业务唯一约束（权限标识、角色名、分类名；暂缓，方案见 db-design README）
- [ ] 全部 `datetime` 无时区语义，统一 UTC（历史数据转换需单独决策）
- [x] 连接池缺失（新项目：Prisma 驱动适配器）
- [x] JWT 等密钥硬编码（新项目认证模块已改从 `.env` 读取并校验长度 ≥ 32）
- [x] 密码 md5（新项目认证模块改用 bcrypt，兼容历史加盐 MD5 惰性升级；待全员升级后移除 `LEGACY_MD5_SALT` 兼容分支）
- [x] **TODO(minio)**：已新增 `S3StorageService` 并通过 `STORAGE_DRIVER=s3|local` 双轨接入 MinIO（Docker Compose 默认启用 `s3`，本地无 MinIO 与离线测试保留 `local`）
- [ ] 商品详情缓存 Singleflight 失效标记仅单进程有效：多实例部署前需引入缓存版本号或延迟双删（见 `docs/2026-12-24-week5-design.md` §3.1）

## 验收标准

- 三个前端页面（登录、商品列表、下单）能在新后端上跑通
- `pnpm test` 全绿
- 在 `shoppingstore-api-nest/` 目录执行 `pnpm docker:up`，一键启动 API、MySQL、Redis 和 MinIO。首次运行时自动生成 `.env.docker`，后续运行复用已有配置。
- 压测数据优于 Express 版本
