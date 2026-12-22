# 数据库设计文档索引

本目录按「变更主题 + 日期」拆分设计文档，不把所有内容堆在一个文件里。

## 命名与维护约定

- 文件名格式：`YYYY-MM-DD-<主题>.md`，日期为设计文档创建日期。
- 每次新增需求或设计变更，**新建一个带日期的文档**，不改写历史文档；需要修订时在原文档顶部更新「最后更新」并追加记录。
- 每个文档开头必须有「状态总览」，逐项标注完成情况；执行后补充「执行记录」（日期、脚本、验证结果）。
- 已完成的变更必须关联实际脚本（如 `prisma/sql/phase1-safe.sql`）和验证结论。
- 当前库结构以 [../database-schema.md](../database-schema.md) 为准；设计文档只描述变更方案。

## 状态说明

| 状态 | 含义 |
|---|---|
| ✅ 已完成 | 已执行并验证，注明日期与脚本 |
| 🚧 部分完成 | 分阶段实施，部分阶段已完成 |
| ⏳ 待实施 | 方案已定，尚未执行 |
| ⏸ 暂缓 | 有意推迟，需等前置条件 |
| ➖ 无需处理 | 评估后确认不需要动作 |

## 文档列表

| 日期 | 文档 | 范围 | 总体状态 | 关联脚本 |
|---|---|---|---|---|
| 2026-12-10 | [时间字段、软删除与审计](2026-12-10-time-soft-delete-audit.md) | `update_at` 自动更新、`deleted_at`、审计字段 | ✅ 已完成 | `prisma/sql/phase2-time-audit.sql` |
| 2026-12-10 | [外键缺失](2026-12-10-foreign-keys.md) | `permission_info`、`forget_admin_password` | 🚧 部分完成 | `prisma/sql/phase1-safe.sql` |
| 2026-12-10 | [其他结构问题](2026-12-10-structure-fixes.md) | 库存、订单号、状态类型、数量、履约时间、点赞表、时区 | 🚧 部分完成 | `prisma/sql/phase1-safe.sql` |
| 2026-12-10 | [前端联调待办](2026-12-10-frontend-integration.md) | 重写后端后需要前端配合的变更记录 | ⏳ 持续记录 | — |
| 2026-12-16 | [模糊搜索索引与 10 万行 EXPLAIN 实验](2026-12-16-search-indexes-and-explain.md) | `product_info` / `user_info` 搜索与排序索引、10 万行压测对比 | ✅ 已完成 | `prisma/sql/phase5-search-indexes.sql` |
| 2026-12-21 | [订单并发防超卖与事务隔离级别分析](2026-12-21-order-concurrency-and-isolation.md) | `product_info.stock`、`product_count` 改 INT、`finish_at`/`cancel_at`、InnoDB 并发实测 | ✅ 已完成 | `prisma/sql/phase6-order-stock.sql` |

暂缓项：业务唯一约束（`permission_key`、`role_name`、`category_name` 等）和 `permission_info.parent_id` 自引用外键（方案已给出、暂缓实施），均不列入本轮完成范围。

> `order_info.order_no` 的唯一索引 `uk_order_info_order_no` 属于订单号方案本身（对外编号必须唯一），不属于上述暂缓的业务唯一约束评审。

## 已完成（2026-12-10，phase1-safe）

| 变更 | 验证结果 |
|---|---|
| `permission_info.parent_id` 索引 | 已核对存在 |
| `forget_admin_password.admin_id` 外键 | 已核对指向 `user_info.id` |
| `order_info.order_status_code` 生成列 + 索引 | 72 行与 `order_status` 无差异 |
| `order_info.pay_at` / `ship_at` / `return_at` | 列已存在 |
| `order_info.order_no` + 回填 + 唯一索引 + 触发器 | 72 行回填，无重复；未带订单号的插入实测自动生成 |

脚本：[../../prisma/sql/phase1-safe.sql](../../prisma/sql/phase1-safe.sql)

## 已完成（2026-12-10，phase2-time-audit）

| 变更 | 验证结果 |
|---|---|
| 18 张表 `deleted_at` / `created_by` / `updated_by` / `deleted_by` | 共 72 列，全部存在 |
| `update_at` 自动更新（`forget_admin_password` 为 `update_time`） | 18 个列均带 `ON UPDATE CURRENT_TIMESTAMP`，实测刷新 |
| 36 个 `is_del` → `deleted_at` 触发器 | root 校验 36 个；事务内实测插入/删除/恢复/再次更新语义正确 |
| 822 行历史 `deleted_at` 回填 | 0 行遗漏、0 行多余 |
| Prisma 模型同步 | `db pull` 后 build / lint / 单测 / e2e 全部通过 |

脚本：[../../prisma/sql/phase2-time-audit.sql](../../prisma/sql/phase2-time-audit.sql)；校验：[../../prisma/sql/phase2-verify.sql](../../prisma/sql/phase2-verify.sql)

> 首轮回填曾把 822 行 `update_at` 刷成迁移时间（已改为 `update_at = update_at` 自赋值）；历史值已通过 [phase2-restore-update-at.sql](../../prisma/sql/phase2-restore-update-at.sql) 从执行前备份恢复，复核 0 行残留。

## 已完成（2026-12-14，phase3-auth-password）

| 变更 | 验证结果 |
|---|---|
| `user_info.password` 扩容至 `VARCHAR(255) NOT NULL` | 校验通过，支持 60 字符 bcrypt 与历史 MD5 惰性升级 |
| Prisma 模型同步 | `db pull` 后 build / lint / 单测 / e2e 全部通过 |

