# 数据库恢复说明

原始旧库备份位于：

```
~/Desktop/studyRecord/shopping/shopping_store.sql
```

这是从 MySQL 5.7.43 导出的 Phase 1 之前的备份，包含 18 张表的结构和数据。

## 恢复步骤

以下命令在 `shoppingstore-api-nest/` 下执行，默认连接本机 MySQL socket。先停止 Express、Nest 和后台任务对目标库的写入。若当前实例已有 `shopping_store`，请在独立 MySQL 实例中演练恢复；旧备份包含 `DROP TABLE IF EXISTS`。

### 1. 建空库并导入旧备份

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p \
  -e 'CREATE DATABASE shopping_store DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;' &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < "$HOME/Desktop/studyRecord/shopping/shopping_store.sql"
```

### 2. 保存迁移前备份

在停写状态下创建私有备份。每次执行都会创建一个新目录。只有 `mysqldump` 成功后才会生成最终 `.sql` 文件。备份含用户数据和密码哈希，仓库已忽略 `backups/`。

```bash
(
  set -eu
  umask 077
  mkdir -p ./backups
  phase1_backup_dir=$(mktemp -d ./backups/phase1.XXXXXXXX)
  mysqldump --protocol=SOCKET -u root -p --single-transaction --set-gtid-purged=OFF --triggers shopping_store \
    > "$phase1_backup_dir/shopping_store.sql.part"
  mv "$phase1_backup_dir/shopping_store.sql.part" "$phase1_backup_dir/shopping_store.sql"
  printf '%s\n' "$phase1_backup_dir/shopping_store.sql"
)
```

### 3. 应用 Phase 1 并校验结构

从第 1 步的旧备份恢复后，执行 [Phase 1 脚本](../prisma/sql/phase1-safe.sql)。使用 `root` 或具备所需表、索引、外键和触发器权限的迁移账号。脚本先检查历史状态值、孤儿 `admin_id` 和已存在的 Phase 1 对象，有异常时退出。恢复**已经应用完整 Phase 1** 的备份时，跳过迁移命令，执行下面的结构校验，再执行第 4 步。来源不明或部分应用的库按「中断处理」排查。

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase1-safe.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase1-verify.sql
```

校验成功时应显示 5 个新增列、4 个索引、1 个外键、1 个 `BEFORE INSERT` 触发器，以及 0 条异常订单。另核对数据量与所用备份一致。原始旧备份应有 18 张表、44 个商品、220 个用户、72 个订单。

### 4. 应用 Phase 2 并校验

Prisma 模型已包含 Phase 2 的 72 个新字段；缺少这一步时，Prisma 默认查询会因列不存在失败。

在停写状态下保存迁移前快照。每次导出使用独立的私有目录，成功后才发布 `.sql` 文件。确认导出成功并记录输出路径，再执行迁移。

```bash
(
  set -eu
  umask 077
  mkdir -p ./backups
  phase2_backup_dir=$(mktemp -d ./backups/phase2.XXXXXXXX)
  phase2_snapshot="$phase2_backup_dir/shopping_store.sql"
  trap 'rm -f "$phase2_snapshot.part"' EXIT
  mysqldump --protocol=SOCKET -u root -p --single-transaction --set-gtid-purged=OFF \
    --routines --triggers shopping_store > "$phase2_snapshot.part" &&
  mv "$phase2_snapshot.part" "$phase2_snapshot" &&
  printf '%s\n' "$phase2_snapshot"
)
```

迁移先检查 18 张目标基表及其必需列。预检查报错时，确认目标表结构后再重试。

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase2-time-audit.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase2-verify.sql
```

校验脚本必须用 `root` 或具备 `TRIGGER` 权限的迁移账号：应用账号读不到 `information_schema.TRIGGERS`，会把 36 个触发器误报为 0。成功时应显示 72 个新增列、18 个 `ON UPDATE` 列、36 个触发器，且 `missing_deleted_at = 0`、`unexpected_deleted_at = 0`。

- **首次从原始旧备份迁移**：除上述强断言外，人工核对输出中的 `audit_filled_rows = 0`（确认历史数据未填入猜测审计人）。
- **从已产生 NestJS 业务数据的备份恢复**：新接口已写入 `created_by` / `updated_by` / `deleted_by`，此时 `audit_filled_rows > 0` 属正常现象；校验脚本仅将其输出供核对，不会误报失败。

从已应用 Phase 2 的备份恢复时跳过迁移命令，只执行 `phase2-verify.sql`。备份会带入触发器的 `DEFINER`，目标实例需要存在该账号；否则由管理员用迁移账号在该实例重建 36 个触发器。

### 5. 应用 Phase 3（认证密码列扩容）并校验

Prisma 模型中 `user_info.password` 为 `VARCHAR(255)`，用于容纳 60 字符 bcrypt 哈希；缺少这一步会导致注册或历史账号登录惰性升级写入失败。

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase3-auth-password.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase3-auth-password-verify.sql
```

