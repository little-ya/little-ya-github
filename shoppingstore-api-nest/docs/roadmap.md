# 迁移与学习清单

目标：6 周内把 `shoppingstore-api` 迁移到 NestJS，并补上原项目缺失的工程能力。
每天 2 小时，每周一个可验证的产出。

## 环境前置（已完成）

- [x] Node.js / pnpm
- [x] MySQL 26.10（本地 3306）
- [x] Git + GitHub 私有仓库 `little-ya-github`
- [ ] 数据库导入 `shopping_store.sql`
- [ ] 数据库账号：不要再让应用用 root 连接

## 第 1 周：TypeScript + 数据库改造

- [ ] 用 TypeScript 写 3 个练习：接口、泛型、装饰器
- [ ] 读懂 `docs/database-schema.md` 里的 18 张表
- [ ] 给 `product_info.product_name`、`order_info.user_id` 等热点列设计索引
- [ ] 用 `EXPLAIN` 对比加索引前后的执行计划
- [ ] 造 10 万行数据，跑一次慢查询，记录耗时
- [ ] 修原项目 3 个问题：连接池、CORS 配置、密码哈希

## 第 2 周：NestJS 骨架 + 认证

- [ ] `pnpm dlx @nestjs/cli new` 初始化项目（strict 模式）
- [ ] 配置 `ConfigModule`，把数据库和 JWT 密钥放进 `.env`
- [ ] 接入 Prisma，`prisma db pull` 反向生成模型
- [ ] 迁移登录/注册：DTO 校验、bcrypt 哈希、JWT 签发
- [ ] 实现 JWT Guard + 角色 Guard（对应原 `permissionCheck`）
- [ ] 加 `@nestjs/swagger`，生成登录接口文档

## 第 3 周：商品模块

- [ ] 商品 CRUD（Module / Controller / Service / Repository 分层）
- [ ] 分页 + 模糊搜索（对应原 `paramsInit` 的能力）
- [ ] 商品分类树（对应原 `buildTreeData`）
- [ ] 图片上传（Multer → 对象存储或本地）
- [ ] 用 Interceptor 统一响应格式（替代原 `ResultJson`）
- [ ] 补 `product` 模块的单元测试

## 第 4 周：订单模块（核心）

- [ ] 新增库存字段与扣减逻辑，防超卖
- [ ] 用 `prisma.$transaction` 实现下单：校验库存 → 扣减 → 建订单 → 建明细
- [ ] 生成对外订单号（不用自增 id）
- [ ] 订单状态机（待付款/待发货/已发货/已完成/已取消）
- [ ] 写一个并发下单测试，验证不会超卖
- [ ] 记录：事务隔离级别、脏读/幻读在本场景的表现

## 第 5 周：缓存、队列、测试、文档

- [ ] Redis 缓存商品详情，设计缓存失效策略
- [ ] BullMQ 处理超时未支付订单自动取消
- [ ] e2e 测试：登录 → 加购 → 下单 → 查订单
- [ ] Swagger 全覆盖
- [ ] 结构化日志（pino）+ 全局异常过滤器

## 第 6 周：部署与复盘

- [ ] Docker Compose：api + mysql + redis 一键启动
- [ ] GitHub Actions：lint + test
- [ ] `autocannon` 压测，对比 Express 版本
- [ ] 写复盘：NestJS 相比 Express 到底解决了什么

## 已知技术债（来自旧库分析）

- [ ] `product_info` 没有库存字段
- [ ] `order_info` 没有对外订单号
- [ ] `order_status` 用 varchar 存数字
- [ ] `order_detail_info.product_count` 用 varchar 存数量
- [ ] `post_info.praise/hate` 用 longtext 存用户列表
- [ ] `permission_info.parent_id` 无外键无索引
- [ ] 全库缺业务唯一约束（权限标识、角色名、分类名）
- [ ] 连接池缺失、密钥硬编码、密码 md5（仅存在于旧项目，新项目不再重复）

## 验收标准

- 三个前端页面（登录、商品列表、下单）能在新后端上跑通
- `pnpm test` 全绿
- `docker compose up` 一条命令起服务
- 压测数据优于 Express 版本
