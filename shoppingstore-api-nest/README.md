# shoppingstore-api-nest

`shoppingstore-api`（Express 版）的 NestJS 重写项目。

## 为什么要重写

原项目能跑通业务，但存在一批工程问题：没有连接池、密钥硬编码、密码用 md5、
错误一律返回 500、缺少输入校验和测试。重写的目标不是"换个框架再写一遍"，
而是把这些问题在正确的架构下解决掉，并补上原项目完全缺失的工程能力。

## 技术栈

| 层 | 选型 | 对应原项目 |
|---|---|---|
| 框架 | NestJS 12 | Express 4 |
| 语言 | TypeScript（strict） | JavaScript |
| 运行时 | Node.js >= 22（ESM） | Node 14/16 |
| ORM | Prisma 7（已接入） | 手写 SQL + mysql2 |
| 数据库 | MySQL 8+ | MySQL 5.7 |
| 缓存与队列 | Redis (`ioredis`) + BullMQ（已接入，支持无 Redis 内存降级） | 无 |
| 日志与异常 | `pino` 结构化日志 + 全局异常过滤器 + `x-request-id`（已接入） | `console.log` + 一律 500 |
| 鉴权 | `@nestjs/passport` + JWT + RBAC Guard（已接入） | 手写 jwt + permissionCheck |
| 校验 | `class-validator` + DTO（已接入） | 无 |
| 文档 | `@nestjs/swagger`（已全覆盖，`/docs` + OpenAPI 自动化守卫） | 无 |
| 对象存储 | MinIO / S3 兼容（`@aws-sdk/client-s3`，支持 `STORAGE_DRIVER=s3\|local` 双轨） | 本地磁盘 |
| 测试 | Vitest + Supertest（离线单测/E2E + 真实 MySQL 并发 + 真实 Redis/BullMQ 集成） | 无 |
| 部署与 CI | Docker Compose（`api + mysql + redis + minio`）+ GitHub Actions CI（已接入） | 无 |

## 运行

### 启动方式、环境与附件存储速查

本项目的「代码运行位置」与「附件存储位置」是解耦的：后端既可以在**宿主机（本机 Mac/PC 终端）**直接运行，也可以打包到 **Docker 容器**运行；附件存储则通过 `STORAGE_DRIVER` 在**本地磁盘（`local`）**与 **Docker MinIO（`s3`）**之间双轨切换。

| 运行模式 | 启动命令 | 读取配置 | 中间件（MySQL / Redis / MinIO） | 附件存放在哪里 | 返回的图片 URL / 查看方式 | 推荐场景 |
|---|---|---|---|---|---|---|
| **1. 本机开发 + 本地存储（默认）** | 宿主机执行 `pnpm start:dev` | `.env`（未设 `S3_*` 时默认 `local`） | 本机 MySQL（`3306`）+ 本机/单起 Redis（`6379`，留空降级 `memory`） | **本机目录** `shoppingstore-api-nest/uploads/<模块>/<YYYY-MM>/<uuid>.<ext>` | 相对路径 `/uploads/...`；直接在本地 `uploads/` 目录查看 | 日常写代码、热重载、断点调试、跑单测/E2E |
| **2. 本机开发 + Docker 中间件（含 MinIO）** | Docker 仅保留依赖容器（停掉 `api-1`），宿主机执行 `pnpm start:dev` | `.env` 显式配置 `STORAGE_DRIVER="s3"` 及 `S3_*`（见下方示例） | Docker `mysql-1`（`3307`）/ `redis-1`（`6380`）/ `minio-1`（`9000`）按需接入 | **Docker MinIO 数据卷**（`minio_data`），本机 `uploads/` 不生成文件 | 完整 URL `http://127.0.0.1:9000/shoppingstore/...`；浏览器访问 `http://127.0.0.1:9001` 查看 | 日常改代码热重载，同时本地联调 MinIO 对象存储 |
| **3. Docker Compose 全栈运行** | `pnpm docker:up` | 自动生成的 `.env.docker` + `docker-compose.yml`（固定 `STORAGE_DRIVER="s3"`） | 全部在 Docker Compose 网络内（对外仅绑 `127.0.0.1`） | **Docker MinIO 数据卷**（`minio_data`），`docker:down` 保留数据，加 `-v` 才清空 | 完整 URL `http://127.0.0.1:9000/shoppingstore/...`；浏览器访问 `http://127.0.0.1:9001` 查看 | 全栈验收、Swagger 接口演示、零配置开箱运行 |

