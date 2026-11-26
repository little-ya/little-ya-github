#!/usr/bin/env python3
"""从 Navicat 导出的 MySQL dump 反解数据库设计。"""
import re
import collections

SRC = "/Users/littleya/Desktop/studyRecord/shopping/shopping_store.sql"
OUT_MD = "/Users/littleya/Documents/deepseek-harness/default-workspace/db-recovery/schema.md"

DESC = {
    "category_info": "社区帖子分类",
    "comment_info": "帖子评论",
    "forget_admin_password": "管理员找回密码",
    "order_detail_info": "订单明细",
    "order_info": "订单",
    "permission_info": "菜单/按钮权限（树形）",
    "photo_info": "商品图片",
    "post_img_info": "帖子图片",
    "post_info": "社区帖子",
    "product_classfication": "商品分类",
    "product_comment": "商品评价",
    "product_info": "商品",
    "role_info": "角色",
    "role_permission_info": "角色-权限关联",
    "shopping_car": "购物车",
    "user_address": "收货地址",
    "user_info": "用户/管理员",
    "user_role_info": "用户-角色关联",
}

sql = open(SRC, encoding="utf-8", errors="replace").read()

blocks = re.findall(r"CREATE TABLE `(\w+)`\s*\((.*?)\n\) ENGINE([^;]*);", sql, re.S)
assert blocks, "没有解析到建表语句"

row_counts = collections.Counter(re.findall(r"INSERT INTO `(\w+)` VALUES", sql))

tables = []
for name, body, tail in blocks:
    cols, idx, fks = [], [], []
    for line in body.splitlines():
        s = line.strip().rstrip(",")
        if not s:
            continue
        if s.startswith("PRIMARY KEY"):
            idx.append({"name": "PRIMARY", "cols": re.findall(r"`(\w+)`", s), "unique": True})
            continue
        fi = re.match(r"(?:UNIQUE )?(?:INDEX|KEY) `(\w+)`\s*\((.*?)\)", s)
        if fi:
            idx.append({"name": fi.group(1), "cols": re.findall(r"`(\w+)`", fi.group(2)),
                        "unique": s.startswith("UNIQUE")})
            continue
        ff = re.match(r"CONSTRAINT `(\w+)` FOREIGN KEY \((.*?)\) REFERENCES `(\w+)` \((.*?)\)(.*)", s)
        if ff:
            fks.append({"name": ff.group(1),
                        "col": re.findall(r"`(\w+)`", ff.group(2))[0],
                        "ref_table": ff.group(3),
                        "ref_col": re.findall(r"`(\w+)`", ff.group(4))[0],
                        "on_delete": (re.search(r"ON DELETE (\w+(?: \w+)?)", ff.group(5)) or [None, ""])[1]})
            continue
        fc = re.match(r"`(\w+)`\s+(.+)", s)
        if fc:
            col, rest = fc.group(1), fc.group(2)
            m_type = re.match(r"([a-z]+(?:\([^)]*\))?)", rest)
            comment = (re.search(r"COMMENT '((?:[^']|'')*)'", rest) or [None, ""])[1]
            default = re.search(r"DEFAULT (NULL|'[^']*'|-?\d+(?:\.\d+)?|CURRENT_TIMESTAMP)", rest)
            cols.append({
                "name": col,
                "type": m_type.group(1) if m_type else "?",
                "not_null": "NOT NULL" in rest,
                "default": default.group(1) if default else "",
                "auto_inc": "AUTO_INCREMENT" in rest,
                "comment": comment,
            })
    tables.append({"name": name, "cols": cols, "idx": idx, "fks": fks,
                   "rows": row_counts.get(name, 0),
                   "auto_inc": (re.search(r"AUTO_INCREMENT = (\d+)", tail) or [None, ""])[1],
                   "charset": (re.search(r"CHARACTER SET = (\w+)", tail) or [None, ""])[1],
                   "collate": (re.search(r"COLLATE = (\w+)", tail) or [None, ""])[1]})

tables.sort(key=lambda t: t["name"])
names = {t["name"] for t in tables}

# ---------- 静态分析 ----------
fk_missing, no_unique, no_time, no_constraint_col = [], [], [], []
UNIQUE_HINT = re.compile(r"(^|_)(name|key|code|phone|email|username|mobile|no|sn)$")

for t in tables:
    fk_cols = {f["col"] for f in t["fks"]}
    idx_cols = {c for i in t["idx"] for c in i["cols"]}
    uniq_cols = {c for i in t["idx"] if i["unique"] for c in i["cols"]}
    for c in t["cols"]:
        n = c["name"]
        if n.endswith("_id") and n not in fk_cols:
            ref = n[:-3] + "_info"
            if ref in names or n[:-3] in names:
                fk_missing.append(f"`{t['name']}.{n}` 指向 `{ref}`，但没有外键约束" +
                                  ("" if n in idx_cols else "，也没有索引"))
        if UNIQUE_HINT.search(n) and n not in uniq_cols and n != "id":
            no_unique.append(f"`{t['name']}.{n}` 没有唯一约束")
    if not any(c["name"] in ("create_at", "created_at", "create_time") for c in t["cols"]):
        no_time.append(f"`{t['name']}` 缺少创建时间字段")