校验成功时应显示 `password_col_ok = 1`、`total_users > 0`、`empty_passwords = 0`。

### 6. 应用 Phase 4（商品分类树）并校验

Prisma 模型中 `product_classfication` 包含 `parent_id`（可空自引用外键与索引）与 `sort` 字段，用于多级商品分类树查询与排序；缺少这一步会导致商品分类与商品列表接口报错。

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase4-product-classification-tree.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase4-product-classification-tree-verify.sql
```

校验成功时应显示 `parent_col_ok = 1`、`sort_col_ok = 1`、`parent_idx_ok = 1`、`parent_fk_ok = 1` 与 `total_rows > 0`，并输出有效行数与非空 `parent_id` 行数供核对。

### 7. 应用 Phase 5（搜索与高频筛选索引）并校验

为 `product_info`（`idx_product_info_del_cls_price`、`idx_product_info_del_create_at`、`idx_product_info_name`、`ft_product_info_search` ngram 全文索引）与 `user_info`（`idx_user_info_account_del`、`idx_user_info_telephone`）补充查询索引。

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase5-search-indexes.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase5-search-indexes-verify.sql
```

校验成功时应显示 `product_btree_ok = 3`、`product_fulltext_ok = 1`、`ngram_token_size = 2`、`ngram_probe_ok = 1`、`user_btree_ok = 2` 且业务表行数均 > 0（其中 `ngram_probe_ok` 用 2 字中文子串探针核对解析器确为 `WITH PARSER ngram`，避免普通全文索引漏检）。回滚 `ft_product_info_search` 时须先回滚应用代码再删索引。

### 8. 应用 Phase 6（订单库存、数量整型、履约时间与扣减标记）并校验

为 `product_info` 新增 `stock` 列（`INT NOT NULL DEFAULT 0` + `CHECK (stock >= 0)`，存量商品一次性回填为 `100` 且保留历史 `update_at`），将 `order_detail_info.product_count` 改为 `INT NOT NULL DEFAULT 1` + `CHECK (product_count > 0)` 并增加 `product_price >= 0` 约束，为 `order_info` 新增 `finish_at` / `cancel_at`、`stock_deducted`（`TINYINT(1) NOT NULL DEFAULT 0`，区分历史未扣库存订单与新下单已扣库存订单，避免取消/退货旧订单凭空增加库存）与 `order_total_amount >= 0` 约束（不修改 `order_status` 列以避免触发生成列依赖错误 3108）。

- **从 Phase 5 全新升级（未应用过 Phase 6）**：

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase6-order-stock.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase6-order-stock-verify.sql
```

- **已应用早期 Phase 6 的库增量补齐 `stock_deducted` 与非负金额约束**（预检查会自动核对存量订单来源：历史 `created_by IS NULL` 且 `SO`+12 位数字旧单保持 `0`，早期 Phase 6 `created_by = user_id` 且 `SO`+32 位 hex 新单自动回填 `1` 并保护 `update_at`；若发现来源无法确证的订单则直接中止阻止升级）：

```bash
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase6-order-stock-patch.sql &&
mysql --protocol=SOCKET --batch --skip-force -u root -p shopping_store \
  < prisma/sql/phase6-order-stock-verify.sql
