# RBAC 管理模块设计

- **日期**：2026-12-29
- **适用项目**：`shoppingstore-api-nest`
- **风险等级**：高风险（认证授权、公共 API 契约、多表级联软删除与并发一致性）
- **状态**：已批准并实施

---

## 1. 背景、目标与非目标

### 背景
`shoppingstore-api-nest` 已完成认证与 RBAC 鉴权底座（`auth` 模块，含全局 `JwtAuthGuard`、`PermissionsGuard` 与权限树构建）以及管理端用户与用户角色分配（`user` 模块，`user_role_info`）。参照 [README.md](../README.md) 迁移范围表，原 Express 后端的 `roleInfoRouter`、`permissionInfoRouter`、`rolePermissionInfoRouter` 对应的 **RBAC 管理 CRUD** 尚未迁移。

### 目标
1. 新增独立的 `rbac` 模块（`Controller / Service / Repository` 分层），完整承接角色管理、角色权限分配与权限树管理共 **13 个管理端 REST 接口**。
2. 沿用既有数据库表（`role_info`、`permission_info`、`role_permission_info`、`user_role_info`），**零 DDL 变更**，保持与 `auth`、`user` 及存量数据的兼容。
3. 补齐原 Express 缺失的工程安全边界：应用层并发唯一性保护（`role_name`、`permission_key`）、权限树父级修改防环、内置默认买家角色保护、管理员防自锁校验、事务行锁与差量更新、完整 Swagger 文档与测试矩阵（单测 + 离线 E2E + Swagger 守卫 + 真实 MySQL 并发测试）。
4. 同步更新本地演示种子 [02-seed.sql](../docker/mysql/init/02-seed.sql)、[README.md](../README.md) 与 [2026-12-10-frontend-integration.md](db-design/2026-12-10-frontend-integration.md)。

### 非目标
- **不修改** `shoppingstore-pc` 或 `shoppingstore-app` 前端代码（差异统一追加到前端联调待办）。
- **不执行**数据库 DDL 迁移（`permission_info.parent_id` 改 `NULL` + 自引用外键、`role_name`/`permission_key` DB 唯一索引继续按 [docs/db-design/README.md](db-design/README.md) 计划延后至前端切换完成）。
- **不改造**全局 `PermissionsGuard` 的 `@Permissions(...)` AND 语义，也不引入 Redis 权限缓存（当前 `permission_info` ~45 行、`role_info` ~8 行，实时查库确保权限修改与角色删除即时生效）。
- **不重复实现**用户-角色分配接口（已由 `user` 模块的 `GET/PUT /admin/users/:id/roles` 承接）。

---

## 2. 已确认的决策与仓库约束

### 用户已确认决策
| 决策项 | 确认方案 | 反转条件 |
|---|---|---|
| 高危删除与防自锁策略 | **选项 B（宽松级联 + 核心保护）**：<br>1. 删角色允许直接软删并级联软删关联的 `user_role_info` 与 `role_permission_info`；仅拦截默认买家角色（`id = 2`）与会导致当前操作者失权的角色（`409`）。<br>2. 删权限在存在未删除子权限时拒绝（`409`）；无子权限时允许软删并级联软删 `role_permission_info`，同时拦截会导致当前操作者失去管理权限的删除（`409`）。<br>3. 角色授权替换拦截会导致当前操作者失去 `rolePermissionInfo:savePermission` 的变更（`409`）。 | 后续若将角色管理开放给非超级管理员的分级运维角色，需要防止误删已绑定用户的角色时，改回“有用户绑定拒删（选项 A）”。 |

