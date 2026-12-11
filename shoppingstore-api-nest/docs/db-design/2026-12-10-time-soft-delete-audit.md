# 时间字段、软删除与审计设计（2026-12-10）

> **状态：✅ 已完成（2026-12-10）**
> 最后更新：2026-12-10
> 关联脚本：[../../prisma/sql/phase2-time-audit.sql](../../prisma/sql/phase2-time-audit.sql)、[../../prisma/sql/phase2-verify.sql](../../prisma/sql/phase2-verify.sql)
> 数据库现状：[../database-schema.md](../database-schema.md)

## 状态总览

| 项 | 状态 | 说明 |
|---|---|---|
| `update_at` 数据库自动更新 | ✅ 已完成 | 17 张表 `update_at` + `forget_admin_password.update_time` 均已启用 ON UPDATE，实测刷新 |
| `deleted_at` 逻辑删除时间 | ✅ 已完成 | 保留 `is_del` 作为唯一事实来源 |
| 审计字段 `created_by` / `updated_by` / `deleted_by` | ✅ 已完成（列） | 列已建；由应用层从登录上下文写入，历史数据保持 NULL |
| `is_del` → `deleted_at` 触发器 | ✅ 已完成 | 18 张表共 36 个触发器，过渡行为已实测 |
| 历史 822 行 `deleted_at` 回填 | ✅ 已完成 | 822 行全部回填，无遗漏、无多余 |
| 首轮回填刷新的 `update_at` 恢复 | ✅ 已完成 | 822 行恢复到备份原值（572 行有原值、250 行恢复为 NULL），0 行残留迁移时间 |
| 执行后 Prisma 同步 | ✅ 已完成 | `pnpm prisma:pull` 已拉取 72 个新字段，模型已同步 |

## 执行记录

| 日期 | 内容 | 脚本 | 验证 |
|---|---|---|---|
| 2026-12-10 | 18 表加列 + ON UPDATE + 36 触发器 + 822 行回填 | `prisma/sql/phase2-time-audit.sql` | 72 列 / 18 个 ON UPDATE / 回填 0 遗漏 0 多余；触发器行为事务内实测；Prisma 同步后 build/lint/单测/e2e 通过 |
| 2026-12-10 | 恢复首轮回填刷新的 822 行 `update_at` | `prisma/sql/phase2-restore-update-at.sql` | 各表 `diff_rows` 全 0；复核 0 行仍为迁移时间，`update_at` 范围恢复到 2023-10 至 2025-01 |

## 1. 标准字段

18 张表统一为以下时间、软删除和审计字段（`forget_admin_password` 没有 `update_at`，现有列名是 `update_time`，本次只加 `ON UPDATE`，不重命名）：

| 字段 | 类型与默认值 | 维护方式 | 说明 |
|---|---|---|---|
| `create_at` | `DATETIME NOT NULL` | 应用写入（保持不变） | 创建时间；现状只有 `user_role_info` 允许 NULL，本次不调整 |
| `update_at` | `DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP` | **数据库自动** | 任意行更新时刷新；从未更新过的行保持 NULL |
| `is_del` | `TINYINT(1) NOT NULL DEFAULT 0` | 应用写入 | 逻辑删除标记，仍是唯一事实来源，保留以兼容旧后端 |
| `deleted_at` | `DATETIME NULL DEFAULT NULL` | 触发器同步 | 逻辑删除时间，`is_del=1` 时有值 |
| `created_by` | `INT NULL` | 应用写入 | 创建人 `user_info.id` |
| `updated_by` | `INT NULL` | 应用写入 | 最后修改人 `user_info.id` |
| `deleted_by` | `INT NULL` | 应用写入 | 删除人 `user_info.id` |

命名继续沿用现有的 `update_at`，不做重命名，避免旧后端 SQL、Prisma 和前端查询同步改造。

**审计字段的限制**：数据库无法知道“谁”在操作。`created_by/updated_by/deleted_by` 必须由应用从登录上下文写入；旧 Express 后端不写时为 `NULL`，新 Nest 代码上线后逐步填充。

## 2. 表结构变更模板

普通表（已有 `update_at`）：

```sql
ALTER TABLE <table>
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;
```

`forget_admin_password`（没有 `update_at`，沿用现有的 `update_time`）：

```sql
ALTER TABLE forget_admin_password
  MODIFY COLUMN update_time DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL COMMENT '逻辑删除时间' AFTER is_del,
  ADD COLUMN created_by INT NULL COMMENT '创建人 user_info.id' AFTER deleted_at,
  ADD COLUMN updated_by INT NULL COMMENT '最后修改人 user_info.id' AFTER created_by,
  ADD COLUMN deleted_by INT NULL COMMENT '删除人 user_info.id' AFTER updated_by;
```

不把 `update_time` 重命名为 `update_at`：改名需要同步旧 Express 后端、Prisma 和回填 SQL，收益只是命名统一，留到旧后端退役后再评估。

## 3. 触发器：is_del → deleted_at

旧后端只写 `is_del`，用触发器保证删除时间不丢。以下以 `product_info` 为例，其余 17 张表替换表名即可（共 36 个触发器）：

