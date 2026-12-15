# 第 3 周：商品模块与统一响应底座设计

- **日期**：2026-12-14
- **适用项目**：`shoppingstore-api-nest`
- **风险等级**：高风险（全局公共 API 响应契约变更、数据库 Phase 4 表结构迁移、RBAC 权限校验、文件上传边界）
- **状态**：已实施（本机 Phase 4 SQL 迁移与 `prisma db pull` 校验已通过）

---

## 1. 背景、目标与非目标

### 背景
`shoppingstore-api-nest` 已完成第 1–2 周里程碑（数据库 Phase 1–3、Prisma 7 接入、认证与 RBAC 鉴权底座、全局 `ValidationPipe`、Swagger `/docs`），进入 [roadmap.md](roadmap.md) 第 3 周里程碑——商品模块迁移（对应旧 Express 的 `productInfoRouter` / `productClassficationRouter` / `photoInfoRouter`）。

### 目标
1. **全局统一响应拦截器**：新增 `TransformResponseInterceptor`（`APP_INTERCEPTOR`），将所有标准 JSON 成功响应统一包裹为 `{ code: 0, data, message: 'ok' }`，并提供 `@SkipTransform()` 逃生舱；同步更新已有 `app.e2e-spec.ts`、`auth.e2e-spec.ts` 与 Swagger 响应契约说明。
2. **数据库 Phase 4 迁移（商品分类树）**：为 `product_classfication` 新增可空 `parent_id`（自引用外键 + 索引）与 `sort` 字段，兼容现有 7 条有效扁平分类（默认根节点），同步 `prisma/schema.prisma` 与 [database-recovery.md](database-recovery.md)。
3. **商品分类与分类树模块**：实现 `ClassificationController` / `ClassificationService` / `ClassificationRepository` 与纯函数 `buildClassificationTree`，支持分类树、分页模糊检索、CRUD、父节点合法性与防环校验、删除前子分类与关联商品保护。
4. **商品 CRUD + 分页与模糊搜索**：实现 `ProductController` / `ProductService` / `ProductRepository` 与通用查询归一化工具 `normalizeQuery`（替代原 `paramsInit`），支持关键词多字段搜索、商品名模糊、分类/子分类树筛选、价格区间与排序、软删级联清理商品图片。
5. **商品图片上传与存储抽象**：新增 `StorageModule`（抽象 `StorageService` 接口 + 本地磁盘实现 `LocalStorageService`，预留后续无痛切换 MinIO/S3 的扩展点与迁移备注），支持 `multipart/form-data` 多图上传、文件头魔数/MIME/大小校验、DB 失败回滚清理文件与静态资源访问。
6. **测试与文档同步**：补齐单元测试（拦截器、查询归一化、分类树、图片魔数校验、本地存储、ClassificationService、ProductService）与离线 E2E 测试（mock Prisma + 临时上传目录，无需 MySQL 与 `.env`）；同步更新 [2026-12-10-frontend-integration.md](db-design/2026-12-10-frontend-integration.md)、[roadmap.md](roadmap.md) 与 [README.md](../README.md)。

### 非目标
- **不新增商品库存字段 `stock`**（规划在第 4 周订单模块一并实施，见 `roadmap.md` 与 [2026-12-10-structure-fixes.md](db-design/2026-12-10-structure-fixes.md)）。
- **不引入全局异常过滤器 `GlobalExceptionFilter` 与 `pino` 结构化日志**（规划在第 5 周；本轮错误响应继续沿用 NestJS 标准 HTTP 异常状态码与 JSON 结构）。
- **不迁移商品评价 `product_comment`**（与订单强关联，留待第 4 周订单完成后处理）。
- **不修改 `shoppingstore-pc` 与 `shoppingstore-app` 前端代码**（遵循既有联调策略，接口差异登记到 [2026-12-10-frontend-integration.md](db-design/2026-12-10-frontend-integration.md)）。
- **不直接部署 MinIO 容器或接入云对象存储**（本轮通过 `StorageService` 抽象落盘本地，后续在第 6 周引入 Docker Compose 时切换为 MinIO S3 实现，并在代码与 `roadmap.md` 中显式标注切换计划）。

---

## 2. 已确认设计决策与约束