### 已核实的仓库约束
- **ESM + NodeNext**：源码相对导入必须携带 `.js` 后缀。
- **统一响应与异常契约**：标准成功响应由 `TransformResponseInterceptor` 包裹为 `{ code: 0, data, message: 'ok' }`；异常响应由 `AllExceptionsFilter` 返回 `{ code: <HTTP状态码>, data: null, message }`；所有 4xx Swagger 响应须声明 `ApiErrorResponseDto`。
- **表结构与存量数据现实**：
  - `role_info`：`role_name VARCHAR(255) NOT NULL`，无 DB 唯一索引，含 `is_del` / `deleted_at` / `created_by` / `updated_by` / `deleted_by`。
  - `permission_info`：`permission_name` / `permission_key` 为 `VARCHAR(255) NOT NULL`，`permission_type INT NOT NULL`（`0` 目录 / `1` 页面 / `2` 按钮），`parent_id INT NOT NULL`（根节点为 `0`，已有索引 `idx_permission_parent`），`sort INT NOT NULL DEFAULT 0`，`icon` / `route_path` / `component_path` / `marks` 可为 `NULL`；历史备份库存在少量脏数据（如 `id=41` 自引用 `parent_id=41`、`id=45` 指向已软删父节点 `44`，且二者共享 `firstPage:getListByPage`）。
  - `role_permission_info` / `user_role_info`：均为关联表，含外键 `ON UPDATE RESTRICT`、`is_del` 与审计字段，无联合唯一索引（历史上可能存在重复有效绑定行）。
  - `user` 模块默认新用户绑定 `DEFAULT_BUYER_ROLE_ID = 2`（见 [user.constants.ts](../src/user/user.constants.ts)）。
- **既有权限标识**（沿用历史库及 PC 端 `v-permission-check`）：
  - 角色：`roleInfo:getListByPage`、`roleInfo:add`、`roleInfo:update`、`roleInfo:deleteById`
  - 角色授权：`rolePermissionInfo:savePermission`
  - 权限：`permissionInfo:getPermissionTreeData`、`permissionInfo:add`、`permissionInfo:update`、`permissionInfo:deleteById`

---

## 3. 架构设计与模块划分

### 目录结构
```text
shoppingstore-api-nest/src/rbac/
├── rbac.module.ts                        # 导入 PrismaModule、AuthModule，注册 Controllers/Services/Repositories
├── rbac.constants.ts                     # DEFAULT_BUYER_ROLE_ID、MAX_ASSIGNABLE_PERMISSIONS、权限类型与自锁保护常量
├── controllers/
│   ├── admin-role.controller.ts          # /admin/roles*（8 个接口）
│   └── admin-permission.controller.ts    # /admin/permissions*（5 个接口）
├── services/
│   ├── role.service.ts                   # 角色 CRUD、OR 权限校验、角色授权编排、默认角色与防自锁业务规则
│   ├── role.service.spec.ts
│   ├── permission.service.ts             # 权限树与 CRUD 编排、OR 权限校验、parent_id 归一化
│   └── permission.service.spec.ts
├── repositories/
│   ├── role.repository.ts                # role_info / role_permission_info / user_role_info 事务、行锁与差量更新
│   ├── role.repository.spec.ts
│   ├── permission.repository.ts          # permission_info 树查询、父级锁与防环、已绑定改名鉴权、自锁校验、级联软删
│   └── permission.repository.spec.ts
├── dto/
│   ├── query-admin-role.dto.ts
│   ├── create-role.dto.ts
│   ├── update-role.dto.ts
│   ├── assign-role-permissions.dto.ts
│   ├── role-response.dto.ts
│   ├── create-permission.dto.ts
│   ├── update-permission.dto.ts
│   └── permission-response.dto.ts
└── utils/
    ├── build-admin-permission-tree.ts    # 扩展管理端权限树构建（复用/对齐 auth 的排序与防环规则，附带 marks/时间字段）
    └── build-admin-permission-tree.spec.ts
```

### 模块边界与依赖
- `RbacModule` 导入 `AuthModule`（注入 `AuthService` 进行跨弹窗 OR 权限校验），不形成循环依赖（`AuthModule` 不依赖 `RbacModule`）。
- `AppModule` 导入 `RbacModule`；`app-setup.ts` 新增 Swagger 标签：
  - `admin-roles`：管理端角色 CRUD 与角色权限分配
  - `admin-permissions`：管理端权限树与权限点 CRUD

