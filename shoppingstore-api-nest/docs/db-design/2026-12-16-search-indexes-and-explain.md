# 模糊搜索列索引设计与 10 万行 EXPLAIN 对比实验（2026-12-16）

> **状态：✅ 已完成**
> 最后更新：2026-12-16
> 关联脚本：[../../prisma/sql/phase5-search-indexes.sql](../../prisma/sql/phase5-search-indexes.sql)、[../../prisma/sql/phase5-search-indexes-verify.sql](../../prisma/sql/phase5-search-indexes-verify.sql)
> 实验脚本：[../tools/bench-product-indexes.sql](../tools/bench-product-indexes.sql)
> 数据库现状：[../database-schema.md](../database-schema.md)

## 状态总览

| 项 | 状态 | 完成日期 | 说明 |
|---|---|---|---|
| 全库模糊搜索列盘点与索引选型 | ✅ 已完成 | 2026-12-16 | 覆盖 18 张表及 PC / APP 查询场景 |
| 10 万行隔离压测与 `EXPLAIN` 对比 | ✅ 已完成 | 2026-12-16 | 临时库 `shopping_store_bench` 实测并自动清理 |
| Phase 5：`product_info` 4 个索引 + `user_info` 2 个索引 | ✅ 已完成 | 2026-12-16 | 已在 `shopping_store` 执行校验并 `prisma db pull` 同步 |
| `ProductRepository.findPage` 全文检索升级 | ✅ 已完成 | 2026-12-16 | `keyword` / `product_name` ≥ 2 字走 `FULLTEXT(ngram)` + 精确 `LIKE` 复核，1 字与停用词自动回退 `LIKE` |

## 执行记录

| 日期 | 内容 | 脚本 | 验证 |
|---|---|---|---|
| 2026-12-16 | 10 万行隔离压测（MySQL 26.10.0，`ngram_token_size = 2`） | `docs/tools/bench-product-indexes.sql` | 5 组查询加索引前后 `EXPLAIN` / `EXPLAIN ANALYZE` 实测完成，临时库已清理 |
| 2026-12-16 | Phase 5 搜索与筛选索引迁移 | `prisma/sql/phase5-search-indexes.sql` + `phase5-search-indexes-verify.sql` | 6 个索引校验全通过，`prisma db pull` 同步 18 张表 |
| 2026-12-16 | `ProductRepository.findPage` 升级为 `FULLTEXT ngram` 预筛 + 统一字面 `LIKE` 与快照事务 | `src/product/utils/ngram-search.ts`、`src/product/repositories/product.repository.ts` | 实库 MySQL 验证通过（含并发限价、Unicode `xı`/`wın`、字面 `%`/`_` 与 MySQL 1191 降级）；build / lint / 单测 / E2E 全部通过 |

---

## 1. 全库模糊搜索列盘点与索引决策

对照 `shoppingstore-pc`、`shoppingstore-app` 与当前 Nest 后端真实查询语句，全库涉及模糊搜索或高频筛选的列评估如下：