| 决策项 | 已确认方案 | 反转条件（触发重开） |
|---|---|---|
| 商品分类树 vs 扁平表 | **Phase 4 扩表加 `parent_id`（可空，默认 `NULL`，自引用外键与索引）与 `sort`（默认 `0`），实现多级分类树接口** | 希望商品分类保持一级扁平、不新增任何数据库 DDL |
| 图片上传存储方案 | **抽象 `StorageService` 接口 + 本地磁盘存储 `LocalStorageService`（暴露静态路由 `/uploads/...`），并在代码与 roadmap 备注后续切换 MinIO 对象存储** | 需在第 3 周内直接对接真实 MinIO 或云对象存储（OSS/S3） |

### 仓库既有事实与约束
- **ESM + NodeNext**：`shoppingstore-api-nest/package.json` 为 `"type": "module"`，严格 TypeScript（`strict: true`），所有源码相对导入必须使用 `.js` 后缀。
- **表结构现状**（来自 `prisma/schema.prisma`）：
  - `product_classfication`（表名保留历史拼写）：当前 15 行（7 行有效、8 行软删），字段 `id`、`product_type`、`create_at`、`update_at`、`is_del`、`deleted_at`、`created_by`、`updated_by`、`deleted_by`。
  - `product_info`：44 行，外键列名为 `classfication_id`（指向 `product_classfication.id`，`ON UPDATE RESTRICT`），价格列为 `product_price Decimal(10, 2)`，`create_at` 为 `NOT NULL` 无默认值。
  - `photo_info`：79 行，外键 `product_id` → `product_info.id`，`img_url VARCHAR(255)`，历史数据为相对路径（如 `/upload/product_img/...`）。
  - 三张表均带 Phase 2 软删除触发器（更新 `is_del` 自动维护 `deleted_at`）及 `ON UPDATE CURRENT_TIMESTAMP` 的 `update_at`。所有业务查询必须显式过滤 `is_del: false`。
- **数据库已有权限键**（来自 `permission_info`）：
  - 商品分类：`productClassfication:add`、`productClassfication:update`、`productClassfication:deleteById`
  - 商品管理：`productInfo:add`、`productInfo:update`、`productInfo:deleteById`
  - 直接复用上述权限键，现有超级管理员/运营角色无需额外变更权限种子数据即可鉴权。
- **离线测试约束**：`pnpm test` 与 `pnpm test:e2e` 必须在无 MySQL、无真实 `.env` 环境下独立通过。

---

## 3. 数据库 Phase 4 变更与迁移

### 新增脚本
- 迁移脚本：[phase4-product-classification-tree.sql](../prisma/sql/phase4-product-classification-tree.sql)
- 只读校验脚本：[phase4-product-classification-tree-verify.sql](../prisma/sql/phase4-product-classification-tree-verify.sql)

### DDL 变更内容
1. 预检查（fail-fast）：确认 `product_classfication` 存在，且 `parent_id`、`sort` 均尚未存在，避免重复执行报错或静默跳过。
2. 执行单条 `ALTER TABLE`（不修改现有行数据，避免误刷新 `update_at`）：

```sql
ALTER TABLE product_classfication
  ADD COLUMN parent_id INT NULL DEFAULT NULL COMMENT '父分类 id，NULL 表示顶级分类' AFTER product_type,
  ADD COLUMN sort INT NOT NULL DEFAULT 0 COMMENT '同级排序（升序）' AFTER parent_id,
  ADD KEY idx_product_classfication_parent (parent_id),
  ADD CONSTRAINT fk_product_classfication_parent
    FOREIGN KEY (parent_id) REFERENCES product_classfication (id)
    ON DELETE RESTRICT ON UPDATE RESTRICT;
```

### 执行顺序与安全控制
1. 执行前备份本地 `shopping_store` 到 `shoppingstore-api-nest/backups/`（已被 `.gitignore` 忽略，禁止提交）。
2. 执行 `phase4-product-classification-tree.sql`。
3. 执行 `phase4-product-classification-tree-verify.sql`，核对：
   - `parent_id` 为 `int`、`IS_NULLABLE = 'YES'`、`COLUMN_DEFAULT IS NULL`；
   - `sort` 为 `int`、`IS_NULLABLE = 'NO'`、`COLUMN_DEFAULT = '0'`；
   - 索引 `idx_product_classfication_parent` 与自引用外键 `fk_product_classfication_parent` 存在；
   - `product_classfication` 非空（`total_rows > 0`），并在 `SELECT` 摘要中输出总行数、有效行数与非空 `parent_id` 行数供人工核对（不把历史行数 `15`/`7` 或 `non_null_parent = 0` 硬编码为失败断言，确保后续恢复含子分类的备份时校验脚本仍可复用）。
4. 运行 `pnpm prisma:pull` 与 `pnpm prisma:generate` 更新 `prisma/schema.prisma`。
5. 同步在 [database-recovery.md](database-recovery.md) 追加 Phase 4 恢复步骤。