```

校验成功时应显示 `stock_col_ok = 1`、`stock_chk_ok = 1`、`count_col_ok = 1`、`count_chk_ok = 1`、`detail_price_chk_ok = 1`、`finish_at_ok = 1`、`cancel_at_ok = 1`、`stock_deducted_ok = 1`、`order_amount_chk_ok = 1`、`negative_stock_rows = 0`、`non_positive_count_rows = 0`、`negative_order_total_rows = 0`、`negative_detail_price_rows = 0` 且三张业务表行数均 > 0，并输出按状态与 `stock_deducted` 分组的订单分布供核对。

### 区分「首次迁移校验」与「含业务数据的备份恢复校验」

| 场景 | 适用脚本与预期 |
|---|---|
| 首次从原始 `shopping_store.sql` 逐阶段迁移 | 依次执行 Phase 1–6 迁移与校验脚本；在 Phase 1 阶段订单状态均为 `0–3`，在 Phase 2 阶段核对 `audit_filled_rows = 0`，在 Phase 6 阶段存量商品库存均为 `100` 且历史订单 `stock_deducted = 0`。 |
| 恢复已含 Phase 6 数据与 NestJS 业务写入的备份 | 跳过迁移 DDL，仅按需重跑各阶段 `*-verify.sql`：`phase1-verify.sql` 兼容 `0–5` 状态码；`phase2-verify.sql` 校验列/触发器/软删一致性并输出 `audit_filled_rows`（`> 0` 正常）；`phase6-order-stock-verify.sql` 允许 `stock_deducted` 同时存在 `0`（历史）与 `1`（新单）。 |

### 9. 验证触发器和应用访问

已迁移的备份会带入触发器的 `DEFINER`。导入前核对该账号在目标实例存在，并对 `order_info` 持有 `TRIGGER`、`SELECT` 和 `UPDATE` 权限。若需要更换定义者，由管理员在私有备份副本中调整该触发器的定义，再从空库完整导入。若导入已经完成但触发器无法执行，保持停写，由目标实例长期保留的账号按迁移脚本第 5.2 步重建触发器。

在停写的恢复目标上确认 `order_info` 的插入触发器只产生可回滚的数据库写入。用应用账号运行两笔省略 `order_no` 的插入验证：

```bash
mysql --protocol=TCP -h 127.0.0.1 --batch --skip-force -u nest_app -p shopping_store \
  < prisma/sql/phase1-verify-order-insert.sql
```

按 `.env` 中的实际回环地址、端口和账号连接。脚本需要一组未软删除的用户和地址，预期产生 2 个有效且不同的订单号。订单写入会回滚，自增编号仍可能推进。若恢复库没有可用地址，先在隔离副本准备测试用户和地址，按同样的触发器定义和权限完成验证。最后用 `nest_app` 做一次 Prisma 订单只读查询；结构校验、下单验证和读取通过后恢复应用写入。

## 中断处理和回滚

MySQL 每条结构变更单独提交。脚本中止后保持停写，保留报错和迁移前备份。用 `SHOW CREATE TABLE` 检查 `permission_info`、`forget_admin_password`、`order_info`，用 `SHOW TRIGGERS FROM shopping_store` 检查触发器。按实际对象定位 [脚本](../prisma/sql/phase1-safe.sql) 中第一个未完成的步骤：

- 如果预检查因状态值或孤儿记录中止，先确认数据应如何修正。全部 Phase 1 对象仍不存在时，可重跑整份脚本。
- 如果已有部分对象，修正报错后只续跑未完成的语句。`order_no` 列可空且触发器缺失时，从建触发器开始。触发器已经存在时，核对定义后可重跑第 5.3 步回填，它只更新空订单号。确认触发器和回填均已完成，再加非空约束与唯一索引。
- 如果需要撤销，优先把已保存的迁移前备份恢复到独立空库再验证。原地回滚只执行文件末尾对实际存在对象的逆操作。删除订单号和履约时间列也会删除其中的数据；已有新业务写入时先保护这些数据。回滚后的旧结构应搭配迁移前的 Prisma schema。
- Phase 2 中途失败时保持停写：脚本每条 DDL 自动提交，重跑会卡在已存在的列。先用 `SHOW CREATE TABLE` 确认每张表已有什么，再按备份恢复到独立库重来，或从第一张缺列的表继续执行并跳过已有对象。`phase2-verify.sql` 会指出结构或回填缺哪一块。
- Phase 2 回填只写 `deleted_at`，并用 `update_at = update_at` 抑制 `ON UPDATE`；确认历史删除行的 `update_at` 未被刷新后再恢复写入。

续跑后重新执行第 3、4、5、6、7、8 步的结构校验与第 9 步的应用验证。

## MySQL 5.7 导出文件的兼容性

`int(11)` 的显示宽度在 MySQL 8.0.19 起被弃用；若目标版本报错，在受保护的备份副本中调整对应字段定义，保留 `tinyint(1)`。`utf8mb4_general_ci` 在 MySQL 8.0 及以上仍可用。导入失败时根据第一次报错定位权限、字符集或 SQL 兼容性，修正后在空库中重新导入。

恢复后的当前结构和关系见 [数据库结构](./database-schema.md)，设计与执行记录见 [数据库变更索引](./db-design/README.md)。