---

## 4. 公共 API 契约与权限矩阵

> 全部 13 个接口均受全局 `JwtAuthGuard` 保护（需 `Authorization: Bearer <token>`，未登录/失效返回 `401`），且受 RBAC 权限保护（缺权限返回 `403`）。

### 4.1 角色管理与授权（`/admin/roles`）

| 方法与路径 | 所需权限 | 请求参数 / Body | 成功响应（`data`） | 核心错误码 |
|---|---|---|---|---|
| `GET /admin/roles` | `roleInfo:getListByPage` | Query: `page?` (`1..100000`, 默认 `1`), `pageSize?` (`1..100`, 默认 `10`), `role_name?` (trim, ≤255) | `200` `AdminRolePageResponseDto`: `{ items: RoleItemDto[], total, page, pageSize, totalPages }`（按 `id ASC`） | `400`, `401`, `403` |
| `GET /admin/roles/all` | `roleInfo:getListByPage` **或** `userRoleInfo:saveRoleData` | 无 | `200` `RoleSummaryDto[]`: `[{ id, role_name }]`（全部有效角色，按 `id ASC`，供角色管理与用户分配角色弹窗复用） | `401`, `403` |
| `GET /admin/roles/:id` | `roleInfo:getListByPage` | Param: `id`（正整数） | `200` `RoleItemDto`: `{ id, role_name, create_at, update_at }` | `400`, `401`, `403`, `404` |
| `POST /admin/roles` | `roleInfo:add` | Body `CreateRoleDto`: `{ role_name }`（trim 后 1–255 字符） | `201` `RoleItemDto` | `400`, `401`, `403`, `409`（重名） |
| `PATCH /admin/roles/:id` | `roleInfo:update` | Param `id`; Body `UpdateRoleDto`: `{ role_name? }`（空对象报 `400`） | `200` `RoleItemDto` | `400`, `401`, `403`, `404`, `409`（重名） |
| `DELETE /admin/roles/:id` | `roleInfo:deleteById` | Param `id` | `200` `{ id, deleted: true }`（级联软删 `user_role_info` 与 `role_permission_info`） | `400`, `401`, `403`, `404`, `409`（默认买家角色 `id=2` 或导致操作者自锁） |
| `GET /admin/roles/:id/permissions` | `rolePermissionInfo:savePermission` | Param `id` | `200` `RolePermissionsResponseDto`: `{ role_id, permission_ids: number[], permissions: RolePermissionSummaryDto[] }`（按 `permission_id ASC` 去重） | `400`, `401`, `403`, `404` |
| `PUT /admin/roles/:id/permissions` | `rolePermissionInfo:savePermission` | Param `id`; Body `AssignRolePermissionsDto`: `{ permission_ids: number[] }`（去重，每项 `1..2147483647`，最多 500 项，允许 `[]`） | `200` `RolePermissionsResponseDto`（替换后最新绑定） | `400`（含无效/已删权限 ID）, `401`, `403`, `404`, `409`（导致操作者失去 `rolePermissionInfo:savePermission`） |

### 4.2 权限树与权限管理（`/admin/permissions`）

