# 第 6 周（阶段一）：MinIO 对象存储、Docker Compose 一键编排与 GitHub Actions CI 设计

- **日期**：2026-12-24
- **适用项目**：`shoppingstore-api-nest`
- **状态**：已实施（离线单测、`oxlint`、`nest build`、离线 E2E 与真实 Docker Compose 全栈端到端冒烟均已验证）

---

## 1. 背景与本阶段交付范围

第 6 周分两阶段推进，本阶段完成容器化部署、对象存储替换与持续集成（CI）基础设施；`autocannon` 压测对比旧 Express 版本与最终架构复盘留作阶段二：

1. **MinIO / S3 对象存储双轨驱动（`src/storage/`）**
2. **容器数据库连接可控放宽、密码安全编码与脱敏全量初始化 SQL + 演示种子（`src/prisma/` + `docker/mysql/init/`）**
3. **多阶段非 root `Dockerfile` 与零硬编码 `docker-compose.yml`（`api + mysql + redis + minio + minio-init`）**
4. **GitHub Actions CI 工作流（`.github/workflows/api-ci.yml`）**

---

## 2. 核心设计决策

### 2.1 存储双轨驱动与 `S3StorageService`
- 复用既有 `STORAGE_SERVICE` 抽象（`save` / `delete`），业务层（`ProductService`）零改动。
- 通过 `STORAGE_DRIVER=local|s3` 按驱动隔离配置与校验：
  - 留空时若配置了 `S3_ENDPOINT` 或 `S3_BUCKET` 自动推导为 `s3`，否则回退 `local`，确保本地无 MinIO 开发及所有离线单测 / E2E 零外部依赖。
  - `s3` 模式仅校验 `S3_*` 与 `UPLOAD_MAX_FILE_SIZE_BYTES`，不再误校验本地 `UPLOAD_PUBLIC_PREFIX`。
  - `S3_ENDPOINT`（容器内上传地址，如 `http://minio:9000`）与 `S3_PUBLIC_ENDPOINT`（对外读取地址，如 `http://127.0.0.1:9000`）解耦；关闭 path-style（`S3_FORCE_PATH_STYLE=false`）时在启动期拒绝 IPv4/IPv6/`localhost` 端点，防止生成不可解析的虚拟主机 URL。
  - 启动期与上传前双层校验最终访问 URL 不超过 `photo_info.img_url` 的 `VARCHAR(255)` 限制；`PutObjectCommand` 异常时尝试最佳努力补偿删除已分配对象键（清理失败仅记 `warn` 不掩盖原始异常），防止网络超时残留公开可读孤儿对象。
  - `S3StorageService` 实现 `OnModuleDestroy` 销毁自建 `S3Client` 连接池；`delete` 对 `404` / `NoSuchKey` / `NotFound` 幂等忽略，并严格校验对象键防路径穿越。
  - `app-setup.ts` 仅在 `STORAGE_DRIVER=local` 时挂载本地静态上传目录 `useStaticAssets`。

### 2.2 容器数据库连接、密码编码与安全护栏
- `src/prisma/database-url.ts` 保留 `parseLocalDatabaseUrl` 作为默认本地安全护栏（继续供并发集成测试与本地默认开发使用，防止误连远程库）。
- 新增 `parseDatabaseUrl(url, { allowRemoteHost })` 与显式开关 `DATABASE_ALLOW_REMOTE_HOST=true`（仅在 Docker Compose 容器或明确内网数据库场景开启），同时提供 `buildMysqlDatabaseUrl` 纯函数统一对用户名、密码与库名执行 `encodeURIComponent` 并正确包裹 IPv6 主机。
- 容器入口 `scripts/docker-entrypoint.mjs` 从 `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` 构造安全编码后的 `DATABASE_URL`，确保密码包含 `#`、`%23`、`@`、`:` 等字符时 MySQL 与 Prisma 侧严格一致。

