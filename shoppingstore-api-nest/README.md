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
| 鉴权 | `@nestjs/passport` + JWT + RBAC Guard（已接入） | 手写 jwt + permissionCheck |
| 校验 | `class-validator` + DTO（已接入） | 无 |
| 文档 | `@nestjs/swagger`（已接入，`/docs`） | 无 |
| 测试 | Vitest + Supertest | 无 |
| 部署 | Docker Compose（计划） | 无 |

## 运行

需要 Node.js 22.12 以上（Prisma 7 的运行时要求）。如果 `node -v` 是 20，先切版本：

```bash
nvm alias default 22.23.1   # 或你本机已有的 22.x
```

```bash
pnpm install
cp -n .env.example .env
```

启动前，确认已导入本机的 `shopping_store` 数据库并创建应用账号 `nest_app`。在 `.env` 中填写该账号的 `DATABASE_URL`（避免使用 root）、`JWT_SECRET`（至少 32 位随机字符）及可选的 `LEGACY_MD5_SALT`（用于兼容旧库加盐 MD5 密码登录惰性升级）。主机支持 `127.0.0.1`、`localhost`（连接到 `127.0.0.1`）和 `[::1]`。连接串只接受 `mysql://`，请勿附加查询参数或片段。密码中的特殊字符需要做 URL 百分号编码，例如 `#` 写成 `%23`。

从旧备份恢复时，按[数据库恢复步骤](./docs/database-recovery.md)依次应用并校验 Phase 1、Phase 2、Phase 3，让库结构与本项目的 Prisma 模型一致。

```bash
pnpm start:dev     # http://localhost:3002（3000/3001 被本机其他项目占用）
pnpm test          # 单元测试
pnpm test:e2e      # HTTP 和配置检查，无需启动 MySQL 或填写 .env
pnpm build         # 产物在 dist/
```

## 数据库

库结构变更后，运行 `pnpm prisma:pull` 将模型同步到 `prisma/schema.prisma`。`pnpm prisma:generate` 重新生成 Client，`pnpm prisma:studio` 可查看数据库内容。
`src/generated/prisma/` 是生成产物，不提交。

当前已开放接口与文档：

- `GET /`：健康检查占位接口（`@Public()`）
- `POST /auth/register`：用户注册（`bcryptjs` 哈希）
- `POST /auth/login`：账号密码登录（支持历史加盐 MD5 自动升级为 bcrypt，返回 JWT 与权限树）
- `GET /auth/me`：获取当前登录用户信息、角色与权限树（需 `Authorization: Bearer <token>`）
- `GET /docs`：Swagger 接口文档（非生产环境启用）

## 迁移范围

按模块推进，顺序：认证 → 商品 → 订单。

| 原模块 | 新模块 | 状态 |
|---|---|---|
| `userInfoRouter` / `forgetAdminPasswordRouter` | `auth` + `user` | `auth` 已完成（`user` CRUD 与找回密码待迁移） |
| `productInfoRouter` / `productClassficationRouter` / `photoInfoRouter` | `product` | 待迁移 |
| `categoryInfoRouter` / `postInfoRouter` / `postImgInfoRouter` | `post` | 待迁移 |
| `commentInfoRouter` | `comment` | 待迁移 |
| `shoppingCarRouter` | `cart` | 待迁移 |
| `orderInfoRouter` / `orderDetailInfoService` | `order` | 待迁移 |
| `userAddressRouter` | `address` | 待迁移 |
| `roleInfoRouter` / `permissionInfoRouter` / `rolePermissionInfoRouter` | `rbac` | 鉴权 Guard 与权限树已就绪（管理 CRUD 待迁移） |

## 目录

```
src/
├── main.ts           # 启动入口
├── app-setup.ts      # 全局 ValidationPipe 与 Swagger 初始化
├── app.module.ts     # 根模块
├── app.controller.ts # 占位控制器
├── app.service.ts    # 占位服务
├── auth/             # 认证模块、JWT 策略与 RBAC Guard
├── prisma/           # PrismaModule / PrismaService
└── generated/        # Prisma Client 生成产物（不提交）

prisma/
├── schema.prisma     # 数据模型（由 prisma db pull 生成）
└── sql/              # Phase 1 / Phase 2 / Phase 3 迁移与校验脚本

prisma7.config.ts     # Prisma 7 配置（读取 DATABASE_URL）
test/                 # e2e 测试
docs/
├── 2026-12-11-auth-design.md # 认证与 RBAC 鉴权底座设计
├── database-schema.md        # 18 张表的完整设计（从 dump 反解）
├── database-recovery.md      # 数据库恢复步骤
├── db-design/                # 数据库演进与前端联调待办
├── roadmap.md                # 6 周学习与迁移清单
└── tools/parse_schema.py     # schema 反解脚本
```

## 相关项目

- `../shoppingstore-pc`：Vue3 + Element Plus 管理后台（保留，作为联调方）
- `../shoppingstore-app`：Vue3 + Vant 移动端（保留，作为联调方）

## 旧版本

原 Express 版本在 `~/Desktop/studyRecord/shopping/shoppingstore-api`，
保留不删，用于对照。