| 方法与路径 | 所需权限 | 请求参数 / Body | 成功响应（`data`） | 核心错误码 |
|---|---|---|---|---|
| `GET /admin/permissions/tree` | `permissionInfo:getPermissionTreeData` **或** `rolePermissionInfo:savePermission` | 无 | `200` `AdminPermissionTreeNodeDto[]`（按 `sort ASC, id ASC` 排序，含 `children`、防环） | `401`, `403` |
| `GET /admin/permissions/:id` | `permissionInfo:getPermissionTreeData` | Param `id`（正整数） | `200` `AdminPermissionItemDto` | `400`, `401`, `403`, `404` |
| `POST /admin/permissions` | `permissionInfo:add` | Body `CreatePermissionDto`（见下） | `201` `AdminPermissionItemDto` | `400`（校验失败或父权限不存在）, `401`, `403`, `409`（`permission_key` 重复） |
| `PATCH /admin/permissions/:id` | `permissionInfo:update` | Param `id`; Body `UpdatePermissionDto`（至少提供 1 个字段，否则 `400`） | `200` `AdminPermissionItemDto` | `400`（父权限不存在或构成环）, `401`, `403`（缺 `permissionInfo:update`，或修改已绑定角色权限的 `permission_key` 但缺 `rolePermissionInfo:savePermission`）, `404`, `409`（`permission_key` 冲突或导致操作者自锁） |
| `DELETE /admin/permissions/:id` | `permissionInfo:deleteById` | Param `id` | `200` `{ id, deleted: true }`（级联软删关联 `role_permission_info`） | `400`, `401`, `403`, `404`, `409`（存在未删除子权限或导致操作者自锁） |

### 4.3 DTO 字段与校验规则

- **`CreatePermissionDto`**：
  - `permission_name`：`string`（必填，trim，1–255 字符）
  - `permission_type`：`0 | 1 | 2`（必填，`@IsIn([0, 1, 2])`，`0` 目录 / `1` 页面 / `2` 按钮）
  - `permission_key`：`string`（必填，trim，1–255 字符）
  - `parent_id?`：`number | null`（可选，默认 `0`；传入 `null` 或 `0` 均归一化为 `0` 表示根节点；非零时须为 `1..MAX_MYSQL_INT` 整数）
  - `sort?`：`number`（可选，默认 `0`，整数 `0..MAX_MYSQL_INT`）
  - `icon?`、`route_path?`、`component_path?`、`marks?`：`string | null`（可选，string 时 trim 且 ≤ 255 字符；兼容前端传 `""` 或 `null` 以及 `02-seed.sql` 页面无 `component_path` 的场景）
- **`UpdatePermissionDto`**：上述字段全部可选；若所有字段均为 `undefined`，Service 返回 `400 BadRequestException('请至少提供一个待更新字段')`。
- **`AdminPermissionItemDto`**：
  `{ id, permission_name, permission_type, permission_key, icon, route_path, component_path, parent_id, sort, marks, create_at, update_at }`；`AdminPermissionTreeNodeDto` 在此基础上扩展 `children: AdminPermissionTreeNodeDto[]`。
- **`RolePermissionSummaryDto`**：
  `{ id, permission_name, permission_key, permission_type }`。
- **路由顺序**：静态子路径 `GET /admin/roles/all` 必须声明在 `GET /admin/roles/:id` 之前，`GET /admin/permissions/tree` 必须声明在 `GET /admin/permissions/:id` 之前，避免路由参数抢占。

---

## 5. 关键业务规则、并发安全与防自锁设计

### 5.1 OR 权限校验（跨弹窗最小权限原则）
- `GET /admin/roles/all`：Service 调用 `authService.getUserRolesAndPermissionKeys(operatorId)`，放行持有 `roleInfo:getListByPage` 或 `userRoleInfo:saveRoleData` 其一的操作者，否则抛 `403 ForbiddenException('无访问权限')`。
- `GET /admin/permissions/tree`：同上，放行持有 `permissionInfo:getPermissionTreeData` 或 `rolePermissionInfo:savePermission` 其一的操作者，否则抛 `403`。
- 其余接口直接使用 `@Permissions(...)` 声明，由全局 `PermissionsGuard` 拦截。