| # | 表名 | 文本 / 筛选列 | 现状与定位 | 决策 |
|---|---|---|---|---|
| 1 | `product_info` | `product_name`、`product_detail`、`product_size`、`classfication_id`、`product_price`、`create_at`、`is_del` | 核心高频搜索与列表表（商品列表、价格区间、关键词搜索） | **本轮落地 4 个索引**：`idx_product_info_del_cls_price`、`idx_product_info_del_create_at`、`idx_product_info_name`、`ft_product_info_search (ngram)` |
| 2 | `user_info` | `account`、`telephone`、`is_del`（另有 `nick_name`、`email`） | 高频认证与后台用户搜索表（登录查 `account + is_del`，后台搜账号与手机号） | **本轮落地 2 个索引**：`idx_user_info_account_del (account, is_del)`、`idx_user_info_telephone (telephone)` |
| 3 | `product_comment` | `comment` | 商品评价表（当前 5 行，模块尚未迁移） | **暂缓**：待评价模块迁移后按数据规模评估 `FULLTEXT (comment) WITH PARSER ngram` |
| 4 | `post_info` | `post_content`（`LONGTEXT`） | 社区贴文表（模块尚未迁移，已有 `category_id`、`user_id` 索引） | **暂缓**：待社区模块迁移时按实际检索需求评估 `FULLTEXT (post_content) WITH PARSER ngram` |
| 5 | `comment_info` | `comment_text`（`LONGTEXT`） | 社区评论表（模块尚未迁移，已有 `post_id`、`user_id` 索引） | **暂缓**：以按 `post_id` 拉取评论列表为主，暂无全文检索需求 |
| 6 | `product_classfication` | `product_type` | 商品分类小表（当前 15 行，已有 `idx_product_classfication_parent`） | **不建全文索引**：小表全表扫描 < 1ms，全文索引收益极低 |
| 7 | `category_info` | `category_name` | 社区分类极小配置表（当前 7 行） | **无需建索引**：MySQL 优化器对极小表直接走全表扫描 |
| 8 | `role_info` | `role_name` | 角色极小配置表（当前 8 行） | **无需建索引**：极小表全表扫描更快 |
| 9 | `permission_info` | `permission_name`、`permission_key`、`route_path` | RBAC 权限树配置小表（已有 `idx_permission_parent`） | **无需模糊索引**：启动/鉴权按全量树加载，无用户输入模糊搜索 |
| 10 | `order_info` | `order_no`、`order_status`、`order_status_code` | 订单主表（已有唯一索引 `uk_order_info_order_no` 及 `idx_order_info_status_code`、`user_id`、`address_id`） | **无需模糊索引**：订单按精确订单号、状态码与用户查询，现有索引已覆盖 |
| 11 | `user_address` | `receiver_name`、`receiver_phone`、`province`、`city`、`area`、`address_detail` | 用户收货地址表（已有 `user_id` 及省/市/区/详情索引） | **无需新增索引**：按 `user_id` 维度拉取当前用户地址，单用户行数极少 |
| 12 | `order_detail_info` | `product_count`（历史 VARCHAR） | 订单明细表（已有 `order_id`、`product_id` 索引） | **无需模糊索引**：纯订单-商品明细关联，无文本模糊搜索 |
| 13 | `shopping_car` | —（纯 ID / 数量列） | 购物车表（已有 `user_id`、`product_id` 索引） | **无需模糊索引**：无文本搜索列 |
| 14 | `photo_info` | `img_url` | 商品图片表（已有 `product_id` 索引） | **无需模糊索引**：按 `product_id` 关联查询，不按 URL 模糊检索 |
| 15 | `post_img_info` | `img_url` | 贴文图片表（已有 `post_id` 索引） | **无需模糊索引**：按 `post_id` 关联查询，不按 URL 模糊检索 |
| 16 | `user_role_info` | —（纯外键 ID） | 用户-角色关联表（已有 `user_id`、`role_id` 索引） | **无需模糊索引**：无文本搜索列 |
| 17 | `role_permission_info` | —（纯外键 ID） | 角色-权限关联表（已有 `role_id`、`permission_id` 索引） | **无需模糊索引**：无文本搜索列 |
| 18 | `forget_admin_password` | `random_temp` | 管理员找回密码临时凭证表（已有 `fk_forget_admin_password_admin`） | **无需模糊索引**：一次性凭证按精确比对，禁止模糊匹配 |

---

## 2. Phase 5 落地 DDL 与回滚

### 新增索引（[phase5-search-indexes.sql](../../prisma/sql/phase5-search-indexes.sql)）

```sql
ALTER TABLE product_info
  ADD KEY idx_product_info_del_cls_price (is_del, classfication_id, product_price),
  ADD KEY idx_product_info_del_create_at (is_del, create_at, id),
  ADD KEY idx_product_info_name (product_name),
  ADD FULLTEXT KEY ft_product_info_search (product_name, product_detail, product_size) WITH PARSER ngram;

ALTER TABLE user_info
  ADD KEY idx_user_info_account_del (account, is_del),
  ADD KEY idx_user_info_telephone (telephone);
```

- 纯新增索引，不改写任何行数据，不会触发 Phase 2 的 `update_at` 自动刷新。
- **回滚顺序（重要）**：
  - 5 个 B+Tree 索引可直接执行 `ALTER TABLE ... DROP INDEX ...` 删除，不影响业务数据与查询正确性。
  - `ft_product_info_search` 已被 `ProductRepository.findPage` 显式引用，**正式回滚必须先回滚应用代码（不再发起 `MATCH ... AGAINST`），再执行 `ALTER TABLE product_info DROP INDEX ft_product_info_search`**；同时应用层已针对 MySQL 错误 `1191`（缺失全文索引）内置告警与自动降级 `LIKE` 兜底，防止运维误删索引导致接口直接 500。