### 部分失败与回滚边界
- **DDL 失败**：MySQL 8 对 `ALTER TABLE` 具备原子 DDL 能力，单条语句失败不会留下半截列或悬空约束。
- **无子分类数据时回滚**：执行单条反向 DDL 删除外键、索引、`sort` 与 `parent_id` 列即可无损回退。
- **已写入多级子分类后回滚**：若直接删列会丢失层级关系，需先备份再决定清空层级或从迁移前备份恢复 `product_classfication`。

---

## 4. 架构设计、目录结构与分层职责

### 新增依赖
- 运行时：`multer`（显式声明，满足 pnpm 严格依赖隔离；`@nestjs/platform-express` 内置 Multer 集成与 `Express` 静态文件能力，无需引入 `@nestjs/serve-static`）。
- 开发时：`@types/multer`。

### 环境变量（追加到 `.env.example`）
```dotenv
# 本地图片上传目录（默认 ./uploads，相对项目根目录；后续切换 MinIO 后改为对象存储配置）
UPLOAD_DIR="./uploads"
# 本地上传文件对外静态访问前缀（必须以 / 开头）
UPLOAD_PUBLIC_PREFIX="/uploads"
# 单张图片最大字节数（默认 5242880 = 5MB）
UPLOAD_MAX_FILE_SIZE_BYTES=5242880
```
- `shoppingstore-api-nest/.gitignore` 追加 `/uploads/`，防止本地测试上传文件被提交。
- `storage-config.ts` 对配置做合法性校验：`UPLOAD_PUBLIC_PREFIX` 必须以 `/` 开头且不含 `..`，`UPLOAD_MAX_FILE_SIZE_BYTES` 为正整数且上限 ≤ 20MB，非法配置启动时 fail-fast。

### 目录与模块划分
```text
shoppingstore-api-nest/src/
├── main.ts                                     # 使用 NestExpressApplication；调用 configureApp
├── app-setup.ts                                # 接收 NestExpressApplication：ValidationPipe、Swagger、通过 ConfigService 读取 storage-config 挂载静态目录（dotfiles: 'deny', index: false）
├── app.module.ts                               # 注册 APP_INTERCEPTOR(TransformResponseInterceptor)、StorageModule、ProductModule
├── common/
│   ├── decorators/
│   │   └── skip-transform.decorator.ts         # @SkipTransform()
│   ├── pipes/
│   │   └── parse-positive-int.pipe.ts          # 正整数路由参数校验管道（拒绝 <= 0 / 非整数，返回 400）
│   ├── dto/
│   │   ├── pagination-query.dto.ts             # page(默认1), pageSize(默认10, 最大100)
│   │   └── paginated-response.dto.ts           # { items, total, page, pageSize, totalPages }
│   ├── interceptors/
│   │   ├── transform-response.interceptor.ts   # 统一包装 { code: 0, data, message: 'ok' }
│   │   └── transform-response.interceptor.spec.ts
│   └── utils/
│       ├── normalize-query.ts                  # 查询参数归一化（trim、空串转 undefined、数值/布尔解析）
│       └── normalize-query.spec.ts
├── storage/
│   ├── storage.interface.ts                    # STORAGE_SERVICE 注入令牌、StorageService 接口（save / delete）
│   ├── storage-config.ts                       # 读取与校验上传目录、前缀、大小限制
│   ├── storage-config.spec.ts
│   ├── local-storage.service.ts                # 本地磁盘存储实现（含后续切换 MinIO 的明确迁移注释）
│   ├── local-storage.service.spec.ts
│   └── storage.module.ts                       # 绑定 STORAGE_SERVICE -> LocalStorageService
└── product/
    ├── product.module.ts                       # 注册 MulterModule.registerAsync（注入 ConfigService 读取 UPLOAD_MAX_FILE_SIZE_BYTES + memoryStorage）与控制器/服务/仓储
    ├── controllers/
    │   ├── classification.controller.ts        # /classifications
    │   └── product.controller.ts               # /products
    ├── services/
    │   ├── classification.service.ts           # 分类树、父节点与防环校验、删除保护
    │   ├── classification.service.spec.ts
    │   ├── product.service.ts                  # 商品业务编排、分类子树过滤、多图上传与失败补偿清理
    │   └── product.service.spec.ts
    ├── repositories/
    │   ├── classification.repository.ts        # product_classfication 的 Prisma 持久化封装
    │   └── product.repository.ts               # product_info / photo_info 的 Prisma 事务与分页查询封装
    ├── dto/
    │   ├── create-classification.dto.ts
    │   ├── update-classification.dto.ts
    │   ├── query-classification.dto.ts
    │   ├── classification-response.dto.ts
    │   ├── create-product.dto.ts
    │   ├── update-product.dto.ts
    │   ├── query-product.dto.ts
    │   └── product-response.dto.ts
    └── utils/
        ├── build-classification-tree.ts        # 纯函数：分类建树（按 sort ASC, id ASC 排序 + 防环）
        ├── build-classification-tree.spec.ts
        ├── image-file.validator.ts             # 文件头魔数（JPEG/PNG/WebP/GIF）+ MIME + 大小校验
        └── image-file.validator.spec.ts
```