本机 `pnpm start:dev` 接入 Docker MinIO 的 `.env` 配置示例（密码取自 `.env.docker` 中的 `DOCKER_MINIO_ROOT_PASSWORD`）：

```env
STORAGE_DRIVER="s3"
S3_ENDPOINT="http://127.0.0.1:9000"
S3_PUBLIC_ENDPOINT="http://127.0.0.1:9000"
S3_BUCKET="shoppingstore"
S3_REGION="us-east-1"
S3_ACCESS_KEY="minioadmin"
S3_SECRET_KEY="<填入 .env.docker 中的 DOCKER_MINIO_ROOT_PASSWORD>"
S3_FORCE_PATH_STYLE="true"
```

**环境切换与常见问题说明：**

- **为什么开发调试推荐本机 `pnpm start:dev`**：当前 `Dockerfile` 将构建后的 `dist/` 打进镜像，Compose 未挂载 `src/` 做容器内热重载；改代码若走 Docker 需重新 build 重启，而本机 `pnpm start:dev` 保存即生效，也方便 IDE 断点调试和跑测试。
- **避免 `3002` 端口冲突**：本机 `pnpm start:dev` 与 Docker 的 `api-1` 默认均使用 `3002` 端口，切换运行模式时先停掉另一端，或在 `.env.docker` 中修改 `DOCKER_API_PORT`。
- **为何会出现两个 Redis 容器**：按下方单独 `docker run` 启动的 `shoppingstore-redis`（映射 `6379`）用于配合本机 `.env`；`pnpm docker:up` 编排内的 `redis-1`（映射 `6380`）供 Docker 组内 `api-1` 使用，二者端口隔离互不干扰。只用 Docker 全栈时可停掉旧 `shoppingstore-redis`；宿主机跑 `pnpm start:dev` / `pnpm test:redis` 时保留其一（或将 `.env` 的 `REDIS_URL` / `REDIS_TEST_URL` 端口改为 `6380` 复用 `redis-1`）。
- **数据库与登录态相互独立**：Docker Compose 使用独立 MySQL 数据卷与随机 `JWT_SECRET`，与本机数据库数据、账号和旧 Token 不互通；切到 Docker 后需重新调用 `POST /auth/login` 获取 Token（内置演示账号见下文）。
- **附件 URL 差异与前端联调**：`local` 模式返回相对路径 `/uploads/...`，`s3`（MinIO）模式返回完整地址 `http://127.0.0.1:9000/shoppingstore/...`。前端渲染图片时，若原逻辑直接拼接 `baseURL + img_url`，对接 `s3` 模式需对 `http://` / `https://` 开头的完整 URL 跳过 `baseURL` 拼接。

### 宿主机本机启动

需要 Node.js 22.12 以上（Prisma 7 的运行时要求）。如果 `node -v` 是 20，先切版本：

```bash
nvm alias default 22.23.1   # 或你本机已有的 22.x
```

```bash
pnpm install
cp -n .env.example .env
```

启动前，确认已导入本机的 `shopping_store` 数据库并创建应用账号 `nest_app`。在 `.env` 中填写该账号的 `DATABASE_URL`（避免使用 root）、`JWT_SECRET`（至少 32 位随机字符）及可选的 `LEGACY_MD5_SALT`（用于兼容旧库加盐 MD5 密码登录惰性升级）。主机支持 `127.0.0.1`、`localhost`（连接到 `127.0.0.1`）和 `[::1]`。连接串只接受 `mysql://`，请勿附加查询参数或片段。密码中的特殊字符需要做 URL 百分号编码，例如 `#` 写成 `%23`。