设计：[../2026-12-11-auth-design.md](../2026-12-11-auth-design.md)；脚本：[../../prisma/sql/phase3-auth-password.sql](../../prisma/sql/phase3-auth-password.sql)；校验：[../../prisma/sql/phase3-auth-password-verify.sql](../../prisma/sql/phase3-auth-password-verify.sql)

## 已完成（2026-12-14，phase4-product-classification-tree）

| 变更 | 验证结果 |
|---|---|
| `product_classfication.parent_id`（`INT NULL DEFAULT NULL`）与 `sort`（`INT NOT NULL DEFAULT 0`） | 校验通过，现有分类默认根节点无数据破坏 |
| 索引 `idx_product_classfication_parent` 与自引用外键 `fk_product_classfication_parent`（`RESTRICT`） | 已核对存在 |
| Prisma 模型同步 | `db pull` 零偏差；build / lint / 66 单测 / 19 e2e 全部通过 |

设计：[../2026-12-14-product-design.md](../2026-12-14-product-design.md)；脚本：[../../prisma/sql/phase4-product-classification-tree.sql](../../prisma/sql/phase4-product-classification-tree.sql)；校验：[../../prisma/sql/phase4-product-classification-tree-verify.sql](../../prisma/sql/phase4-product-classification-tree-verify.sql)

## 已完成（2026-12-16，phase5-search-indexes）

| 变更 | 验证结果 |
|---|---|
| `product_info` 联合索引 `(is_del, classfication_id, product_price)`、`(is_del, create_at, id)`、`(product_name)` 与 ngram 全文索引 `ft_product_info_search` | 10 万行隔离压测通过（ngram 提速 140×、`create_at DESC` 分页提速 760×），业务库校验 4 个索引存在 |
| `user_info` 索引 `(account, is_del)` 与 `(telephone)` | 业务库校验 2 个索引存在 |
| `ProductRepository.findPage` 检索升级 | 仅纯 ASCII/BMP 汉字 ≥ 2 字走 `FULLTEXT ngram` 预筛 + 统一字面 `LIKE`（`ESCAPE '\\'`）与 `REPEATABLE READ` 快照事务；1 字、停用词、非 ASCII 拉丁字符与 MySQL 1191 自动降级 `LIKE` |
| Prisma 模型同步 | `db pull` 同步 18 张表；build / lint / 90 单测 / 21 E2E 全部通过 |

实验报告：[2026-12-16-search-indexes-and-explain.md](2026-12-16-search-indexes-and-explain.md)；脚本：[../../prisma/sql/phase5-search-indexes.sql](../../prisma/sql/phase5-search-indexes.sql)；校验：[../../prisma/sql/phase5-search-indexes-verify.sql](../../prisma/sql/phase5-search-indexes-verify.sql)

## 已完成（2026-12-22，phase6-order-stock）

| 变更 | 验证结果 |
|---|---|
| `product_info.stock`（`INT NOT NULL DEFAULT 0` + `CHECK (stock >= 0)`）与存量 44 商品回填 `100` | `phase6-order-stock-verify.sql` 通过，`update_at` 未误刷 |
| `order_detail_info.product_count` 改 `INT NOT NULL DEFAULT 1` + `CHECK (product_count > 0)` | 75 行历史明细全部合法转换 |
| `order_info.finish_at` / `cancel_at` 履约时间列 | `order_status_code` 生成列自动兼容 `0..5` |
| Prisma 模型同步与真实 MySQL 并发实测 | `db pull` 零偏差；build / lint / 110 单测 / 26 离线 E2E / 3 真实 MySQL 并发集成测试全部通过 |

设计：[../2026-12-21-order-design.md](../2026-12-21-order-design.md)；并发与隔离级别报告：[2026-12-21-order-concurrency-and-isolation.md](2026-12-21-order-concurrency-and-isolation.md)；脚本：[../../prisma/sql/phase6-order-stock.sql](../../prisma/sql/phase6-order-stock.sql)；校验：[../../prisma/sql/phase6-order-stock-verify.sql](../../prisma/sql/phase6-order-stock-verify.sql)

## 待完成概览

- ⏳ `post_reaction` 关联表与历史数据回填。
- ⏳ datetime 统一 UTC（历史数据转换需单独决策）。
- ⏳ `order_status` 第二阶段改 TINYINT（等旧后端/前端退役）。
- ⏸ `permission_info.parent_id` 改 NULL + 自引用外键。
- ⏸ 业务唯一约束评审。

## 跨文档实施顺序

后端按「重写」推进：新 Nest 直接实现目标设计，旧 Express 只作行为参照。因此需要前端配合的改动统一记录在 [前端联调待办](2026-12-10-frontend-integration.md)，联调阶段集中修改，不在模块开发期间顺手改前端。

1. ✅ 第一批（2026-12-10）：低风险 DDL，已完成并验证。
2. ✅ 第二批（2026-12-10）：时间字段/软删除/审计，已完成并验证。
3. ✅ 第三批（2026-12-14）：`user_info.password` 扩容至 `VARCHAR(255)`，随认证模块完成并验证。
4. ✅ 第四批（2026-12-14）：`product_classfication` 新增 `parent_id` / `sort` / 自引用外键，随商品模块完成并验证。
5. ✅ 第五批（2026-12-16）：`product_info` 与 `user_info` 模糊搜索、全文检索（ngram）与分页排序索引，含 10 万行 `EXPLAIN` 实测对比。
6. ✅ 第六批（2026-12-22）：`product_info.stock` 加列与存量回填 `100`、`order_detail_info.product_count` 改 INT、`order_info.finish_at/cancel_at`，随订单模块完成并实测防超卖/防死锁/防双回补。
7. ⏳ 需要业务决策：时区历史数据是否转换。
8. ⏳ 前端转换完成后：`permission_info.parent_id` 改 NULL + 外键、`order_status` 直接改 TINYINT、删除 `praise/hate` 旧列。