### 5.2 并发唯一性保护（单会话事务内 InnoDB 锚点行锁，零 DDL）
因 `role_info.role_name`、`permission_info.permission_key` 与 `user_info.account` 暂未建 DB 唯一索引，且双连接命名锁在锁连接意外断开时无法阻断业务连接继续提交，统一通过 [transaction-lock.util.ts](../src/prisma/transaction-lock.util.ts) 将唯一性互斥锁与判重/写入绑定在**同一 InnoDB 数据库事务与同一连接会话**内：
- **单会话原子性（断连必回滚，零锁泄漏）**：`RoleRepository.createRole/updateRole`、`PermissionRepository.createPermission`、`AuthService.register` 与 `UserRepository.createByAdmin/updateByAdmin`（改账号）在单一 `ReadCommitted` 事务（`maxWait: 2s / timeout: 8s`，严格小于主连接池 `socketTimeout: 10s`）内先执行 `SELECT id FROM <table> ORDER BY id ASC LIMIT 1 FOR UPDATE`（不按 `is_del` 过滤，因三张表仅做软删且主键自增，`MIN(id)` 锚点行恒存在且 O(1) 主键定位）后再判重写入；`PermissionRepository.updatePermission`（改 `permission_key`）则先锁 `user_info(operatorId) FOR UPDATE` 再按 `id ASC FOR UPDATE` 锁定 `permission_info` 全表（含最小 `id` 锚点行）。连接断开即由 MySQL 自动回滚事务并释放行锁，物理上杜绝失锁提交与会话锁泄漏；
- **空表回退与异常映射**：若极端空表（0 行）场景锚点查询返回空，自动回退 `RepeatableRead` 间隙锁并最多重试 3 次 `P2034`/`1213` 死锁；统一捕获 Prisma `P2002` 映射为重复 `409`，并将 InnoDB `1205`/`1213`、Prisma `P2034`/`P2028` 以及等待锁期间的驱动 socket/连接超时统一映射为 `409 Conflict(busyMessage)`；
- **主连接池有界超时**：业务主连接池（`@prisma/adapter-mariadb`）配置 `connectTimeout: 2s / acquireTimeout: 5s / socketTimeout: 10s / minimumIdle: 0 / idleTimeout: 5s`（`idleTimeout < socketTimeout` 避免空闲连接误触），确保挂起的 SQL、`COMMIT` 或 `ROLLBACK` 必在有界时间内由底层 TCP 熔断终止；
- **历史重复 `permission_key` 兼容**：`PATCH /admin/permissions/:id` 仅当未传入 `permission_key` 或传入值与当前值完全一致（`===`）时跳过判重，避免历史库残留重复（如 id=41 与 id=45 均为 `firstPage:getListByPage`）阻断编辑其他字段；一旦 `permission_key` 发生变化（含组合变音符差异），一律交给 MySQL 自身排序规则执行 `id != targetId` 判重，冲突返回 `409`；
- **已绑定权限改名越权防护**：`PATCH /admin/permissions/:id` 实质修改 `permission_key` 时，在持有 `user_info(operatorId) FOR UPDATE` 与 `permission_info FOR UPDATE`（互斥于并发角色授权 `FOR SHARE`）期间，检查目标权限是否被任意未软删角色有效绑定；若已绑定，则同事务校验操作者必须同时持有 `rolePermissionInfo:savePermission`，否则返回 `403 Forbidden`。
- **角色权限查询一致性快照**：`GET /admin/roles/:id/permissions` 在单个 `RepeatableRead` 只读事务内读取角色存在性与绑定权限，杜绝并发删角色期间返回 `200 + []`。

