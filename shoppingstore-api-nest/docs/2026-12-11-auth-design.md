# 认证与 RBAC 鉴权底座设计

- **日期**：2026-12-11（最后更新：2026-12-14）
- **适用项目**：`shoppingstore-api-nest`
- **风险等级**：高风险（认证授权、数据库表结构变更、公共 API 契约）
- **状态**：已实施

---

## 1. 背景、目标与非目标

### 背景
`shoppingstore-api-nest` 已完成 Prisma 7 接入与数据库 Phase 1/2 改造，进入 [roadmap.md](roadmap.md) 第 2 周里程碑——认证模块迁移。旧 Express 后端存在密码使用 MD5、JWT 密钥硬编码、缺少输入校验与无测试覆盖等问题，本轮在 NestJS 中建立安全的认证与 RBAC 鉴权底座。

### 目标
1. 数据库 `user_info.password` 扩容至 `VARCHAR(255)`，同步 Prisma schema，支持存储 60 字符 bcrypt 哈希。
2. 提供认证接口：`POST /auth/register`、`POST /auth/login`、`GET /auth/me`。
3. 实现密码安全升级：新注册使用 bcrypt；登录时兼容旧 Express 的加盐 32 位 MD5 哈希（通过环境变量 `LEGACY_MD5_SALT` 配置），验证通过后自动惰性升级写回 bcrypt。
4. 建立全局鉴权与校验基础设施：
   - 全局 `ValidationPipe`（DTO 校验）；
   - 全局 `JwtAuthGuard`（默认所有接口需登录，显式 `@Public()` 放行）；
   - 全局 `PermissionsGuard`（配合 `@Permissions(...)` / `@Roles(...)`，对应原 `permissionCheck`）。
5. 接入 `@nestjs/swagger`（`/docs`），生成认证与 Bearer 鉴权接口文档。
6. 同步更新 [2026-12-10-frontend-integration.md](db-design/2026-12-10-frontend-integration.md) 中的鉴权联调说明。

### 非目标
- **不迁移**用户管理 CRUD（列表、增删改、头像上传）与找回密码（`forget_admin_password`），留作后续独立 `user` 模块。
- **不修改** `shoppingstore-pc` 与 `shoppingstore-app` 前端代码（按既有联调策略，差异记入联调待办）。
- **不引入**全局统一响应包装 Interceptor（归属第 3 周；本轮接口返回标准 JSON 对象，后续加 Interceptor 可直接包裹，无破坏性冲突）。
- **不实现** Refresh Token 与 Redis Token 黑名单（第 5 周引入 Redis 后再评估）。

---

## 2. 关键设计决策与约束

| 决策项 | 已确认方案 | 反转条件（触发重开） |
|---|---|---|
| `user_info.password` 扩容与历史 MD5 策略 | **原地扩列 + 登录时惰性升级**（`VARCHAR(36)` → `VARCHAR(255)`；登录命中旧加盐 MD5 校验通过后自动重算 bcrypt 写回） | 需旧 Express 后端继续连接同一数据库正常登录，或不再需要保留历史测试账号 |
| 本轮交付范围 | **纯认证 + RBAC 鉴权底座**（注册、登录、当前用户与权限树、JWT Guard + RBAC Guard、全局 DTO 校验、Swagger） | 需本轮一并迁完用户管理 CRUD / 找回密码，或希望把 RBAC Guard 延后到 `rbac` 模块 |

### 仓库既有约束
- **ESM + NodeNext**：`package.json` 为 `"type": "module"`，`tsconfig.json` 为 `moduleResolution: "nodenext"` + `strict: true`，所有源码相对导入必须带 `.js` 后缀。
- **无硬编码密钥**：`JWT_SECRET` 与 `LEGACY_MD5_SALT` 均从环境变量读取；`JWT_SECRET` 缺失或长度 `< 32` 时快速失败。
- **表结构现实**：
  - `user_info` 中 `nick_name`、`avatar`、`telephone`、`email`、`create_at` 均为 `NOT NULL` 且无默认值；`account` 尚无唯一索引（历史库存在重复账号，登录按 `orderBy: { id: 'asc' }` 稳定命中主账号）。
  - `user_info`、`user_role_info`、`role_info`、`role_permission_info`、`permission_info` 均含软删除字段 `is_del`，所有查询必须过滤 `is_del: false`。
  - `permission_info` 当前以 `parent_id = 0` 表示根节点（`parent_id` 为 `NOT NULL`），建树需兼容 `0` 与未来迁移后的 `null`。