从旧备份恢复时，按[数据库恢复步骤](./docs/database-recovery.md)依次应用并校验 Phase 1、Phase 2、Phase 3、Phase 4、Phase 5、Phase 6，让库结构与本项目的 Prisma 模型一致。

### Docker Compose 一键启动（api + mysql + redis + minio）

项目内置脱敏基线建表脚本（[01-schema.sql](./docker/mysql/init/01-schema.sql)，含 18 张表、Phase 1–6 索引/约束与 37 个触发器）和最小演示种子数据（[02-seed.sql](./docker/mysql/init/02-seed.sql)），`docker-compose.yml` 不含硬编码密码/密钥，首次执行 `pnpm docker:up` 自动生成随机高熵本机私有配置 `.env.docker`（`0600` 权限，已加入 `.gitignore`）并一键拉起完整环境：

```bash
# 在 shoppingstore-api-nest/ 目录下执行：首次自动生成 .env.docker 并启动全栈
pnpm docker:up

# 仅生成 .env.docker（或手动参考 .env.docker.example 修改端口与密码）
pnpm docker:init

# 查看容器状态与 API 日志
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker logs -f api

# 停止服务（保留数据卷） / 停止并清空数据卷
pnpm docker:down
docker compose --env-file .env.docker down -v
```

- 默认端口（全部仅绑定 `127.0.0.1`，避开本机 3306 / 6379）：
  - API：`http://127.0.0.1:3002`（Swagger：`http://127.0.0.1:3002/docs`）
  - MySQL：`127.0.0.1:3307`（内置 `--ngram-token-size=2` 与 `--default-time-zone=+00:00` 统一 UTC，健康检查使用应用账号实查业务表）
  - Redis：`127.0.0.1:6380`
  - MinIO API / Console：`http://127.0.0.1:9000` / `http://127.0.0.1:9001`（自动创建 `shoppingstore` 桶并仅开放 `s3:GetObject`，禁止匿名列桶；登录密码见本机 `.env.docker` 中的 `DOCKER_MINIO_ROOT_PASSWORD`）
- 预置本地演示账号：
  - 管理员：`admin` / `Admin123456!`
  - 买家：`buyer` / `Buyer123456!`
- **安全边界**：`docker-compose.yml` 挂载演示种子账号（`02-seed.sql`）且固定运行在 `NODE_ENV=development`，**仅限本机开发与学习演示，严禁直接用于生产部署**；生产部署须使用独立编排与外部 Secret 注入，且不要挂载 `02-seed.sql`。
- MinIO 镜像说明：因 MinIO 官方已下架 Docker Hub / Quay.io 免费社区镜像，Compose 默认锁定支持 `amd64`/`arm64` 双架构的社区镜像摘要（`pgsty/minio@sha256:...` / `pgsty/mc@sha256:...`），并支持通过 `DOCKER_MINIO_IMAGE` / `DOCKER_MC_IMAGE` 覆写。

### 本地通过 Docker 运行 Redis（用于缓存与 BullMQ 队列）

推荐使用 Docker 运行 `redis:7-alpine`（仅绑定本机回环地址 `127.0.0.1`，且与第 6 周 Docker Compose 保持一致）：

```bash
# 首次创建并启动容器
docker run -d --name shoppingstore-redis -p 127.0.0.1:6379:6379 redis:7-alpine

# 验证 Redis 已就绪（应返回 PONG）
docker exec shoppingstore-redis redis-cli ping

# 日常停止 / 再次启动
docker stop shoppingstore-redis
docker start shoppingstore-redis
```

