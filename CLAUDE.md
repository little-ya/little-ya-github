# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库性质

这是**个人项目集合仓库**：根目录只承担"容器 + 版本控制"的角色，没有 `package.json`、构建系统、lint 或测试框架。每个子目录是一个互相独立的项目或练习，技术栈、依赖和运行方式都由该子目录自己决定。

由此带来的实际约束：

- 根目录**不存在** build / lint / test / dev 命令。进入某个子项目前，先读该目录自己的 `README.md` 和 `package.json`（或等价配置），用项目内部定义的脚本运行、跑单个测试。
- 不要在根目录新增跨项目共享的工具链、依赖或配置；确有共用需求时先与用户确认。
- 一个项目的改动不应连带修改其他项目或根级文件。

## 目录与 Git 约定（来自 README.md）

- 一个子文件夹 = 一个独立项目，目录名即项目名，各自维护自己的 `README.md`。
- **禁止在子目录内嵌 `.git`**：不要把别处 clone 的仓库直接拖进来——会退化为 submodule，需要 `git submodule` 才能管理。要引入现成仓库时先删掉它的 `.git` 再拷贝。
- 仓库为私有仓库，远端 `origin` 为 `github.com/little-ya/little-ya-github`。

## 提交风格

仓库历史按改动内容加前缀，而不是 conventional commits：

```
add: my-new-project
update: 说明改了什么
init: 仓库初始化
```

提交时沿用这个风格以保持 history 一致（与全局的 `feat/fix/docs` 规范不同，此处以仓库既有惯例为准）。

## 根 `.gitignore` 的覆盖面

根 `.gitignore` 按"全仓库通用"设计，已覆盖 `node_modules/`、`.pnpm-store/`、`dist/ build/ out/ coverage/`、`*.tsbuildinfo`、`.env*`（保留 `.env.example`）、`.idea/`、`.vscode/`、日志与临时文件。新增项目通常不需要改根文件；项目特有的产物在该项目目录内单独放 `.gitignore`。

## 新增项目的流程

```bash
mkdir my-new-project        # 或脚手架生成
# 在项目内开发，并写好自己的 README.md
git add my-new-project
git commit -m "add: my-new-project"
git push
```

首次提交前确认根目录没有误加 `dist/`、`.env` 等本应被忽略的内容。
