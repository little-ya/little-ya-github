# 外键缺失修复方案（2026-12-10）

> **状态：🚧 部分完成**
> 最后更新：2026-12-10
> 关联脚本：[../../prisma/sql/phase1-safe.sql](../../prisma/sql/phase1-safe.sql)
> 数据库现状：[../database-schema.md](../database-schema.md)
> 相关：唯一约束（`permission_key`、`role_name`、`category_name` 等）另行评审，见[设计索引](README.md)

## 状态总览

| 项 | 状态 | 完成日期 | 说明 |
|---|---|---|---|
| `permission_info.parent_id` 索引 | ✅ 已完成 | 2026-12-10 | `phase1-safe.sql` |
| `permission_info.parent_id` 外键 | ⏸ 暂缓 | — | 根节点用 0，等旧后端退役后改 NULL 再加 |
| `forget_admin_password.admin_id` 外键 | ✅ 已完成 | 2026-12-10 | `phase1-safe.sql` |

## 执行记录

| 日期 | 内容 | 脚本 | 验证 |
|---|---|---|---|
| 2026-12-10 | `permission_info` 索引、`forget_admin_password` 外键 | `prisma/sql/phase1-safe.sql` | 索引与外键均已核对存在 |

## 1.1 permission_info.parent_id

**状态：🚧 索引已完成；外键 ⏸ 暂缓。**

现状：8 个根节点用 `parent_id = 0` 表示，库里不存在 `id = 0` 的行；`parent_id` 原先只有主键索引，没有自身索引和外键。旧后端 `buildTreeData(list, 0)` 和 PC 表单默认值都依赖 0 作为根标记。

直接加自引用外键会失败（0 找不到父行）。选项：

| 方案 | 做法 | 兼容性 | 结论 |
|---|---|---|---|
| A. 只加索引 | `CREATE INDEX idx_permission_parent ON permission_info (parent_id);` | 零影响 | **已完成（2026-12-10）** |
| B. 根节点改为 NULL 再加外键 | 列改为允许 NULL、8 行根节点置 NULL，再加 `FOREIGN KEY (parent_id) REFERENCES permission_info(id)` | 会破坏旧后端 `buildTreeData(..., 0)` 和前端默认值 | 等旧后端退役后再做 |
| C. 造一条 `id=0` 的哨兵根节点 | 插入 id=0 行后加外键 | 哨兵会出现在权限列表/树里，需要额外过滤 | 不推荐 |

已执行 SQL：

```sql
CREATE INDEX idx_permission_parent ON permission_info (parent_id);
```

新 Nest 的权限树建议用递归 CTE 或应用层按 `parent_id` 组装，根节点暂时继续用 0；旧后端下线后再评估方案 B。

## 1.2 forget_admin_password.admin_id

**状态：✅ 已完成（2026-12-10）。**

现状：表为空（0 行），`admin_id` 原先没有外键，已安全补充：

```sql
ALTER TABLE forget_admin_password
  ADD CONSTRAINT fk_forget_admin_password_admin
  FOREIGN KEY (admin_id) REFERENCES user_info (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;
```

InnoDB 自动为 `admin_id` 建索引。`random_temp` 的唯一性属于暂缓的唯一约束评审，本方案不处理。