在 `.env` 中配置 `REDIS_URL="redis://127.0.0.1:6379/0"`（应用使用 DB 0）与 `REDIS_TEST_URL="redis://127.0.0.1:6379/15"`（集成测试隔离使用 DB 15）。若本机暂不启 Redis，留空 `REDIS_URL` 即可降级为内存驱动（memory），确保离线单测与 E2E 零外部依赖；注意 memory 队列仅记录待取消任务、不会自动执行超时取消，真实环境的超时自动取消需启用 Redis + BullMQ（或调用 `reconcileExpiredOrders` 补偿）。

```bash
pnpm start:dev         # http://localhost:3002（3000/3001 被本机其他项目占用）
pnpm test              # 单元测试（离线，无需 MySQL / Redis）
pnpm test:e2e          # HTTP、购物全链路与 Swagger 守卫 E2E（离线，无需 MySQL / Redis / .env）
pnpm test:concurrency  # 真实 MySQL InnoDB 并发集成测试（需在 .env 配置独立测试库 CONCURRENCY_TEST_DATABASE_URL）
pnpm test:redis        # 真实 Redis 缓存失效 + BullMQ 延时取消集成测试（需启动 Docker Redis 并配置 REDIS_TEST_URL）
pnpm bench             # autocannon 压测脚本（对比 NestJS 与 Express 吞吐及延迟，传 --help 查看参数）
pnpm build             # 产物在 dist/
```

## 数据库

库结构变更后，运行 `pnpm prisma:pull` 将模型同步到 `prisma/schema.prisma`。`pnpm prisma:generate` 重新生成 Client，`pnpm prisma:studio` 可查看数据库内容。
`src/generated/prisma/` 是生成产物，不提交。

当前已开放接口与文档（标准 JSON 成功响应统一由全局 Interceptor 包裹为 `{ code: 0, data, message: 'ok' }`；异常响应统一由全局异常过滤器返回极简对称结构 `{ code: <HTTP状态码>, data: null, message }`，全链路附带 `x-request-id` 响应头）：