### 分层约束
- **Controller**：仅负责路由声明、权限注解、参数解析（DTO / `ParsePositiveIntPipe` / `FilesInterceptor`）、Swagger 注解，不直接调用 `PrismaService`。
- **Service**：负责业务规则（父分类存在性与防环、删除前依赖校验、图片魔数校验、上传写库失败后的存储补偿清理、DTO 映射），只依赖 Repository 与 `StorageService`；所有创建/更新/软删写操作统一传入当前用户 ID，填充审计列 `created_by` / `updated_by` / `deleted_by`。
- **Repository**：唯一接触 `PrismaService` 的数据访问层，封装所有 `is_del: false` 过滤、表列映射（对外 `classification_id` ↔ 数据库 `classfication_id`）、Prisma `Decimal` 转换及事务写入。
- **E2E 与应用初始化一致**：`configureApp(app: NestExpressApplication)` 从 `app.get(ConfigService)` 读取 `readStorageConfig` 并挂载静态目录，确保 `test/auth.e2e-spec.ts` 与 `test/product.e2e-spec.ts` 通过 `createNestApplication<NestExpressApplication>()` 和 `vi.stubEnv(...)` 与 `LocalStorageService` 共享同一运行时上传目录。

---

## 5. 公共 API 契约与兼容性

### 5.1 全局统一响应契约（`TransformResponseInterceptor`）
- **标准成功格式**：
  ```json
  {
    "code": 0,
    "data": {},
    "message": "ok"
  }
  ```
- 当控制器返回 `undefined` 时，`data` 归一化为 `null`。
- 标记 `@SkipTransform()` 的路由（或方法/控制器）原样透传响应，不包裹。
- **既有接口与消费方影响**：
  - `GET /`、`POST /auth/register`、`POST /auth/login`、`GET /auth/me` 均纳入统一包裹，返回 `{ code: 0, data: <原响应体>, message: 'ok' }`。
  - Swagger 文档路由（`/docs`、`/docs-json`）与静态资源路由（`/uploads/*`）走 Express 层，不受 Nest Interceptor 影响。
  - **错误响应**：沿用 NestJS 标准 HTTP 状态码（`400`/`401`/`403`/`404`/`409`/`413`/`500`）与异常 JSON 结构；前端联调待办文档中记录「成功判 `code === 0`，HTTP 非 2xx 走错误分支」，第 5 周加全局异常过滤器后再统一异常体格式。
  - **Swagger 契约说明**：在 `DocumentBuilder.setDescription(...)` 中明确说明全部标准成功响应均由全局拦截器包裹为 `{ code: 0, data, message: 'ok' }`，各接口 `@ApiOkResponse` / `@ApiCreatedResponse` 标注对应 `data` 负载 DTO。
  - 本轮同步更新 `test/app.e2e-spec.ts` 与 `test/auth.e2e-spec.ts` 断言以匹配新契约（`test/auth.e2e-spec.ts` 同步使用 `createNestApplication<NestExpressApplication>()`）。

### 5.2 商品分类接口（`/classifications`）