### 5.3 事务行锁顺序与并发互斥
所有多表事务统一采用 `ReadCommitted` 隔离级别，行锁顺序严格遵循：**`user_info(operatorId)`（仅防自锁写事务） → `role_info`（`id ASC`） → `permission_info`（`id ASC`） → 关联表**。该锁序与 `UserRepository` 的 `user_info → role_info(FOR SHARE, id ASC) → user_role_info` 完全同向，既消除 AB-BA 死锁，又彻底防止单管理员与双管理员并发写偏斜：
1. **`PUT /admin/roles/:id/permissions`**：
   - `FOR UPDATE` 锁定 `user_info(operatorId)`（已删 `401`）；若操作者持有目标角色，按 `id ASC` 一次性 `FOR UPDATE` 锁定操作者持有的全部有效角色（防止双管理员同时清空各自共享的角色 A/B 导致双方失权），否则锁定目标 `role_info(id)`（不存在 `404`）；
   - 若 `uniquePermissionIds.length > 0`，按 `id ASC` 执行 `SELECT ... FROM permission_info WHERE id IN (...) AND is_del = 0 ORDER BY id ASC FOR SHARE`，与并发 `DELETE /admin/permissions/:id` 互斥；匹配数不足抛 `400`；
   - 锁后重读最新绑定与权限执行防自锁校验；
   - 差量更新 `role_permission_info`（保留目标集首条有效行，软删移出项及历史重复有效行并写 `deleted_by = operatorId`，批量插入新增项并写 `created_by = operatorId`）。
2. **`DELETE /admin/roles/:id`**：
   - 前置校验 `id === DEFAULT_BUYER_ROLE_ID`（`2`）直接抛 `409 Conflict('默认买家角色不可删除')`；
   - 事务内 `FOR UPDATE` 锁定 `user_info(operatorId)`（已删 `401`），若操作者持有目标角色则按 `id ASC` 一次性 `FOR UPDATE` 锁定其全部有效角色（防止双管理员同时删共享角色 A/B），否则锁定目标 `role_info(id)`（不存在 `404`）；
   - 锁后重读最新权限执行防自锁校验；
   - 软删 `role_info(id)`，并级联软删该角色关联的 `user_role_info` 与 `role_permission_info`（均写 `is_del = true, deleted_by = operatorId`）。
3. **`POST /admin/permissions`**：
   - 事务内（`withAnchorRowLockedTransaction`，`ReadCommitted`，`maxWait: 2s / timeout: 8s`）先执行 `SELECT id FROM permission_info ORDER BY id ASC LIMIT 1 FOR UPDATE` 锁定锚点行，与并发权限创建/改名互斥；
   - 若 `parent_id > 0`，`SELECT id FROM permission_info WHERE id = ? AND is_del = 0 FOR SHARE` 校验父权限存在（与并发删父权限互斥，不存在抛 `400`）；判重 `permission_key`（存在抛 `409`）；插入并写 `created_by = operatorId`。
4. **`PATCH /admin/permissions/:id`**：
   - 事务内：
     - 若传入了 `permission_key`，先 `FOR UPDATE` 锁定 `user_info(operatorId)`（已删 `401`）；
     - 若传入非零 `parent_id` 或传入了 `permission_key`：按 `id ASC` `FOR UPDATE` 锁定全部 `permission_info` 行（含软删行与最小 id 锚点行，与并发创建锚点锁及 `PUT /admin/roles/:id/permissions` 的 `FOR SHARE` 互斥）；先检查目标 `id` 存在（否则 `404`）；传入非零 `parent_id` 时校验 `parent_id !== id`、父节点存在、且从 `parent_id` 向上追溯祖先链不经过 `id`（防环，违例抛 `400`）；
     - 否则（未传非零 `parent_id` 且未传 `permission_key`），仅 `FOR UPDATE` 锁定目标行（不存在 `404`）；
     - 若 `permission_key` 与当前值字节不等：先执行已绑定权限改名授权校验（目标权限存在任意未软删角色有效绑定时，操作者须同时持有 `rolePermissionInfo:savePermission`，否则 `403`）；判重 `id != targetId AND is_del = 0`（冲突 `409`）；若原值属防自锁保护 key，执行防自锁校验（`409`）；
     - 更新并写 `updated_by = operatorId`。