- **Prisma 与校验注意**：`prisma db pull` 会将 `ft_product_info_search` 拉取为 `@@fulltext([product_name, product_detail, product_size])`，但不会在 `schema.prisma` 中体现 MySQL 专属的 `WITH PARSER ngram` 子句；重建库时必须执行 `prisma/sql/phase5-search-indexes.sql`，并通过 `prisma/sql/phase5-search-indexes-verify.sql` 的 2 字词中探针核对解析器确为 `ngram`（防止普通 `FULLTEXT` 索引混过检查）。

---

## 3. 10 万行慢查询与 `EXPLAIN ANALYZE` 实测对比

### 实验环境与数据集
- **数据库**：本机 MySQL `26.10.0`（InnoDB，默认 `ngram_token_size = 2`，`innodb_ft_min_token_size = 3`）
- **隔离方式**：独立临时库 `shopping_store_bench`（末尾自动 `DROP DATABASE`，零污染 `shopping_store`）
- **样本规模**：`product_info` 共 **100,000 行**（其中 95,000 行有效、5,000 行软删；8 个分类均匀分布；200 行含稀有关键词「旗舰手机」与「卫星通信」，选择率 0.2%）
- **样本说明**：因造数规则 `n MOD 500 = 0` 同时满足 `n MOD 20 = 0`，200 条稀有记录均落在 `is_del = 1` 中，使 Q1/Q2/Q3 在加索引前必须扫描全部 100,000 行（最坏全扫场景），加索引后 Q2/Q3 精确扫描 200 条索引项并在回表过滤 `is_del = 0` 后返回 0 行——完整暴露索引扫描行数与最坏扫描耗时。

### 核心对比结果

| 场景 | 查询语句（简写） | 加索引前计划 / 扫描行 / 耗时 | 加索引后计划 / 扫描行 / 耗时 | 变化倍数 |
|---|---|---|---|---|
| **Q1** 双端模糊（反例） | `WHERE is_del=0 AND product_name LIKE '%旗舰手机%' LIMIT 20` | `Table scan` / 100,000 行 / **15.6 ms** | `Index lookup(idx_product_info_del_cls_price, is_del=0)` / 95,000 次回表 / **73.3 ms** | **变慢 4.7×**（见下方分析） |
| **Q2** 前缀模糊 | `WHERE is_del=0 AND product_name LIKE '旗舰手机%' LIMIT 20` | `Table scan` / 100,000 行 / **12.4 ms** | `Index range scan(idx_product_info_name)` / 200 行 / **0.21 ms** | **提速 59×** |
| **Q3** 多列关键词 | Before: `OR LIKE '%卫星通信%'`；After: `MATCH(...) AGAINST('+卫星通信' IN BOOLEAN MODE)` | `Table scan` / 100,000 行 / **28.6 ms** | `Full-text index search(ft_product_info_search)` / 200 行 / **0.204 ms** | **提速 140×** |
| **Q4** 分类+价格区间+排序 | `WHERE is_del=0 AND classfication_id=8 AND product_price BETWEEN 100 AND 500 ORDER BY product_price ASC, id DESC LIMIT 10` | `Index lookup(classfication_id)` / 12,500 行回表 + Sort / **6.07 ms** | `Index range scan(idx_product_info_del_cls_price)` / 400 行 + 400 行 Sort / **0.474 ms** | **提速 12.8×** |
| **Q5** 最新商品排序分页 | `WHERE is_del=0 ORDER BY create_at DESC, id DESC LIMIT 10` | `Table scan` / 100,000 行 + 95,000 行 Sort / **19.0 ms** | `Index lookup(idx_product_info_del_create_at, reverse)` / **10 行，无 Sort** / **0.025 ms** | **提速 760×** |

### 关键执行计划摘录（`EXPLAIN ANALYZE` 原文节选）