| 方法与路径 | 鉴权 / 权限 | 入参 | 成功响应（`data` 部分） |
|---|---|---|---|
| `GET /classifications/tree` | `@Public()` | 无 | `ClassificationTreeNodeDto[]`（按 `sort ASC, id ASC` 排序，含递归 `children`） |
| `GET /classifications` | `@Public()` | Query：`product_type?`（模糊）、`parent_id?`（精确，传 `0` 查顶级）、`root_only?`（布尔，查顶级）、`page?`（默认 1）、`pageSize?`（默认 10，最大 100）；默认按 `sort ASC, id ASC` 排序 | `PaginatedResponseDto<ClassificationItemDto>` |
| `GET /classifications/:id` | `@Public()` | Param：`id`（正整数，`ParsePositiveIntPipe`） | `ClassificationItemDto` |
| `POST /classifications` | `@Permissions('productClassfication:add')` | Body：`{ product_type: string(1..100), parent_id?: number \| null, sort?: number(0..999999) }` | HTTP `201`，新建的 `ClassificationItemDto` |
| `PATCH /classifications/:id` | `@Permissions('productClassfication:update')` | Body：`product_type?`、`parent_id?: number \| null`、`sort?`（必须至少提供 1 个字段，空 `{}` 返回 `400`） | HTTP `200`，更新后的 `ClassificationItemDto` |
| `DELETE /classifications/:id` | `@Permissions('productClassfication:deleteById')` | Param：`id`（正整数，`ParsePositiveIntPipe`） | HTTP `200`，`{ id, deleted: true }` |

**分类返回字段规范**（统一隐藏 `is_del`、`deleted_at`、`created_by`、`updated_by`、`deleted_by`）：
- `ClassificationItemDto`：`{ id: number, product_type: string, parent_id: number | null, sort: number, create_at: string, update_at: string | null }`
- `ClassificationTreeNodeDto`：继承 `ClassificationItemDto` 并追加 `children: ClassificationTreeNodeDto[]`

**关键业务规则**：
- `GET /classifications` 若同时传入 `root_only=true` 且 `parent_id > 0`（查询条件互斥），抛 `400 BadRequestException('root_only 与非零 parent_id 不能同时指定')`。
- `POST` / `PATCH` 提供非空 `parent_id` 时，必须存在且 `is_del = false`，否则抛 `400 BadRequestException('父分类不存在')`。
- `PATCH` 未提供任何待更新字段（所有字段均为 `undefined`）时抛 `400 BadRequestException('请至少提供一个待更新字段')`。
- `PATCH` 修改 `parent_id` 时：禁止 `parent_id === id`，且沿父链向上检查禁止指向自身任意后代节点（防环），违反抛 `400 BadRequestException('不能将分类设置为自身或子分类的下级')`。
- `DELETE` 为软删除（`is_del = true, deleted_by = user.userId`，触发器自动填 `deleted_at`）；若存在未软删子分类或关联未软删商品，抛 `409 ConflictException` 并明确提示原因。

### 5.3 商品与图片接口（`/products`）

| 方法与路径 | 鉴权 / 权限 | 入参 | 成功响应（`data` 部分） |
|---|---|---|---|
| `GET /products` | `@Public()` | Query：`keyword?`、`product_name?`、`product_type?`、`classification_id?`、`include_children?`（默认 `true`，仅在传 `classification_id` 时生效）、`min_price?`、`max_price?`、`sort_by?`（`id` \| `product_price` \| `create_at`，默认 `id`）、`sort_order?`（`asc` \| `desc`，默认 `desc`）、`page?`、`pageSize?` | `PaginatedResponseDto<ProductItemDto>` |
| `GET /products/:id` | `@Public()` | Param：`id`（正整数，`ParsePositiveIntPipe`） | `ProductItemDto`（含 `classification` 或 `null` 与有效 `photos`） |
| `POST /products` | `@Permissions('productInfo:add')` | Body：`product_name(1..255)`、`product_size(1..255)`、`product_price(≥0, ≤99999999.99, 最多2位小数)`、`product_detail(1..255)`、`classification_id(正整数)`、`photo_urls?(最多9个非空相对路径或 http/https URL，拒绝空串与 // 协议相对链接，单项≤255字符)` | HTTP `201`，新建的 `ProductItemDto` |
| `PATCH /products/:id` | `@Permissions('productInfo:update')` | Body：上述商品字段可选更新（不含 `photo_urls`，图片管理走专用接口；空 `{}` 返回 `400`） | HTTP `200`，更新后的 `ProductItemDto` |
| `DELETE /products/:id` | `@Permissions('productInfo:deleteById')` | Param：`id`（正整数，`ParsePositiveIntPipe`） | HTTP `200`，`{ id, deleted: true }` |
| `POST /products/:id/photos` | `@Permissions('productInfo:update')` | `multipart/form-data`，字段名 `files`，1–9 张图片 | HTTP `201`，`ProductPhotoDto[]` |
| `DELETE /products/:id/photos/:photoId` | `@Permissions('productInfo:update')` | Param：`id`、`photoId`（正整数，`ParsePositiveIntPipe`） | HTTP `200`，`{ id: photoId, product_id: id, deleted: true }` |

