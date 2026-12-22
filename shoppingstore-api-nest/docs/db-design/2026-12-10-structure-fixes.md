# 其他结构问题修复方案（2026-12-10）

> **状态：🚧 部分完成**
> 最后更新：2026-12-22
> 关联脚本：[../../prisma/sql/phase1-safe.sql](../../prisma/sql/phase1-safe.sql)、[../../prisma/sql/phase6-order-stock.sql](../../prisma/sql/phase6-order-stock.sql)
> 数据库现状：[../database-schema.md](../database-schema.md)

## 状态总览

| 项 | 状态 | 完成日期 | 说明 |
|---|---|---|---|
| 2.1 `product_info.stock` | ✅ 已完成 | 2026-12-22 | `INT NOT NULL DEFAULT 0` + `CHECK (stock >= 0)`，存量 44 商品回填 100 |
| 2.2 `order_info.order_no` | ✅ 已完成 | 2026-12-10 | 列 + 回填 + 唯一索引 + 触发器 |
| 2.3 `order_status_code` 第一阶段 | ✅ 已完成 | 2026-12-10 | 生成列 + 索引（兼容 0..5） |
| 2.3 `order_status` 改 TINYINT（第二阶段） | ⏳ 待实施 | — | 等旧后端/前端退役 |
| 2.4 `product_count` 改 INT | ✅ 已完成 | 2026-12-22 | `INT NOT NULL DEFAULT 1` + `CHECK (product_count > 0)` |
| 2.5 `pay_at` / `ship_at` / `return_at` / `finish_at` / `cancel_at` | ✅ 已完成 | 2026-12-22 | Phase 6 补齐 `finish_at` / `cancel_at`，订单状态机写入逻辑已完成 |
| 2.6 `post_reaction` 关联表 | ⏳ 待实施 | — | 含回填与过渡方案 |
| 2.7 datetime 统一 UTC | ⏳ 待实施 | — | 历史数据转换需单独决策 |
| 2.8 `int(11)` 显示宽度 | ➖ 无需处理 | — | MySQL 8.0.19+ 已忽略 |

## 执行记录

| 日期 | 内容 | 脚本 | 验证 |
|---|---|---|---|
| 2026-12-10 | `order_no`、`order_status_code`、`pay_at/ship_at/return_at` | `prisma/sql/phase1-safe.sql` | 72 行订单号回填、生成列一致、触发器实测通过 |
| 2026-12-22 | `product_info.stock` + 存量回填 100、`order_detail_info.product_count` 改 INT、`order_info.finish_at/cancel_at` | `prisma/sql/phase6-order-stock.sql` | `phase6-order-stock-verify.sql` 与 `prisma db pull` 零偏差；真实 MySQL 并发集成测试 3/3 通过 |

## 2.1 product_info 缺库存字段

**状态：✅ 已完成（2026-12-22，Phase 6）。**

方案：新增 `stock`，用原子更新防止超卖：

```sql
ALTER TABLE product_info
  ADD COLUMN stock INT NOT NULL DEFAULT 0 COMMENT '可售库存' AFTER product_price,
  ADD CONSTRAINT chk_product_info_stock CHECK (stock >= 0);
```

下单扣减在事务内执行，按受影响行数判断库存是否足够：

```sql
UPDATE product_info SET stock = stock - ? WHERE id = ? AND stock >= ?;
```

受影响行数为 0 表示库存不足，回滚事务；不要先 `SELECT` 再 `UPDATE`，否则并发下仍会超卖。

回填：现有 44 个商品没有库存数据，需要业务给初始值。`DEFAULT 0` 会让商品直接显示售罄；如果希望先保证可下单，可临时统一置一个值（如 `UPDATE product_info SET stock = 9999;`），再按真实库存调整。

兼容性：旧后端不写 `stock`，新建商品会得到 0，旧接口下单也不扣库存。过渡期会出现“新 Nest 扣库存、旧接口不扣”的差异，需要在前端切换完成后收口。

## 2.2 order_info 缺独立订单号

**状态：✅ 已完成（2026-12-10）。**

现状：对外只能暴露自增 id，可被枚举。已新增 `order_no`，保留 `id` 作为内部主键。

现行迁移脚本先加可空列，再创建兼容旧后端的触发器：

