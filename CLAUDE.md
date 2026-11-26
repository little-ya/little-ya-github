# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库性质

个人项目集合仓库：根目录只承担"容器 + 版本控制"角色，没有 `package.json`、构建系统、lint 或测试框架。每个子目录是独立项目，技术栈由该目录自己决定，命令也必须在该目录内执行。

| 目录 | 说明 | 技术栈 | 状态 |
|---|---|---|---|
| `shoppingstore-pc` | 电商管理后台 | Vue 3 + Element Plus + Vuex + Vite（纯 JS） | 已完成，作为联调方 |
| `shoppingstore-app` | 电商移动端 H5 | Vue 3 + Vant + Pinia + Vite（纯 JS） | 已完成，作为联调方 |
| `shoppingstore-api-nest` | 电商后端 | NestJS 12 + TypeScript + Vitest | 骨架阶段，按模块迁移中 |

两个前端当前仍指向旧 Express 后端：`VITE_API_URL=http://127.0.0.1:9977`。新 Nest 后端默认 3000 端口。旧后端不在本仓库，位于本机 `~/Desktop/studyRecord/shopping/shoppingstore-api`，用于对照。

不要在根目录新增跨项目共享的工具链、依赖或配置；确有共用需求时先与用户确认。一个项目的改动不应连带修改其他项目或根级文件。

## 常用命令

所有项目使用 pnpm（各自有 `pnpm-lock.yaml`）。

### shoppingstore-pc / shoppingstore-app

```bash
pnpm install
pnpm dev       # pc 默认 5173；app 固定 5176（host 0.0.0.0）
pnpm build
pnpm preview
```

两个前端没有 lint / test 脚本，也没有 TypeScript。

### shoppingstore-api-nest

需要 Node.js >= 22.11（ESM 项目）。

```bash
pnpm install
pnpm start:dev        # http://localhost:3000
pnpm build            # 产物在 dist/
pnpm lint             # oxlint --type-aware src/ test/
pnpm format           # prettier
pnpm test             # 单元测试（vitest run）
pnpm test:e2e         # e2e 测试
pnpm test:cov         # 覆盖率
```

跑单个测试文件（Vitest 直接接收路径过滤）：

```bash
pnpm test src/app.controller.spec.ts
pnpm test:e2e test/app.e2e-spec.ts
```

Vitest 有两份独立配置：`vitest.config.ts` 收集 `**/*.spec.ts`，`vitest.config.e2e.ts` 收集 `**/*.e2e-spec.ts`。两者都开启了 `globals`，并按 `tsconfig.json` 解析路径别名。

## 架构要点

### shoppingstore-api-nest

- **ESM + NodeNext**：`package.json` 有 `"type": "module"`，`moduleResolution` 为 `nodenext`。TS 源码里的相对导入必须写 `.js` 后缀（如 `./app.module.js`），否则运行时解析失败。
- 当前只有占位的 `AppController` / `AppService`。迁移顺序和模块划分见后端 README 的迁移表：认证 → 商品 → 订单，旧模块到新模块的对应关系也在那里。
- 目标架构（多数依赖尚未安装，只在 `docs/roadmap.md` 中规划）：每模块 Module / Controller / Service 分层，Prisma 访问 MySQL，`class-validator` DTO，JWT + RBAC Guard，Interceptor 统一响应格式。
- `docs/database-schema.md` 是从旧库 dump 反解出的 18 张表结构、索引和 ER 图，是数据模型的权威来源；`docs/roadmap.md` 记录迁移步骤、验收标准和技术债清单。
- `main.ts` 已启用全局 CORS 和优雅关闭；启动日志直接写在 `main.ts`。

### 前端共同约定

- `@` 指向 `src`，路由使用 hash 模式。
- API 层：`src/API/<模块>.js` 每个模块导出一个对象，`src/API/index.js` 聚合为默认导出。页面通常以 `API.productInfo.xxx()` 的形式调用。
- axios 响应约定与常见项目相反，改动调用方前务必注意：
  - 业务成功时 `resp.data.code !== 0`，拦截器直接 resolve **整个 `resp.data`**（不是 axios response）。
  - `code === 0` 被视为业务错误，转为 rejected。
  - 请求头 token 来自 store，字段名为 `authorization`。
  - PC 在 HTTP 错误时用 ElMessage 提示，并对 401 / 403 跳转登录页 / 403 页；APP 的错误分支只 resolve `error.message`，调用方需自行判断。
- 环境变量只有 `VITE_API_URL`。PC 直接拼接接口路径，APP 在 axios 实例里额外加 `/api` 前缀（对应旧后端的路由划分）。

### shoppingstore-pc

- 状态用 Vuex，`vuex-persistedstate` 经 `web-storage-cache` 持久化（24 小时过期）；token 和权限树都从 store getter 读取。
- **路由是登录后运行期生成的**：`main.js` 取 `permissionList`，交给 `src/utils/buildRouter.js`，通过 `import.meta.glob("../views/**/*.vue")` 按后端的 `component_path` 动态 `router.addRoute("manager", ...)`。新增页面必须同时在后端权限数据里配置 `route_path` 和 `component_path`，否则路由不存在、左侧菜单也不会出现。
- 左侧菜单直接渲染 `permissionList`；`v-permission-check="key"` 自定义指令按 `permission_key` 移除无权限的元素。
- Element Plus 组件与 API 由 unplugin-auto-import / unplugin-vue-components 自动导入，无需手写 import；图标在 `main.js` 全局注册。
- 使用 Tailwind + Element Plus，样式类直接写在模板里。

### shoppingstore-app

- 状态用 Pinia（`src/store/userInfoStore.js`，persistedstate + `web-storage-cache`）。
- 使用 Vant 组件；`page-view` 是全局注册的全屏容器组件，Lazyload 已注册。
- `views/Home.vue` 是带底部 Tabbar 的壳，子页面通过 keep-alive 缓存。

## 目录与 Git 约定

- 一个子文件夹 = 一个独立项目，自带 `README.md`；目录名即项目名。
- **禁止在子目录内嵌 `.git`**：不要把别处 clone 的仓库直接拖进来（会退化为 submodule）。引入现成仓库时先删掉它的 `.git` 再拷贝。
- 根 `.gitignore` 已覆盖 `node_modules/`、`.pnpm-store/`、`dist/ build/ out/ coverage/`、`*.tsbuildinfo`、`.env*`（保留 `.env.example`）、`.idea/`、`.vscode/`、日志与临时文件。新增项目通常不需要改根文件；项目特有的产物在该项目内单独放 `.gitignore`。
- 提交信息使用 conventional 前缀（`feat(api): 初始化 ...`），与最近提交保持一致；早期历史中的 `init:` / `add:` / `update:` 前缀已不再延续。

新增项目：

```bash
mkdir my-new-project        # 或脚手架生成
# 在项目内开发，并写好自己的 README.md
git add my-new-project
git commit -m "feat: 新增 my-new-project"
git push
```

首次提交前确认没有误加 `dist/`、`.env` 等本应被忽略的内容。