5. **`DELETE /admin/permissions/:id`**：
   - 事务内依次 `FOR UPDATE` 锁定 `user_info(operatorId)`（已删 `401`），再按 `id ASC` `FOR UPDATE` 锁定目标行及全部受保护权限行（不存在 `404`）；
   - 校验子权限：`count({ where: { parent_id: id, is_del: false, id: { not: id } } })`（显式排除 `id === parent_id`，兼容历史自引用脏数据如 id=41 可被正常删除清理）；若 `> 0` 抛 `409 Conflict('该权限下存在未删除的子权限，无法删除')`；
   - 执行防自锁校验；
   - 软删 `permission_info(id)` 并级联软删关联 `role_permission_info`（均写 `is_del = true, deleted_by = operatorId`）。

### 5.4 管理员防自锁规则（精确边界）
所有防自锁校验均在目标写事务内基于最新数据计算，防止误操作把自己锁死在 RBAC 管理门外：
1. **删除角色（`DELETE /admin/roles/:id`）**：
   - 仅当当前操作者 `operatorId` 有效绑定了目标 `roleId` 时触发；
   - 检查操作者**删除前**持有的核心自保权限集合 `beforeProtected = currentKeys ∩ { 'roleInfo:deleteById', 'rolePermissionInfo:savePermission' }`；
   - 计算排除 `roleId` 后操作者剩余有效角色提供的权限并集 `afterKeys`；若 `beforeProtected` 中存在任意 key 不在 `afterKeys` 中，抛 `409 Conflict('不能删除会导致当前登录账号失去管理权限的角色')`。
2. **角色授权替换（`PUT /admin/roles/:id/permissions`）**：
   - 仅当 `operatorId` 有效绑定了目标 `roleId` 时触发；
   - 计算将 `roleId` 权限替换为 `uniquePermissionIds` 后，操作者全部有效角色的权限并集是否仍包含 `rolePermissionInfo:savePermission`；若不包含，抛 `409 Conflict('不能移除当前登录账号依赖的权限分配权限')`。
3. **删除权限（`DELETE /admin/permissions/:id`）**：
   - 仅当目标权限的 `permission_key` 属于 `{ 'permissionInfo:deleteById', 'rolePermissionInfo:savePermission' }` 且操作者删除前拥有该 key 时触发；
   - 计算排除该权限行（`permission_info.id != targetId`）后操作者是否仍通过其他有效权限行持有该 key；若不再持有，抛 `409 Conflict('不能删除当前登录账号依赖的管理权限')`。
4. **修改权限标识（`PATCH /admin/permissions/:id`）**：
   - 仅当目标权限原 `permission_key` 属于 `{ 'permissionInfo:update', 'rolePermissionInfo:savePermission' }`、且新 `permission_key` 与原值不同（精确区分大小写校验是否仍匹配保护 key）时触发；
   - 计算改名后操作者是否仍持有原保护 key；若不再持有，抛 `409 Conflict('不能修改当前登录账号依赖的管理权限标识')`。
5. **已绑定权限改名授权（`PATCH /admin/permissions/:id`）**：
   - 仅当 `permission_key` 字节发生变化、且目标权限被任意未软删角色有效绑定时触发；
   - 同事务校验操作者是否持有 `rolePermissionInfo:savePermission`；若未持有，抛 `403 ForbiddenException`，防止仅持有 `permissionInfo:update` 的账号通过改 key 变相获得角色授权能力。

---

## 6. 配套更新（种子、文档与 Swagger 守卫）

1. **`docker/mysql/init/02-seed.sql`**：
   - 在 `permission_info` 补齐 RBAC 管理权限树（在现有 `id=1..17` 后追加 `id=18..28`：角色管理与权限管理菜单及 9 个操作权限点 `roleInfo:getListByPage|add|update|deleteById`、`rolePermissionInfo:savePermission`、`permissionInfo:getPermissionTreeData|add|update|deleteById`），并在 `role_permission_info` 授予演示管理员角色 `id = 1`。