```sql
ALTER TABLE order_info
  ADD COLUMN order_no VARCHAR(40) NULL COMMENT '对外订单号' AFTER id;

CREATE TRIGGER trg_order_info_order_no_bi
BEFORE INSERT ON order_info
FOR EACH ROW
SET NEW.order_no = IF(
  NEW.order_no IS NULL OR NEW.order_no = '',
  CONCAT('SO', REPLACE(UUID(), '-', '')),
  NEW.order_no
);
```

触发器创建成功后，回填历史订单，再添加非空约束和唯一索引：

```sql
UPDATE order_info
SET order_no = CONCAT('SO', LPAD(id, 12, '0'))
WHERE order_no IS NULL OR order_no = '';

ALTER TABLE order_info
  MODIFY COLUMN order_no VARCHAR(40) NOT NULL DEFAULT '' COMMENT '对外订单号',
  ADD UNIQUE KEY uk_order_info_order_no (order_no);
```

> 唯一索引是本方案正确性的一部分（订单号必须唯一），不属于暂缓处理的业务唯一约束评审。

当前状态：72 行历史订单已按 `id` 回填订单号（`id` 有空洞，当前范围 `SO000000000001`–`SO000000000085`），无重复；触发器实测能在未提供订单号时生成 34 位订单号。

订单号格式契约：历史单是 `SO` + 12 位 `id`（14 字符），触发器新生成的是 `SO` + 32 位 UUID（34 字符），两者并存。下游只能把 `order_no` 当作不透明唯一字符串（列宽 40 是上限），不要按定长或纯数字解析。

已知限制：

- 触发器不在 Prisma schema 里，`prisma db pull` 也拉不到。重建库或以后启用 `prisma migrate` 时，必须把本节的触发器一并放进迁移脚本，否则 `order_no` 的 `DEFAULT ''` 加上唯一索引会让第二笔不带订单号的插入失败。
- 新 Nest 直接 `create` 时可以拿到触发器生成的订单号：已用 Prisma 7 + mariadb 适配器实测，未传 `order_no` 时返回值形如 `SOd77a8974f47c11f1ad92bf6de229253e`，只读生成列 `order_status_code` 同时返回 0；事务回滚后行数仍为 72。
- 执行前停止应用和后台任务写入，验证通过后再恢复。预检查、备份和部分执行后的恢复见 [数据库恢复说明](../database-recovery.md)。

后续对外 API 返回 `order_no`，内部关联仍用 `id`。后端按重写推进，旧的按 id 查询接口不再保留，前端在联调阶段统一切换（见 [前端联调待办](2026-12-10-frontend-integration.md)）。

## 2.3 order_info.order_status 用 varchar 存数字

**状态：🚧 第一阶段已完成（2026-12-10）；第二阶段 ⏳ 待实施。**

现状：值为 `'0'`–`'3'`；PC 和 APP 都用严格字符串比较（如 `order_status === '0'`）。直接把列改成 `TINYINT` 会让 mysql2 返回数字，两个前端全部失效。

第一阶段（零前端改动）：加只读生成列，旧 varchar 仍是写入源。**已执行：**

```sql
ALTER TABLE order_info
  ADD COLUMN order_status_code TINYINT
    GENERATED ALWAYS AS (CAST(order_status AS UNSIGNED)) STORED
    COMMENT '订单状态码：0 待付款 1 待发货 2 已发货 3 退货'
    AFTER order_status,
  ADD INDEX idx_order_info_status_code (order_status_code);
```

新 Nest 读取 `order_status_code`，写入仍写 `order_status`（数字字符串）。旧后端和前端完全不变。上线前需确认 `order_status` 只包含 0–3（当前数据满足）；新接口要补输入校验，避免写入非数字导致生成列为 0。

> Prisma 注意：`prisma db pull` 会把生成列识别为普通 `Int?` 字段，但它是只读生成列，业务代码不要写 `order_status_code`，写入仍用 `order_status`。触发器也不会出现在 Prisma schema 中，仍以 `prisma/sql/` 脚本为准。

第二阶段（前端切到新接口后）：把 `order_status` 改成 `TINYINT NOT NULL`，删除生成列，前端改为数字比较，并统一状态常量。

## 2.4 order_detail_info.product_count 用 varchar 存数量

**状态：✅ 已完成（2026-12-22，Phase 6）。**

