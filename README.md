# little-ya-github

个人项目与学习记录的集合仓库。

## 目录约定

- 每个子文件夹 = 一个独立项目或练习
- 每个项目内放自己的 `README.md`，说明它是什么、怎么跑
- 不要在这里面嵌套 `.git`（不要把别处 clone 的仓库直接拖进来），否则会变成 submodule

## 日常用法

新增一个项目：

```bash
cd ~/Desktop/little-ya-github
mkdir my-new-project
cd my-new-project
# 开始写代码，或者用脚手架生成
cd ..
git add my-new-project
git commit -m "add: my-new-project"
git push
```

只更新已有项目：

```bash
git add .
git commit -m "update: 说明改了什么"
git push
```

## 说明

- 本仓库为私有仓库
- `.env`、`node_modules` 等已在 `.gitignore` 中排除
