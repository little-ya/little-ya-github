# little-ya-github

个人项目与学习记录的集合仓库。

## 项目列表

| 目录 | 说明 | 技术栈 | 状态 |
|---|---|---|---|
| `shoppingstore-pc` | 电商管理后台 | Vue3 + Element Plus + Vite | 已完成 |
| `shoppingstore-app` | 电商移动端 H5 | Vue3 + Vant + Vite | 已完成 |
| `shoppingstore-api-nest` | 电商后端 | NestJS + TypeScript + Prisma | 已完成 6 周核心迁移（认证/商品/购物车/订单 + 缓存/队列/部署/CI）；`post` / `comment` / `address` / `user` CRUD / `rbac` 管理 CRUD 待迁移 |

旧的 Express 后端不在本仓库，保留在本机 `~/Desktop/studyRecord/shopping/shoppingstore-api`，
用于和新版本对照。

## 目录约定

- 每个子文件夹 = 一个独立项目，自带 `README.md`
- 不要嵌套 `.git`（不要把别处 clone 的仓库直接拖进来），否则会变成 submodule
- `node_modules`、`dist`、`.env` 已在 `.gitignore` 中排除

## 日常用法

新增项目：

```bash
cd ~/Desktop/little-ya-github
mkdir my-new-project      # 写代码
git add my-new-project
git commit -m "add: my-new-project"
git push
```

更新：

```bash
git add .
git commit -m "update: 说明改了什么"
git push
```