# ---------- 输出 ----------
L = []
L.append("# shopping_store 数据库设计\n")
L.append(f"> 从 `shopping_store.sql` 反解（Navicat 导出，源库 MySQL 5.7.43，含数据）\n")
total_rows = sum(t["rows"] for t in tables)
L.append(f"**{len(tables)}** 张表，**{total_rows}** 条记录，"
         f"字符集 `{tables[0]['charset']}` / 排序规则 `{tables[0]['collate']}`\n")

L.append("## 总览\n")
L.append("| 表名 | 说明 | 字段 | 记录数 | 外键 |")
L.append("|---|---|---|---|---|")
for t in tables:
    L.append(f"| {t['name']} | {DESC.get(t['name'], '')} | {len(t['cols'])} | {t['rows']} | {len(t['fks'])} |")

L.append("\n## ER 关系\n")
L.append("```mermaid\nerDiagram")
for t in tables:
    for f in t["fks"]:
        L.append(f"  {t['name']} }}o--|| {f['ref_table']} : \"{f['col']}\"")
L.append("```\n")

L.append("## 表结构\n")
for t in tables:
    L.append(f"### {t['name']} — {DESC.get(t['name'], '')}（{t['rows']} 行）\n")
    L.append("| 字段 | 类型 | 允许空 | 默认 | 说明 |")
    L.append("|---|---|---|---|---|")
    for c in t["cols"]:
        note = c["comment"]
        if c["auto_inc"]:
            note = (note + " " if note else "") + "自增"
        dflt = c["default"].strip("'") if c["default"] else ""
        L.append(f"| `{c['name']}` | {c['type']} | {'否' if c['not_null'] else '是'} | "
                 f"{dflt} | {note} |")
    if t["idx"]:
        L.append("\n**索引**：" + "；".join(
            f"{'UNIQUE ' if i['unique'] else ''}{i['name']}({', '.join(i['cols'])})" for i in t["idx"]))
    if t["fks"]:
        L.append("\n**外键**：" + "；".join(
            f"{f['col']} → {f['ref_table']}.{f['ref_col']}" for f in t["fks"]))
    L.append("")

L.append("## 发现的问题\n")
L.append("### 外键缺失")
L.append("- `permission_info.parent_id` 是自引用树结构，但没有外键，也没有索引；"
         "查某个节点的子节点会全表扫描")
L.append("- `forget_admin_password.admin_id` 指向 `user_info.id`，没有外键约束")
for x in fk_missing:
    L.append(f"- {x}")
L.append("\n### 唯一约束（按业务规则确认）")
L.append("- 建议加：`permission_info.permission_key`（权限标识重复会导致鉴权错乱）、"
         "`role_info.role_name`、`category_info.category_name`")
for x in no_unique:
    if any(k in x for k in ("permission_key", "role_name", "category_name")):
        continue
    L.append(f"- 待评估：{x}")
L.append("\n### 其他")
L.append("- `product_info` 没有库存字段，下单时无法扣减库存，也无法防超卖")
L.append("- `order_info` 没有独立订单号，对外只能暴露自增 id，可被枚举")
L.append("- `order_info.order_status` 用 varchar 存数字状态，建议改 tinyint + 常量约定")
L.append("- `order_detail_info.product_count` 用 varchar 存数量，参与计算和排序会出错")
L.append("- `order_info` 缺少支付/发货/完成时间，无法统计履约时效")
for x in no_time:
    L.append(f"- {x}")
L.append("- `post_info.praise` / `post_info.hate` 用 `longtext` 存点赞/点踩的用户列表，"
         "无法索引、无法统计、并发下会丢更新，应改为关联表")
L.append("- 全部 `datetime` 字段无时区语义，跨时区部署需要统一按 UTC 存取")
L.append("- `int(11)` 是旧版的显示宽度写法，MySQL 8.0.19+ 已废弃，新版本会忽略")

L.append("\n## 设计评价\n")
L.append("**做得好的地方**\n")
L.append("- 命名统一：表名 `_info` 后缀、字段 `_id` 外键、`create_at/update_at/is_del` 三件套基本一致")
L.append("- 全库用 `utf8mb4`，没有 emoji 问题")
L.append("- 关键表都建了外键和对应索引，删除策略统一 `RESTRICT`")
L.append("- 权限做成了 parent_id 树形结构，支持目录/页面/按钮三级")
L.append("- 软删除（`is_del`）全库一致\n")
L.append("**可以改进的地方**\n")
L.append("- 缺少业务唯一约束（分类名、权限标识可能重复）")
L.append("- 帖子点赞用长文本存列表，是最明显的一处反范式")
L.append("- 没有 `updated_at` 自动更新（依赖应用层写入，容易漏）")
L.append("- 缺少审计字段（谁改的）和逻辑删除时间（`deleted_at`）")

open(OUT_MD, "w", encoding="utf-8").write("\n".join(L))
print(f"wrote {OUT_MD}")
print(f"tables={len(tables)} rows={total_rows} fk_missing={len(fk_missing)} no_unique={len(no_unique)}")