```sql
CREATE TRIGGER trg_product_info_deleted_bi
BEFORE INSERT ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 1, COALESCE(NEW.deleted_at, NOW()), NULL),
    NEW.deleted_by = IF(NEW.is_del = 1, NEW.deleted_by, NULL);

CREATE TRIGGER trg_product_info_deleted_bu
BEFORE UPDATE ON product_info FOR EACH ROW
SET NEW.deleted_at = IF(NEW.is_del = 0, NULL,
                        IF(OLD.is_del = 0, COALESCE(NEW.deleted_at, NOW()), NEW.deleted_at)),
    NEW.deleted_by = IF(NEW.is_del = 0, NULL, NEW.deleted_by);
```

单语句 `SET` 多列赋值不需要 `DELIMITER`，CLI 和图形客户端都能直接执行；实际脚本 [phase2-time-audit.sql](../../prisma/sql/phase2-time-audit.sql) 就是这组写法的 18 份复制。

规则：

- `is_del` 保持唯一事实来源，触发器只做单向同步，避免两边都可写产生歧义。
- 已删除的行再次更新（1→1）时保留原 `deleted_at`，不会被刷新。
- 恢复（`is_del=0`）时清空 `deleted_at` 和 `deleted_by`。
- `deleted_by` 触发器无法得知操作人，只能由应用写入；旧后端删除时保持 `NULL`。
- 触发器与 `ON UPDATE CURRENT_TIMESTAMP` 不冲突：触发器修改列后，`update_at` 在同一次更新中刷新（`forget_admin_password` 是 `update_time`）。

## 4. 历史数据回填

当前库里已有 **822 行** `is_del=1` 的记录，删除时间需要回填：

```sql
UPDATE <table>
SET deleted_at = COALESCE(update_at, create_at, NOW()),
    update_at = update_at
WHERE is_del = 1 AND deleted_at IS NULL;
```

`update_at = update_at` 是必要的自赋值：不写这一句，行更新会触发 `ON UPDATE CURRENT_TIMESTAMP`，把 822 行历史最后修改时间刷成迁移时刻。

`forget_admin_password` 没有 `update_at`，如果对 18 张表统一跑上面的语句会报列不存在；该表回填改用 `COALESCE(update_time, create_at, NOW())` 并同样加 `update_time = update_time`，或直接跳过（当前 0 行）。

- 优先取 `update_at`（旧代码删除时多数会写；`forget_admin_password` 用 `update_time`），其次 `create_at`，最后用 `NOW()` 兜底。
- 审计字段无法从历史数据推断，保持 `NULL`，从新代码上线后开始记录。
- 分布（`is_del=1` 行数）：`role_permission_info` 473、`shopping_car` 89、`order_detail_info` 74、`order_info` 71、`photo_info` 43、`product_info` 29、`user_address` 10、`product_classfication` 8、`permission_info`/`user_info` 各 5、`post_info`/`post_img_info`/`role_info` 各 4、`product_comment` 2、`user_role_info` 1；`category_info`/`comment_info`/`forget_admin_password` 为 0。

## 5. 落地顺序与兼容性

1. 用 root 或迁移账号执行第 2 节 ALTER（只加列、修改列属性，向后兼容）。
2. 执行第 3 节触发器（先建触发器，再回填，避免两者之间旧代码删除漏写 `deleted_at`）。
3. 执行第 4 节回填。
4. 验证：`SHOW CREATE TABLE` 确认 `ON UPDATE`；更新一行确认 `update_at` 自动刷新（`forget_admin_password` 验证 `update_time`）；把一行 `is_del` 改为 1 确认 `deleted_at` 写入，再恢复；确认历史删除行的 `update_at` 未被刷新。
5. `pnpm prisma:pull && pnpm prisma:generate` 同步 Prisma 模型。
6. Nest 代码在增删改时写入 `created_by/updated_by/deleted_by`。

兼容性：

- 旧 Express 后端不需要改代码，继续只写 `is_del`，由触发器补 `deleted_at`。
- 旧代码未显式写 `update_at` 的更新（如购物车删除），从此由数据库自动补。
- 新增列对现有查询透明；旧代码若使用 `SELECT *`，多出的列不影响按列名映射。
- 除 `deleted_at` 回填外，不修改任何业务数据；回填用 `update_at = update_at` 抑制自动刷新。2026-12-10 首轮执行版本漏了这句，822 行 `update_at` 被刷成迁移时间，已用 [phase2-restore-update-at.sql](../../prisma/sql/phase2-restore-update-at.sql) 从执行前备份恢复，复核 0 行残留。

## 6. 回滚

```sql
DROP TRIGGER IF EXISTS trg_<table>_deleted_bi;
DROP TRIGGER IF EXISTS trg_<table>_deleted_bu;

ALTER TABLE <table>
  DROP COLUMN deleted_by,
  DROP COLUMN updated_by,
  DROP COLUMN created_by,
  DROP COLUMN deleted_at,
  MODIFY COLUMN update_at DATETIME NULL DEFAULT NULL;
```

`forget_admin_password` 额外把 `update_time` 改回 `MODIFY COLUMN update_time DATETIME NULL DEFAULT NULL`。回填只写新增列，回滚后业务数据不受影响。

## 7. 可选加固

- 一致性约束（MySQL 8.0.16+）：`CHECK ((is_del = 1 AND deleted_at IS NOT NULL) OR (is_del = 0 AND deleted_at IS NULL))`，作为触发器之外的兜底。
- 若经常按删除状态过滤，可评估 `(is_del, deleted_at)` 组合索引；单列 `is_del` 区分度低，不建议单独建索引。