现状：75 行全部是数字（1/2/3），没有非数字值；两个前端只用于展示和乘法计算，没有严格字符串比较。直接改成 INT 风险低：

```sql
ALTER TABLE order_detail_info
  MODIFY COLUMN product_count INT NOT NULL DEFAULT 1 COMMENT '购买数量',
  ADD CONSTRAINT chk_order_detail_count CHECK (product_count > 0);
```

mysql2 返回类型会从字符串变成数字。上线前建议跑一次订单列表、详情和退款金额的联调，确认前端计算和展示正常。

## 2.5 order_info 缺履约时间

**状态：✅ 已完成（2026-12-22，Phase 6 补齐 `finish_at` / `cancel_at` 及订单状态机写入逻辑）。**

按现有状态（0 待付款、1 待发货、2 已发货、3 退货）补时间戳。已执行 SQL：

```sql
ALTER TABLE order_info
  ADD COLUMN pay_at DATETIME NULL COMMENT '支付时间' AFTER order_status_code,
  ADD COLUMN ship_at DATETIME NULL COMMENT '发货时间' AFTER pay_at,
  ADD COLUMN return_at DATETIME NULL COMMENT '退货时间' AFTER ship_at;
```

新 Nest 在状态流转时写入；旧后端不写则保持 NULL。以后增加“完成/取消”状态时再补 `finish_at` / `cancel_at`。履约时长可直接用 `ship_at - pay_at` 统计。

## 2.6 post_info.praise/hate 用长文本存用户列表

**状态：⏳ 待实施。**

现状：18 条 `praise`、2 条 `hate` 非空，格式是逗号分隔的用户 id（如 `1,2,3`）；同一用户可能同时出现在 praise 和 hate（帖子 6、7 的 201）。旧后端用 `split(",")` 计数和去重。

方案：新建关联表，保持“同一用户可同时点赞和点踩”的现有语义：

```sql
CREATE TABLE post_reaction (
  id        INT NOT NULL AUTO_INCREMENT,
  post_id   INT NOT NULL,
  user_id   INT NOT NULL,
  reaction  TINYINT NOT NULL COMMENT '1=点赞 2=点踩',
  create_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_post_reaction (post_id, user_id, reaction),
  KEY idx_post_reaction_post (post_id, reaction),
  CONSTRAINT fk_post_reaction_post FOREIGN KEY (post_id) REFERENCES post_info (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_post_reaction_user FOREIGN KEY (user_id) REFERENCES user_info (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
```

回填思路：把每条非空 `praise`/`hate` 按逗号拆分，插入 `post_reaction`，`create_at` 取帖子的 `create_at`，用 `INSERT IGNORE` 跳过重复。当前数据无重复，且 201 同时点赞/点踩会被唯一键 `(post_id, user_id, reaction)` 正常保留。

过渡期：

- 新 Nest 的点赞/点踩改走 `post_reaction`，计数用 `COUNT(*) GROUP BY reaction`；
- 旧后端仍写 `praise/hate`。如果两个入口同时在线，需要在新 Nest 双写两处，或者先保持旧列为写入源、Nest 只读旧列，等前端切换完成后再切新表；
- 旧列在新表稳定后再删除，不做一次性移除。

## 2.7 datetime 无时区语义

**状态：⏳ 待实施（历史数据是否转换需单独决策）。**

现状：全部 `DATETIME`，没有时区信息，按本地时间写入。方案：统一按 **UTC 存储**，展示层再转本地：

- 新数据：应用写入 UTC；MySQL 会话设置 `time_zone = '+00:00'`（连接配置或连接后执行 `SET time_zone`）。
- API：返回 ISO 8601（带 `Z`），由前端按用户时区展示。
- 历史数据：若现有数据确实是 Asia/Shanghai，需要一次性执行 `UPDATE ... SET col = CONVERT_TZ(col, '+08:00', '+00:00')`。这属于独立数据迁移，执行前必须备份，并同步调整读取/展示逻辑，否则时间会偏 8 小时。
- 如果暂时不转换历史数据，只能约定“新数据用 UTC”，新旧语义会不一致，不推荐。

## 2.8 int(11) 显示宽度

**状态：➖ 无需处理。**

MySQL 8.0.19+ 已忽略整数显示宽度，功能上无需处理。后续因其他变更重建表时顺手省略 `(11)` 即可；不建议单独为它做 ALTER。新 DDL 统一写 `INT`。