- `GET /`：健康检查占位接口（`@Public()`）
- `POST /auth/register`：用户注册（`bcryptjs` 哈希）
- `POST /auth/login`：账号密码登录（支持历史加盐 MD5 自动升级为 bcrypt，返回 JWT 与权限树）
- `GET /auth/me`：获取当前登录用户信息、角色与权限树（需 `Authorization: Bearer <token>`）
- `PATCH /users/me`、`POST /users/me/avatar`、`POST /users/me/password`：当前登录用户个人资料更新、头像上传（魔数校验 + `StorageService`）与修改密码
- `POST /users/password-reset/request`、`POST /users/password-reset/confirm`：找回密码申请与确认重置（`@Public()`，防账号枚举、36 位 SHA-256 摘要落库、30 分钟一次性消费 + `MailModule` `smtp`/`log`/`noop` 抽象）
- `GET /admin/users`、`GET /admin/users/:id`、`POST /admin/users`、`PATCH /admin/users/:id`、`DELETE /admin/users/:id`、`POST /admin/users/avatar`、`GET /admin/users/:id/roles`、`PUT /admin/users/:id/roles`：管理端用户分页检索与 CRUD、头像上传及用户角色分配（需对应 `userInfo:*` / `userRoleInfo:saveRoleData` 权限）
- `GET /admin/roles`、`GET /admin/roles/all`、`GET /admin/roles/:id`、`POST /admin/roles`、`PATCH /admin/roles/:id`、`DELETE /admin/roles/:id`、`GET /admin/roles/:id/permissions`、`PUT /admin/roles/:id/permissions`：管理端角色分页与全量下拉、角色 CRUD（重名保护与级联软删）及角色权限分配（需对应 `roleInfo:*` / `rolePermissionInfo:savePermission` 权限）
- `GET /admin/permissions/tree`、`GET /admin/permissions/:id`、`POST /admin/permissions`、`PATCH /admin/permissions/:id`、`DELETE /admin/permissions/:id`：管理端权限树与权限点 CRUD（父级防环、防自锁与叶子级联软删，需对应 `permissionInfo:*` / `rolePermissionInfo:savePermission` 权限）
- `GET /classifications/tree`、`GET /classifications`、`GET /classifications/:id`：商品分类树、分页检索与详情（`@Public()`）
- `POST /classifications`、`PATCH /classifications/:id`、`DELETE /classifications/:id`：商品分类管理 CRUD（需对应 `productClassfication:*` 权限，分类改名自动失效关联商品缓存）
- `GET /products`、`GET /products/:id`：商品分页搜索与详情（`@Public()`，详情接入 Redis Cache-Aside 缓存、负缓存防穿透与 Singleflight 防击穿）
- `POST /products`、`PATCH /products/:id`、`DELETE /products/:id`：商品管理 CRUD（需对应 `productInfo:*` 权限，写操作自动失效详情缓存）
- `POST /products/:id/photos`、`DELETE /products/:id/photos/:photoId`：商品图片上传（Multer 魔数校验 + `local` 本地磁盘 / `s3` MinIO 双轨存储）与软删
- `GET /cart`、`POST /cart/items`、`PATCH /cart/items/:id`、`DELETE /cart/items/:id`：买家购物车列表汇总、加购合并、修改数量/勾选与移除
- `GET /addresses`、`GET /addresses/default`、`GET /addresses/checked`、`GET /addresses/:id`、`POST /addresses`、`PATCH /addresses/:id`、`POST /addresses/:id/default`、`POST /addresses/:id/check`、`DELETE /addresses/:id`：买家收货地址管理（默认/选中同事务唯一互斥、跨用户隔离、软删保留历史订单引用）
- `POST /orders`、`POST /orders/from-cart`、`GET /orders`、`GET /orders/:orderNo`、`POST /orders/:orderNo/pay|cancel|confirm|return`：买家侧直接下单与购物车单事务结算（原子扣库存 + 服务端计价 + 对外 `order_no` + BullMQ 超时自动取消）、订单查询与状态机流转
- `GET /admin/orders`、`GET /admin/orders/:orderNo`、`POST /admin/orders/:orderNo/ship|cancel`、`DELETE /admin/orders/:orderNo`：管理侧订单查询、发货、取消与终态软删（需对应 `orderInfo:*` 权限）
- `GET /docs` / `GET /docs-json`：Swagger 接口文档（非生产环境启用，全接口覆盖）

## 迁移范围

按模块推进，顺序：认证 → 商品 → 订单。

> 本表反映旧 Express 后端的**整体迁移进度**。6 周计划（[docs/roadmap.md](docs/roadmap.md)）只覆盖核心链路：认证、商品、购物车、订单，以及缓存、队列、部署与 CI。表中标为「待迁移」的模块未纳入 6 周排期，属于后续工作，不影响 6 周迁移目标的完成。

| 原模块 | 新模块 | 状态 |
|---|---|---|
| `userInfoRouter` / `forgetAdminPasswordRouter` / `userRoleInfoRouter` | `auth` + `user` | 已完成（注册/登录/鉴权 + 自助资料/头像/改密 + 找回密码 `MailModule` + 管理端用户 CRUD 与角色分配） |
| `productInfoRouter` / `productClassficationRouter` / `photoInfoRouter` | `product` | 已完成（CRUD、分类树、搜索分页、图片上传与统一响应拦截器） |
| `categoryInfoRouter` / `postInfoRouter` / `postImgInfoRouter` | `post` | 待迁移 |
| `commentInfoRouter` | `comment` | 待迁移 |
| `shoppingCarRouter` | `cart` | 已完成（加购合并、列表汇总、修改数量/勾选、软删及 `POST /orders/from-cart` 结算闭环） |
| `orderInfoRouter` / `orderDetailInfoService` | `order` | 已完成（库存扣减防超卖、事务下单、`order_no`、6 状态机与并发集成测试） |
| `userAddressRouter` | `address` | 已完成（CRUD、默认/选中查询与互斥切换、单用户上限校验、跨用户隔离与软删除） |
| `roleInfoRouter` / `permissionInfoRouter` / `rolePermissionInfoRouter` | `rbac` | 已完成（角色分页与全量下拉、角色 CRUD、角色权限差量替换、权限树与权限 CRUD、父级防环、事务内锚点行锁与防自锁保护） |