### 2.3 脱敏初始化 SQL 与 Docker Compose 编排
- `docker/mysql/init/01-schema.sql`：对齐 `prisma/schema.prisma` 与 Phase 1–6 结构，一次性建出 18 张基表、外键、CHECK 约束、STORED 生成列 `order_status_code`、`WITH PARSER ngram` 全文索引与 37 个触发器。
- `docker/mysql/init/02-seed.sql`：仅包含脱敏演示数据（`admin` / `buyer` 演示账号、完整 11 项 RBAC 权限、收货地址、两级分类树与 4 款在售商品），克隆仓库即可零外部备份一键启动。
- **零硬编码凭据、统一 UTC 时区与真实查表健康检查**：
  - `docker-compose.yml` 不包含任何默认密码/密钥硬编码，全部通过 `${DOCKER_*:?...}` 必填语法从 `.env.docker` 注入；提供 `pnpm docker:init` / `pnpm docker:up`（`scripts/init-docker-env.mjs`）首次自动生成 `0600` 权限高熵随机 `.env.docker`（已被 `.gitignore` 忽略）。
  - MySQL 容器配置 `TZ: UTC` 与 `--default-time-zone=+00:00`，与 Node/Prisma 的 UTC 时间语义统一，避免 `NOW()` / 触发器写入与 Prisma 写入相差 8 小时。
  - MySQL 健康检查改用 `MYSQL_PWD` + `mysql` 客户端以应用账号实查 `SELECT 1 FROM product_info LIMIT 1`，避免 `mysqladmin ping` 在旧卷密码错配或未初始化时误报 `healthy`。
- **端口防冲突、环境隔离与安全边界**：所有 Compose 可覆写变量统一采用 `DOCKER_*` 前缀（避免被同目录宿主机开发 `.env` 污染），宿主机默认映射均绑定 `127.0.0.1` 且避开本机 `3306` / `6379`（MySQL `3307`、Redis `6380`、API `3002`、MinIO `9000`/`9001`）。`docker-compose.yml` 固定 `NODE_ENV=development` 并明确限定仅用于本机开发/演示，严禁直接用于生产部署（生产环境须使用独立 Secret 注入且禁止挂载 `02-seed.sql`）。
- **MinIO 镜像锁定与最小权限策略**：因 MinIO 官方已停止在 Docker Hub / Quay.io 分发免费预构建镜像，默认锁定支持 `linux/amd64` 与 `linux/arm64` 的多架构社区镜像摘要（`pgsty/minio@sha256:...` / `pgsty/mc@sha256:...`），并允许通过 `DOCKER_MINIO_IMAGE` / `DOCKER_MC_IMAGE` 替换；`minio-init` 通过 `mc anonymous set-json` 仅授予 `s3:GetObject`，禁止匿名 `s3:ListBucket` 枚举桶内对象（与本地静态资源 `index: false` 一致）。
- **离线测试隔离**：`vitest.config.e2e.ts` 固定 `STORAGE_DRIVER=local`、`S3_ENDPOINT=""`、`S3_BUCKET=""`、`DATABASE_ALLOW_REMOTE_HOST=false`，`storage.module.spec.ts` 显式开启 `ignoreEnvVars: true` 与 `vi.stubEnv` 清理，确保本地 `.env` 启用 S3/远程库配置时离线测试仍完全零依赖通过。
- **多阶段非 root `Dockerfile`**：`builder` 生成 Prisma Client 并编译 `dist/`，`prod-deps` 仅安装生产依赖，`runner` 基于 `node:22-alpine` 以 `node` 非 root 用户运行并自带 Node `fetch` 健康检查。

### 2.4 GitHub Actions CI（`.github/workflows/api-ci.yml`）
- 限定 `shoppingstore-api-nest/**` 与工作流自身路径触发，配置 `permissions: { contents: read }` 与 `concurrency.cancel-in-progress: true`。
- 在 Node 22 + pnpm 9.15.9 环境依次执行：`pnpm install --frozen-lockfile` → `pnpm prisma:generate` → `pnpm lint` → `pnpm build` → `pnpm test` → `pnpm test:e2e`。