**商品与图片返回字段规范**（统一隐藏 `is_del`、`deleted_at`、`created_by`、`updated_by`、`deleted_by`）：
- `ProductClassificationSummaryDto`：`{ id: number, product_type: string }`
- `ProductPhotoDto`：`{ id: number, img_url: string }`
- `ProductItemDto`（`classification` 为可空 `ProductClassificationSummaryDto | null`）：
```json
{
  "id": 1,
  "product_name": "三只松鼠大礼包",
  "product_size": "1斤",
  "product_price": 178,
  "product_detail": "猪肉铺，夏威夷果，纸皮核桃，杏仁，腰果",
  "classification_id": 7,
  "classification": { "id": 7, "product_type": "零食" },
  "photos": [{ "id": 10, "img_url": "/uploads/products/2026-12/xxx.jpg" }],
  "create_at": "2023-10-28T18:20:01.000Z",
  "update_at": "2024-02-07T18:05:15.000Z"
}
```
- **历史脏数据兼容（有效商品引用已软删分类）**：经核查当前库备份，有效商品 `product_info.id = 15`（`is_del = 0`）指向已软删分类 `product_classfication.id = 9`（`is_del = 1`）。因 `classfication_id` 为 Prisma 必填外键（`include` 不能对必填一对一关联附带 `where` 过滤），Repository 查询时正常 `include: { product_classfication: true }`，映射 DTO 时若 `product_classfication.is_del === true` 则将 `classification` 置为 `null`，既不隐藏有效历史商品，也不泄露已软删分类信息。
- **模糊搜索与筛选语义**：
  - `keyword`：对 `product_name`、`product_detail`、`product_size` 三个字段执行 `OR` 模糊匹配（Prisma `contains`）。
  - `product_name`：对 `product_name` 执行模糊匹配（Prisma `contains`）。
  - `product_type`：对**未软删**关联分类名执行模糊匹配（`product_classfication: { is: { is_del: false, product_type: { contains } } }`）。
  - `classification_id`：先在全部未软删分类中查找目标 ID。若目标不存在或已软删，直接返回空分页 `200 OK`（`items: [], total: 0, totalPages: 0`），不暴露已软删分类下的历史商品；若目标有效且 `include_children !== false`，沿有效分类树收集目标节点及全部有效后代 ID，以 `classfication_id: { in: ids }` 查询商品；若 `include_children === false`，仅按 `[classification_id]` 精确筛选。
- **写入时分类校验**：`POST /products` 与 `PATCH /products/:id` 传入 `classification_id` 时，必须指向存在且 `is_del = false` 的分类，否则抛 `400 BadRequestException('商品分类不存在')`（与 `POST`/`PATCH /classifications` 校验 `parent_id` 保持一致；`404 Not Found` 严格用于路径参数 `:id` / `:photoId` 指向的目标资源不存在或已软删）。
- **价格筛选校验**：若同时提供 `min_price` 与 `max_price` 且 `min_price > max_price`，返回 `400 BadRequestException`。
- **空串查询归一化**：`normalizeQuery` 将空白字符串（如 `?keyword=&min_price=`）归一化为 `undefined`，避免 `ValidationPipe` 将前端默认空搜索框误判为非法数字或空关键字。
- **软删级联**：`DELETE /products/:id` 在单个 `prisma.$transaction` 内将商品及该商品下所有未软删 `photo_info` 标记 `is_del = true, deleted_by = user.userId`；若目标商品不存在或已软删，抛 `404 NotFoundException`。

---

## 6. 图片上传安全边界、错误处理与失败恢复

### 上传校验链（先校验，后落盘，再写库）
1. **Multer 运行时异步接入（`MulterModule.registerAsync`）**：在 `ProductModule` 中通过 `MulterModule.registerAsync` 注入 `ConfigService` 并调用 `readStorageConfig`，统一配置 `storage: memoryStorage()` 与 `limits: { fileSize: config.maxFileSizeBytes, files: 9 }`（禁止在控制器 `@UseInterceptors(FilesInterceptor(...))` 装饰器里静态读取 `process.env`，避免 ESM 静态导入早于 `ConfigModule.forRoot()` 及 Vitest `vi.stubEnv` 导致配置失效）。控制器仅声明 `@UseInterceptors(FilesInterceptor('files', 9))`，超限由 Multer/Nest 自动拒收（`413 Payload Too Large` 或 `400 Bad Request`）。
2. **商品存在性预检查**：在写入存储之前先确认 `:id` 对应未软删商品存在，否则直接抛 `404`，避免产生孤立文件。
3. **空文件校验**：未传文件或文件数组为空抛 `400 Bad RequestException('请至少上传一张图片')`。
4. **文件魔数与 MIME 双校验**（`image-file.validator.ts`）：
   - 仅允许 `image/jpeg`、`image/png`、`image/webp`、`image/gif`；
   - 读取 `file.buffer` 头部魔数验证真实文件格式（JPEG `FF D8 FF`、PNG `89 50 4E 47 0D 0A 1A 0A`、GIF `47 49 46 38`、WebP `RIFF....WEBP`），且必须与声明的 MIME 一致；
   - 拒绝伪造扩展名、SVG/HTML/可执行文件或损坏空文件，统一返回 `400 Bad RequestException`。