2. **`docs/db-design/2026-12-10-frontend-integration.md`**：
   - 状态总览与第 2.9 节追加「RBAC 角色与权限管理模块」联调差异（新 REST 路径、分页结构、`GET /admin/roles/all` 路径、角色授权负载由旧拼写 `permisssionIdList` 修正为 `permission_ids` 及返回结构变更、权限管理新增/编辑与树结构消费说明）。
3. **`README.md`**：
   - 补充 `/admin/roles*`、`/admin/permissions*` 开放接口清单；迁移范围表 `rbac` 更新为已完成；目录树补充 `src/rbac/` 与 `docs/2026-12-29-rbac-design.md`。
4. **`test/swagger.e2e-spec.ts`**：
   - `EXPECTED_OPERATIONS` 新增全部 13 个路由（均 `requiresPermission: true`），确保 Swagger 标签、Bearer 鉴权、401/403 响应及 `ApiErrorResponseDto` 100% 受自动守卫保护。

---

## 7. 测试策略与可重复验收标准

### 测试分层
1. **单元测试（`pnpm test`）**：
   - `transaction-lock.util.spec.ts`、`prisma.service.spec.ts`、`build-admin-permission-tree.spec.ts`、`role.repository.spec.ts`、`permission.repository.spec.ts`、`role.service.spec.ts`、`permission.service.spec.ts`。
2. **离线 E2E 测试（`pnpm test:e2e`）**：
   - 新增 `test/rbac.e2e-spec.ts`；更新 `test/swagger.e2e-spec.ts`。
3. **真实 MySQL InnoDB 并发集成测试（`pnpm test:concurrency`）**：
   - 新增 `test/rbac-concurrency.integration-spec.ts`。

### 验收标准
- `pnpm lint`、`pnpm build`、`pnpm test`、`pnpm test:e2e`、`pnpm test:concurrency` 通过；
- 未改动 `shoppingstore-pc` / `shoppingstore-app` 代码，未执行任何表结构 DDL 变更。

---

## 8. 风险、取舍与回滚

- **跨模块角色删除与用户绑定的并发互斥**：`UserRepository.createByAdmin` 与 `UserRepository.replaceUserRoles` 均已升级为 `SELECT ... FROM role_info WHERE id IN (...) AND is_del = 0 ORDER BY id ASC FOR SHARE`，与 `DELETE /admin/roles/:id` 的 `FOR UPDATE` 同向锁序互斥，杜绝写入指向已软删角色的残留绑定行。
- **单会话事务内行锁（替代独立命名锁池）**：所有唯一性写操作均在单一 InnoDB 事务内通过主键最小锚点行 `FOR UPDATE` 互斥（空表自动回退 `RepeatableRead` + 死锁重试），锁与事务同生共死，彻底消除双连接断连提交重复数据与会话锁泄漏；单机多实例均生效。
- **锚点行串行化取舍**：不同账号的注册/改账号、不同角色的创建/改名均竞争同一张表的最小 id 锚点行，高并发写入时会串行等待；等待超过事务 `maxWait: 2s / timeout: 8s` 或锁超时统一返回 `409 Conflict(busyMessage)`。当前 RBAC 管理与注册写入频率低，可接受该吞吐取舍；若后续成为热点，可改为按业务键哈希槽位行加锁或补充 DB 唯一索引。
- **空表回退覆盖缺口**：`user_info`/`role_info`/`permission_info` 为空表时的 `RepeatableRead` 间隙锁与 `P2034`/`1213` 重试目前仅由离线单测覆盖，真实 MySQL 并发集成套件基于非空种子表；全新空库首次并发写入场景待后续补充真实库用例。
- **无缓存实时查库**：权限变更与角色删除立即在下次请求生效，无需缓存失效机制；当前 RBAC 表仅几十行，实测延迟可忽略。
- **回滚方案**：本模块完全零 DDL，且与现有路由零冲突；回滚只需撤销对应提交，数据库无任何不可逆状态变更。
