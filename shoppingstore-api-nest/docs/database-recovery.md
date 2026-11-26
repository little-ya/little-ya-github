# 数据库恢复说明

你的库没有丢，完整备份就在：

```
~/Desktop/studyRecord/shopping/shopping_store.sql
```

内容：Navicat 导出、源库 MySQL 5.7.43、18 张表、3671 条记录，**表结构和数据都在**。

## 恢复步骤

### 1. 建库

```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS shopping_store DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
```

### 2. 导入

```bash
mysql -u root -p shopping_store < ~/Desktop/studyRecord/shopping/shopping_store.sql
```

### 3. 校验

```bash
mysql -u root -p shopping_store -e "
SELECT COUNT(*) AS tables FROM information_schema.tables WHERE table_schema='shopping_store';
SELECT COUNT(*) AS products FROM product_info;
SELECT COUNT(*) AS users FROM user_info;
SELECT COUNT(*) AS orders FROM order_info;"
```

预期：18 张表、44 个商品、220 个用户、72 个订单。

如果数字对得上，说明恢复成功，原来的 Express 项目就能直接跑起来了。

## 注意：5.7 导出 → 8.0+ 导入

你的本机是 MySQL 26.x，dump 来自 5.7，主要有两处差异：

1. **`int(11)` 显示宽度**：8.0.19 起已废弃，正常情况会被忽略；如果你的版本直接报错，执行：

   ```bash
   sed -E 's/\bint\([0-9]+\)/int/g' shopping_store.sql > shopping_store.fixed.sql
   ```

   这样只会改 `int(N)`，不会动 `tinyint(1)`。

2. **排序规则**：`utf8mb4_general_ci` 在 8.0 之后仍可用，但推荐 `utf8mb4_0900_ai_ci`。学习阶段不用改。

## 如果导入报错

先看第一行报错的位置，然后：

```bash
# 定位出错的行
mysql -u root -p shopping_store < shopping_store.sql 2>&1 | head -5
```

常见原因：目标库已存在同名表（dump 里有 `DROP TABLE IF EXISTS`，一般不冲突）、字符集不匹配、权限不足。

## 设计文档

表结构、字段、索引、外键和 ER 关系见 [schema.md](./schema.md)，由 `parse_schema.py` 从 dump 反解生成，可随时重跑。

```bash
python3 parse_schema.py
```