## 目录

```
src/
├── main.ts           # 启动入口（NestExpressApplication）
├── app-setup.ts      # 全局 ValidationPipe、静态上传目录与 Swagger 初始化
├── app.module.ts     # 根模块（含全局 TransformResponseInterceptor）
├── app.controller.ts # 占位控制器
├── app.service.ts    # 占位服务
├── common/           # 统一响应拦截器、全局异常过滤器、pino 结构化日志与请求追踪、查询归一化与分页 DTO
├── cache/            # Redis / Memory / Noop 缓存抽象与商品详情 Cache-Aside 门面
├── queue/            # BullMQ / Memory / Noop 延时队列抽象与订单超时调度器
├── storage/          # 存储接口抽象、本地磁盘实现与 S3/MinIO 对象存储实现（STORAGE_DRIVER=s3|local）
├── mail/             # 邮件发送抽象与 smtp/log/noop 三驱动（MAIL_DRIVER=smtp|log|noop）
├── auth/             # 认证模块、JWT 策略、RBAC Guard 与共享账号并发锁
├── user/             # 用户自助、找回密码、管理端用户 CRUD 与角色分配模块（Controller/Service/Repository）
├── rbac/             # 管理端角色 CRUD、角色权限分配与权限树管理模块（Controller/Service/Repository）
├── product/          # 商品、分类树、库存与图片上传模块（Controller/Service/Repository）
├── cart/             # 买家购物车模块（Controller/Service/Repository）
├── address/          # 买家收货地址模块（Controller/Service/Repository）
├── order/            # 订单模块、6 状态机、防超卖扣减、购物车结算、BullMQ 超时取消 Worker 与管理侧 RBAC 接口
├── prisma/           # PrismaModule / PrismaService
└── generated/        # Prisma Client 生成产物（不提交）

prisma/
├── schema.prisma     # 数据模型（含 Phase 4–6 分类树、索引与订单库存字段）
└── sql/              # Phase 1–6 迁移与校验脚本

prisma7.config.ts     # Prisma 7 配置（读取 DATABASE_URL）
test/                 # 离线 e2e（含购物全链路与 Swagger 守卫）、MySQL 并发与 Redis/BullMQ 集成测试
docs/
├── 2026-12-11-auth-design.md    # 认证与 RBAC 鉴权底座设计
├── 2026-12-14-product-design.md # 商品模块、分类树、图片上传与统一响应设计
├── 2026-12-21-order-design.md   # 订单模块、库存防超卖与状态机设计
├── 2026-12-24-week5-design.md   # 第 5 周缓存、BullMQ 队列、购物车闭环、日志异常与 Swagger 设计
├── 2026-12-24-week6-deploy-minio-ci.md # 第 6 周阶段一：MinIO 对象存储、Docker Compose 一键编排与 GitHub Actions CI 设计
├── 2026-12-24-week6-benchmark-and-retrospective.md # 第 6 周阶段二：autocannon 对比压测报告与 6 周重构复盘
├── 2026-12-29-rbac-design.md    # RBAC 角色与权限管理模块设计
├── database-schema.md           # 18 张表的完整设计（从 dump 反解）
├── database-recovery.md         # 数据库恢复步骤
├── db-design/                   # 数据库演进与前端联调待办
├── roadmap.md                   # 6 周学习与迁移清单
└── tools/parse_schema.py        # schema 反解脚本
```

## 相关项目

- `../shoppingstore-pc`：Vue3 + Element Plus 管理后台（保留，作为联调方）
- `../shoppingstore-app`：Vue3 + Vant 移动端（保留，作为联调方）

## 旧版本

原 Express 版本在 `~/Desktop/studyRecord/shopping/shoppingstore-api`，
保留不删，用于对照。