5. **安全命名与路径穿越防护**（`LocalStorageService`）：
   - 文件名固定采用 `YYYY-MM/<crypto.randomUUID()>.<canonicalExt>`（扩展名完全由魔数识别结果决定，丢弃用户提交的 `originalname`）；
   - 写入与删除前用 `path.resolve` 校验最终路径严格位于 `UPLOAD_DIR` 之内，杜绝 `../` 路径穿越。
   - 生成的对外 URL 格式为 `${UPLOAD_PUBLIC_PREFIX}/products/YYYY-MM/<uuid>.<ext>`，确保长度远小于 `photo_info.img_url` 的 255 上限。
6. **静态访问安全**：`app-setup.ts` 挂载本地静态目录时显式开启 `dotfiles: 'deny'` 与 `index: false`。

### 部分失败与补偿恢复
- **多图上传中途失败**：
  - 批内所有文件先完成魔数校验，全部通过后再依次调用 `StorageService.save()`；
  - 若第 $k$ 个文件落盘失败或随后的数据库事务 `photo_info` 批量写入失败，立即在 `catch` 块中遍历已落盘的 `storageKeys` 调用 `StorageService.delete()` 做尽力清理（单条清理失败记录 warn 日志，不掩盖原始异常），防止磁盘残留孤立文件。
- **删除单张图片（`DELETE /products/:id/photos/:photoId`）**：
  - 仅执行数据库软删除（`is_del = true, deleted_by = userId`），**不立即删除物理文件**，保持与全库软删除语义一致（支持审计与误删恢复；物理垃圾回收留待后续定期清理任务或对象存储生命周期策略处理）。

### 信任边界与错误矩阵
| 场景 | HTTP 状态码 | 行为 |
|---|---|---|
| 未登录访问写接口（POST / PATCH / DELETE） | `401 Unauthorized` | `JwtAuthGuard` 拒绝 |
| 已登录但缺少对应 `@Permissions` | `403 Forbidden` | `PermissionsGuard` 拒绝 |
| 匿名访问读接口（GET 列表/详情/分类树） | `200 OK` | `@Public()` 放行，仅返回 `is_del = false` 数据 |
| 非法 ID（≤0 或非整数）、负数价格、超过 2 位小数、`min_price > max_price`、空 PATCH 请求体、不存在或已软删的请求体 `parent_id`/`classification_id`、未知字段 | `400 Bad Request` | `ValidationPipe` / `ParsePositiveIntPipe` / Service 拒绝 |
| 非法图片 MIME / 魔数不匹配 / 传 0 张图 | `400 Bad Request` | 拒绝且不写磁盘、不写库 |
| 上传文件超过大小上限 | `413 Payload Too Large` | Multer `limits.fileSize` 拒绝 |
| 路径参数 `:id` / `:photoId` 对应的商品 / 分类 / 图片不存在或已软删 | `404 Not Found` | 显式 404 |
| 删除仍含子分类或关联商品的分类 | `409 Conflict` | 拒绝软删并提示依赖关系 |
| 写库失败但图片已落盘 | `500`（或原异常） | 补偿删除已落盘文件，无孤立文件残留 |

---

## 7. 测试策略与可重复验收标准

### 验收测试接缝（Test Seams）
1. **纯函数与单元接缝（`pnpm test`）**：
   - `transform-response.interceptor.spec.ts`：标准对象包裹、原始值包裹、`undefined -> null`、`@SkipTransform()` 透传。
   - `normalize-query.spec.ts`：空白串转 `undefined`、首尾 trim、合法/非法数值与布尔解析。
   - `build-classification-tree.spec.ts`：多级建树、按 `sort` 与 `id` 排序、兼容 `null`/`0` 根节点、孤儿父节点回退根节点、循环引用防环。
   - `image-file.validator.spec.ts`：JPEG/PNG/WebP/GIF 魔数通过、伪造扩展名（如文本改 `.jpg`）、MIME 与魔数不一致、空 buffer 拒绝。
   - `local-storage.service.spec.ts`：使用 `os.tmpdir()` 临时目录验证真实落盘、路径穿越拦截、删除幂等（删除不存在文件不抛错）。
   - `classification.service.spec.ts`：创建/更新父节点校验、自引用与后代防环校验、有子分类或有关联商品时删除抛 `409`。
   - `product.service.spec.ts`：创建校验分类、价格区间校验、分类子树展开查询、软删级联照片、多图上传在 DB 写入抛错时自动调用 `StorageService.delete` 清理已落盘文件。