- **测试约束**：`pnpm test:e2e` 需在不启动 MySQL、不依赖真实 `.env` 的环境下独立通过（参考 `test/app.e2e-spec.ts`）。

---

## 3. 数据库变更与迁移

### DDL 脚本
新增 [phase3-auth-password.sql](../prisma/sql/phase3-auth-password.sql) 与只读校验脚本 [phase3-auth-password-verify.sql](../prisma/sql/phase3-auth-password-verify.sql)：

```sql
ALTER TABLE user_info
  MODIFY COLUMN password VARCHAR(255) NOT NULL
  COMMENT '密码哈希（bcrypt，兼容历史 MD5 惰性升级）';
```

### 执行顺序与安全控制
1. 执行前备份当前 `shopping_store` 数据库到 `shoppingstore-api-nest/backups/`（本地忽略目录，禁止提交）。
2. 执行 `phase3-auth-password.sql`（仅扩宽列，不修改行数据，不会误刷 `update_at`）。
3. 执行 `phase3-auth-password-verify.sql` 校验列类型为 `varchar(255)`、`IS_NULLABLE = 'NO'` 且行数与历史数据无损。
4. 运行 `pnpm prisma:pull` 与 `pnpm prisma:generate` 同步 `prisma/schema.prisma`。

### 回滚边界
- **无账号升级前**：可直接 `MODIFY COLUMN password VARCHAR(36) NOT NULL` 回退。
- **已有账号写入 60 字符 bcrypt 后**：不可直接缩列，需从执行前备份恢复 `user_info`。

---

## 4. 架构设计与接口契约

### 新增依赖
- 运行时：`@nestjs/jwt`、`@nestjs/passport`、`passport`、`passport-jwt`、`bcryptjs`（内置 TypeScript 类型）、`class-validator`、`class-transformer`、`@nestjs/swagger`
- 开发时：`@types/passport-jwt`
- 说明：选用 `bcryptjs`（纯 JS，输出标准 60 字符 `$2a$`/`$2b$` 哈希），避免 Node 22/24 原生 C++ 扩展编译问题；通过 `PasswordService` 封装，后续可无痛替换底层实现。

### 环境变量（见 `.env.example`）
```dotenv
# JWT 配置：密钥至少 32 位随机字符（必填，禁止提交真实密钥）
JWT_SECRET=""
JWT_EXPIRES_IN="24h"

# 兼容旧 Express 历史 MD5 密码的盐值（迁移完成移除 MD5 兼容后可删除；含 $ 等字符请用单引号包裹）
LEGACY_MD5_SALT=""
```
- `JWT_SECRET` 缺失或长度 `< 32` 时，在模块初始化阶段抛出明确错误（fail-fast），错误信息不回显密钥值。

### 目录与组件划分
```text
shoppingstore-api-nest/src/
├── app-setup.ts                    # 全局 ValidationPipe 与 Swagger (/docs) 初始化
└── auth/
    ├── auth.module.ts              # 注册 JwtModule、PassportModule、全局 Guards、AuthController/Services
    ├── auth.controller.ts          # POST /auth/register, POST /auth/login, GET /auth/me
    ├── auth.service.ts             # 注册、登录（含 MD5 惰性升级）、获取用户与 RBAC 信息
    ├── jwt-config.ts               # JWT_SECRET 强校验与过期时间读取
    ├── password.service.ts         # bcrypt 哈希/校验 + 历史加盐 MD5 识别与常时间比对
    ├── jwt.strategy.ts             # Bearer Token 解析 + 用户有效性校验（is_del = false）
    ├── decorators/
    │   ├── public.decorator.ts     # @Public()
    │   ├── permissions.decorator.ts# @Permissions(...keys)
    │   ├── roles.decorator.ts      # @Roles(...roleNames)
    │   └── current-user.decorator.ts # @CurrentUser()
    ├── guards/
    │   ├── jwt-auth.guard.ts       # 全局 JWT Guard（识别 @Public）
    │   └── permissions.guard.ts    # 全局 RBAC Guard（识别 @Permissions / @Roles）
    ├── dto/
    │   ├── register.dto.ts         # 注册入参校验 + Swagger 注解
    │   ├── login.dto.ts            # 登录入参校验 + Swagger 注解
    │   └── auth-response.dto.ts    # 响应模型定义 + Swagger 注解
    ├── types/
    │   └── auth-user.interface.ts  # JwtPayload / AuthenticatedUser
    └── utils/
        └── build-permission-tree.ts# 纯函数：构建权限树（按 sort / id 排序，防环）
```