```text
-- Q3 Before（多列 OR LIKE 双端模糊：全表扫描 10 万行，28.6 ms）
-> Limit: 20 row(s)  (cost=10186 rows=20) (actual time=28.6..28.6 rows=0 loops=1)
    -> Filter: ((product_info.is_del = 0) and ((product_info.product_name like '%卫星通信%') or ...))
        -> Table scan on product_info  (cost=10186 rows=99058) (actual time=0.0065..12.6 rows=100000 loops=1)

-- Q3 After（ngram 全文索引：精准命中 200 行，0.204 ms，提速 140 倍）
-> Limit: 20 row(s)  (cost=0.3 rows=0.5) (actual time=0.204..0.204 rows=0 loops=1)
    -> Filter: ((product_info.is_del = 0) and (match product_info.product_name,product_info.product_detail,product_info.product_size against ('+卫星通信' in boolean mode)))
        -> Full-text index search on product_info using ft_product_info_search (product_name = '+卫星通信') (actual time=0.0212..0.199 rows=200 loops=1)

-- Q5 Before（按 create_at DESC 分页：全表扫描 + 9.5 万行排序，19.0 ms）
-> Limit: 10 row(s)  (cost=10186 rows=10) (actual time=19..19 rows=10 loops=1)
    -> Sort: product_info.create_at DESC, product_info.id DESC, limit input to 10 row(s) per chunk
        -> Table scan on product_info (actual time=0.00475..9.44 rows=100000 loops=1)

-- Q5 After（倒序索引扫描：只读 10 行且完全消除 Sort，0.025 ms，提速 760 倍）
-> Limit: 10 row(s)  (cost=5787 rows=10) (actual time=0.024..0.025 rows=10 loops=1)
    -> Index lookup on product_info using idx_product_info_del_create_at (is_del = 0) (reverse) (actual time=0.0237..0.0245 rows=10 loops=1)
```

---

## 4. 实验中观察到的 3 个工程结论

1. **双端 `LIKE '%...%'` 不仅吃不到 B+Tree，还可能被低区分度前导列索引拖慢（Q1 实测 15.6 ms → 73.3 ms）**：
   - 当存在以低区分度列 `is_del` 为前导的联合索引且没有其他可下推条件时，优化器可能误选 `idx_product_info_del_cls_price (is_del = 0)` 做 95,000 次随机回表，反而比顺序全表扫描慢 4.7 倍。
   - **对策（已落地）**：`ProductRepository.findPage` 已通过 [ngram-search.ts](../../src/product/utils/ngram-search.ts) 仅对纯 ASCII 字母数字与 BMP 汉字词段提取可索引 2-gram，命中时用单条窗口函数查询 `SELECT p.id, COUNT(*) OVER() AS total ...` 走 `ft_product_info_search` 缩小候选集（一次 FTS 扫描同时获取 `total` 与分页 ID，消除 InnoDB FULLTEXT 不走 MVCC 导致的并发 `total=1, items=[]` 竞态），并统一叠加字面精确 `LIKE ... ESCAPE '\\'`（`FULLTEXT` 与回退路径一致转义 `%`/`_`/`\`）；当词段长度 < 2、全部 2-gram 落入 InnoDB 默认停用词（如 `mac`、`win`、`air`、`in`）或包含非 ASCII 拉丁/特殊 Unicode 字符（如无点 `ı`、重音 `é`、`½`）时自动回退精确 `LIKE`；随后在同一 `REPEATABLE READ` 事务内按主键 B+Tree 快照水合当前页行，避免并发调价或改名导致筛选条件与返回字段失配。
2. **前缀搜索与排序分页收益巨大（Q2 提速 59×、Q5 提速 760×）**：
   - `LIKE '前缀%'` 直接走 `idx_product_info_name` 范围扫描；
   - `idx_product_info_del_create_at (is_del, create_at, id)` 让 `ORDER BY create_at DESC, id DESC LIMIT 10` 直接倒序扫 10 条返回，彻底消灭排序开销。
3. **混合排序方向仍会触发局部 Sort（Q4）**：
   - Q4 的 `ORDER BY product_price ASC, id DESC` 存在升降序混合，虽已通过 `idx_product_info_del_cls_price` 把候选行从 12,500 压到 400 行（提速 12.8×），但仍需对 400 行做内存排序；若业务允许改为同向排序（`product_price ASC, id ASC` 或 `DESC, DESC`），可进一步消除排序节点。