2. **HTTP 端到端接缝（`pnpm test:e2e`，离线 mock Prisma + 临时目录，不依赖 MySQL 或 `.env`）**：
   - 更新 `test/app.e2e-spec.ts` 与 `test/auth.e2e-spec.ts` 验证统一响应 `{ code: 0, data, message: 'ok' }`。
   - 新增 `test/product.e2e-spec.ts`，覆盖：
     - `GET /classifications/tree`、`GET /classifications`、`GET /classifications/:id` 匿名可查且格式正确；
     - 分类创建/更新/防环/冲突删除的鉴权（401/403）与业务状态码（201/200/400/409）；
     - 商品创建/查询（关键词、分类子树、价格区间、分页、空串参数、引用已软删分类的历史商品返回 `classification: null`、按已软删分类查返回空 200 页）/更新（含空 PATCH 返回 400、无效 `classification_id` 返回 400）/软删完整链路；
     - `POST /products/:id/photos` 上传合法 PNG 魔数图片返回 `201`，可通过 `GET /uploads/...` 静态路由取回相同字节；上传伪造图片返回 `400`；超出 `UPLOAD_MAX_FILE_SIZE_BYTES` 返回 `413`；`DELETE /products/:id/photos/:photoId` 软删成功；测试结束自动清理临时上传目录；
     - `GET /docs-json` 包含 `/products` 与 `/classifications` OpenAPI 路径定义。
3. **真实库与迁移验收（本地人工/命令行验证）**：
   - 备份本地库 → 执行 `phase4-product-classification-tree.sql` → 执行 `phase4-product-classification-tree-verify.sql`（退出码 0）→ `pnpm prisma:pull` & `pnpm prisma:generate`。
   - `pnpm build`、`pnpm lint`、`pnpm test`、`pnpm test:e2e` 全部退出码 0。

---

## 8. 风险、取舍、后续演进与回滚

### 后续演进：切换至 MinIO 对象存储
- **架构预留**：业务层（`ProductService`）仅依赖 `STORAGE_SERVICE` 令牌定义的 `StorageService` 接口（`save(input): Promise<StoredFile>`、`delete(key): Promise<void>`），不感知本地文件路径。
- **显式迁移备注**：实施时在 `src/storage/storage.module.ts`、`src/storage/local-storage.service.ts` 以及 `docs/roadmap.md` 中明确标注后续切换至 MinIO（S3 兼容协议）的迁移项（计划随第 6 周 Docker Compose 编排 MinIO 容器时新增 `S3StorageService` 实现并替换 Provider 绑定，业务代码零改动）。

### 已知风险与取舍
- **字段拼写差异**：数据库历史列名为 `product_classfication` / `classfication_id`，新 API 对外统一修正为 `/classifications` 与 `classification_id`，仅在 Repository 层完成映射；差异写入 [2026-12-10-frontend-integration.md](db-design/2026-12-10-frontend-integration.md)，供后续前端联调统一替换。
- **模糊搜索性能**：本轮通过 Prisma `contains`（SQL `LIKE '%...%'`）满足小数据量（当前 44 条商品）搜索需求；`roadmap.md` 第 1 周中的「给 `product_name` 设计索引 + 10 万行压测对比」属于独立数据库性能实验，不阻塞第 3 周商品接口交付。
- **全局拦截器变更面**：会影响已有的 `/` 与 `/auth/*` 响应结构；因两个前端尚未切到新 Nest 后端（见 `frontend-integration.md`），此时引入零线上破坏成本，且正好与第 2 周设计文档约定一致。

### 回滚方案
- **应用层**：本轮改动位于独立特性分支/提交中，未修改前端目录，必要时可直接 `git revert` 回退应用代码与测试。
- **数据库层**：按第 3 节回滚边界，在无子分类依赖时可直接反向 `ALTER TABLE` 删外键、索引与新增列；若已产生需要保留的层级数据，从迁移前备份恢复。