### 公共 API 契约

1. **`POST /auth/register`**（`@Public()`，HTTP `201`）
   - 请求体（`RegisterDto`）：
     - `account`: `string`（必填，去首尾空格，3–50 字符）
     - `password`: `string`（必填，6–64 字符，不做 trim）
     - `nick_name?`: `string`（可选，默认同 `account`，≤ 50 字符）
     - `telephone?`: `string`（可选，默认 `""`，≤ 30 字符）
     - `email?`: `string`（可选，若提供需符合邮箱格式，默认 `""`）
     - `avatar?`: `string`（可选，默认 `""`，≤ 255 字符）
   - 行为：检查 `user_info` 中 `account` 且 `is_del = false` 是否存在；存在返回 `409 Conflict`；否则写入 bcrypt 哈希并签发 JWT。
   - 响应体：`{ accessToken, user }`（不含 `password`）。

2. **`POST /auth/login`**（`@Public()`，`@HttpCode(HttpStatus.OK)`，HTTP `200`）
   - 请求体（`LoginDto`）：`account`（必填非空字符串，去首尾空格）、`password`（必填非空字符串，不做 trim）。
   - 行为：
     - 按 `where: { account, is_del: false }, orderBy: { id: 'asc' }` 查询 `user_info`。
     - `PasswordService.verify(plain, stored)`：
       - 若 `stored` 以 `$2a$` / `$2b$` / `$2y$` 开头，走 `bcryptjs.compare`（`needsUpgrade = false`）；
       - 若 `stored` 匹配 `/^[a-f0-9]{32}$/i`，计算 `md5(plain + LEGACY_MD5_SALT)` 并使用 `crypto.timingSafeEqual` 比较（命中则 `needsUpgrade = true`）；
       - 其他格式直接返回 `valid = false`。
     - 不存在或校验失败：统一抛 `401 UnauthorizedException('账号或密码错误')`。
     - 若 `needsUpgrade = true`：生成新 bcrypt 哈希并 `update` 写回 `user_info.password`（若写回异常记录错误日志，不阻断本次已验证登录，下次登录重试升级）。
     - 查询用户的有效角色（`roles`）、有效权限标识（`permissionKeys`）与权限树（`permissionTree`），签发 JWT（Payload：`{ sub: user.id, account: user.account }`）。
   - 响应体：`{ accessToken, user, roles, permissionKeys, permissionTree }`。

3. **`GET /auth/me`**（受 `JwtAuthGuard` 保护，HTTP `200`）
   - 请求头：`Authorization: Bearer <accessToken>`
   - 响应体：`{ user, roles, permissionKeys, permissionTree }`（不含 `accessToken` 与 `password`）。

4. **既有接口兼容**：
   - `AppController` 的 `GET /` 标记 `@Public()`，保持匿名可访问与既有 `test/app.e2e-spec.ts` 通过。

### 全局管道、Guard 与 Swagger
- **全局 `ValidationPipe`**（`src/app-setup.ts`，供 `main.ts` 和 e2e 测试共用）：`whitelist: true`、`forbidNonWhitelisted: true`、`transform: true`。
- **Guard 执行顺序**（`AuthModule` 通过 `APP_GUARD` 顺序注册）：
  1. `JwtAuthGuard`：检查 `@Public()`；非公开接口验证 Bearer JWT，并在 `JwtStrategy.validate` 确认用户未软删（`is_del = false`），将 `{ userId, account }` 挂载到 `req.user`。
  2. `PermissionsGuard`：若标记 `@Public()` 或未声明 `@Permissions` 与 `@Roles`，直接放行；否则实时查库校验：`@Roles` 为 OR 语义、`@Permissions` 为 AND 语义，不满足抛 `403 ForbiddenException`。
