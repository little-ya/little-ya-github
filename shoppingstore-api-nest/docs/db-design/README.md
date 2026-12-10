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
| 2026-12-10 | [时间字段、软删除与审计](2026-12-10-time-soft-delete-audit.md) | `update_at` 自动更新、`deleted_at`、审计字段 | ⏳ 待实施 | — |
| 2026-12-10 | [外键缺失](2026-12-10-foreign-keys.md) | `permission_info`、`forget_admin_password` | 🚧 部分完成 | `prisma/sql/phase1-safe.sql` |
| 2026-12-10 | [其他结构问题](2026-12-10-structure-fixes.md) | 库存、订单号、状态类型、数量、履约时间、点赞表、时区 | 🚧 部分完成 | `prisma/sql/phase1-safe.sql` |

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

## 待完成概览

- ⏳ 时间字段、软删除、审计字段与 822 行 `deleted_at` 回填。
- ⏳ 商品库存 `stock` 与下单原子扣减。
- ⏳ `product_count` 改 INT（需订单联调）。
- ⏳ `post_reaction` 关联表与历史数据回填。
- ⏳ datetime 统一 UTC（历史数据转换需单独决策）。
- ⏳ `order_status` 第二阶段改 TINYINT（等旧后端/前端退役）。
- ⏸ `permission_info.parent_id` 改 NULL + 自引用外键。
- ⏸ 业务唯一约束评审。

## 跨文档实施顺序

1. ✅ 第一批（2026-12-10）：低风险 DDL，已完成并验证。
2. ⏳ 需要联调：`product_count` 改 INT、`stock` 加列与下单扣减。
3. ⏳ 需要业务决策：`stock` 初始值、`order_no` 对外暴露与旧接口兼容、时区历史数据是否转换。
4. ⏸ 旧后端退役后再做：`permission_info.parent_id` 改 NULL + 外键、`order_status` 直接改 TINYINT、删除 `praise/hate` 旧列。
5. ⏳ 时间字段/软删除/审计：方案已定，待排期执行。
