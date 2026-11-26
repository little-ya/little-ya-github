# shoppingstore-api-nest

`shoppingstore-api`（Express 版）的 NestJS 重写项目。

## 为什么要重写

原项目能跑通业务，但存在一批工程问题：没有连接池、密钥硬编码、密码用 md5、
错误一律返回 500、缺少输入校验和测试。重写的目标不是"换个框架再写一遍"，
而是把这些问题在正确的架构下解决掉，并补上原项目完全缺失的工程能力。

## 技术栈

| 层 | 选型 | 对应原项目 |
|---|---|---|
| 框架 | NestJS 11 | Express 4 |
| 语言 | TypeScript（strict） | JavaScript |
| ORM | Prisma | 手写 SQL + mysql2 |
| 数据库 | MySQL 8+ | MySQL 5.7 |
| 鉴权 | `@nestjs/passport` + JWT + RBAC Guard | 手写 jwt + permissionCheck |
| 校验 | `class-validator` + DTO | 无 |
| 文档 | `@nestjs/swagger` | 无 |
| 缓存/队列 | Redis + BullMQ | 无 |
| 测试 | Jest + Supertest | 无 |
| 部署 | Docker Compose | 无 |

## 迁移范围

按模块推进，顺序：认证 → 商品 → 订单。

| 原模块 | 新模块 | 状态 |
|---|---|---|
| `userInfoRouter` / `forgetAdminPasswordRouter` | `auth` + `user` | 待迁移 |
| `productInfoRouter` / `productClassficationRouter` / `photoInfoRouter` | `product` | 待迁移 |
| `categoryInfoRouter` / `postInfoRouter` / `postImgInfoRouter` | `post` | 待迁移 |
| `commentInfoRouter` | `comment` | 待迁移 |
| `shoppingCarRouter` | `cart` | 待迁移 |
| `orderInfoRouter` / `orderDetailInfoService` | `order` | 待迁移 |
| `userAddressRouter` | `address` | 待迁移 |
| `roleInfoRouter` / `permissionInfoRouter` / `rolePermissionInfoRouter` | `rbac` | 待迁移 |

## 目录

```
shoppingstore-api-nest/
├── docs/
│   ├── database-schema.md      # 18 张表的完整设计（从 dump 反解）
│   ├── database-recovery.md    # 数据库恢复步骤
│   ├── roadmap.md              # 6 周学习与迁移清单
│   └── tools/parse_schema.py   # schema 反解脚本
└── README.md
```

## 相关项目

- `../shoppingstore-pc`：Vue3 + Element Plus 管理后台（保留，作为联调方）
- `../shoppingstore-app`：Vue3 + Vant 移动端（保留，作为联调方）

## 旧版本

原 Express 版本在 `~/Desktop/studyRecord/shopping/shoppingstore-api`，
保留不删，用于对照。