- **Swagger**：`SwaggerModule.setup('docs', app, document)`，启用 `addBearerAuth()`。

---

## 5. 信任边界与错误处理

| 场景 | HTTP 状态码 | 行为 |
|---|---|---|
| DTO 缺失必填项 / 密码 < 6 位 / 含未声明字段 | `400 Bad Request` | `ValidationPipe` 返回字段级校验错误 |
| 登录账号不存在 / 密码错误 / 用户已软删 | `401 Unauthorized` | 统一提示 `账号或密码错误`，不泄露账号是否存在 |
| 受保护接口缺少 Token / Token 过期或篡改 / 对应用户已软删 | `401 Unauthorized` | `JwtAuthGuard` / `JwtStrategy` 拒绝 |
| 已登录但缺少所需 `@Permissions` 或 `@Roles` | `403 Forbidden` | `PermissionsGuard` 拒绝 |
| 注册时 `account` 已被未软删用户占用 | `409 Conflict` | 返回 `账号已存在` |
| `JWT_SECRET` 缺失或长度 < 32 | 启动失败 | Fail-fast 抛错，禁止带弱密钥启动 |
| 任意认证响应 | — | 显式映射安全字段，绝对不返回 `password` |

---

## 6. 测试策略与验收结果

- **单元测试（`pnpm test`）**：覆盖 `PasswordService`（含 bcrypt / 历史无盐与加盐 MD5）、`readJwtConfig`、`buildPermissionTree`、`AuthService`、`PermissionsGuard`。
- **E2E 测试（`pnpm test:e2e`）**：mock `PrismaService` 并使用 `vi.stubEnv`（无需 MySQL 与 `.env`），覆盖 `/auth/register`、`/auth/login`（含加盐 MD5 惰性升级）、`/auth/me`（含软删后旧 Token 失效）、`@Permissions`/`@Roles` 守卫与 `/docs-json` Swagger 文档。
- **真实库联调**：本地执行 `phase3-auth-password.sql` 扩列后，通过 Apifox 实测注册、历史账号加盐 MD5 登录升级与 Bearer Token 鉴权通过。

---

## 7. 风险、取舍与回滚

- **并发注册保护**：因 `user_info.account` 暂未建数据库唯一索引，注册采用「先算 bcrypt 哈希 → 单一 `ReadCommitted` 事务内（`maxWait: 2s / timeout: 8s`）通过 `SELECT id FROM user_info ORDER BY id ASC LIMIT 1 FOR UPDATE` 锁定主键最小锚点行（空表极端场景自动回退 `RepeatableRead` + `P2034` 死锁重试）→ 同事务内判重与 `INSERT` → 捕获 Prisma `P2002` 兜底 409（`1205`/`1213`/`P2034`/`P2028` 与驱动超时统一返回 409 busy）」，将互斥锁与写事务绑定在同一数据库会话，连接断开即自动回滚，杜绝失锁提交与会话锁泄漏；后续补唯一约束时统一加 `UNIQUE` 索引。
- **每次权限校验查库**：`PermissionsGuard` 走轻量查询 `getUserRolesAndPermissionKeys`（仅查 `role_name` 和 `permission_key`，不构建菜单树），保证权限变更即时生效；当前权限表仅 45 行、角色表 8 行，开销极低，第 5 周引入 Redis 后可按需加缓存。
- **惰性升级触发 `update_at`**：历史账号首次登录升级密码会更新该行 `update_at`，符合密码列变更语义；待所有历史账号完成升级后可移除 `LEGACY_MD5_SALT` 兼容分支。
- **应用回滚**：代码层为新增 `auth` 模块，未破坏既有路由或前端文件，可直接回退 commit；数据库层回滚见第 3 节。
