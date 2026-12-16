/**
 * MySQL InnoDB 默认停用词表（INNODB_FT_DEFAULT_STOPWORD）中长度 <= 2 的条目。
 * 在 ngram_token_size = 2 且 innodb_ft_enable_stopword = ON 时：
 * 任何包含单字符停用词（'a'/'i'）或等于 2 字符停用词的 2-gram 都不会被写入倒排索引。
 */
const NGRAM_ONE_CHAR_STOPWORDS = new Set(['a', 'i']);
const NGRAM_TWO_CHAR_STOPWORDS = new Set([
  'an',
  'as',
  'at',
  'be',
  'by',
  'de',
  'en',
  'in',
  'is',
  'it',
  'la',
  'of',
  'on',
  'or',
  'to',
]);

// 将字母、数字与组合附加符保留在同一词段中，避免将 NFD 重音序列误切为独立 ASCII 词段
const WORD_SEGMENT_RE = /[\p{L}\p{N}\p{M}]+/gu;

// 仅对纯 ASCII 字母数字 + BMP 常见汉字（CJK Unified Ideographs & Extension A）放行 FULLTEXT：
// 彻底规避 utf8mb4_general_ci 下非 ASCII 拉丁字符（如无点 ı U+0131、重音 é/á、ß 等）
// 与单码点兼容字符（如 ½、⑩、ﬀ）在 InnoDB 停用词/分词上的隐式折叠漏查。
const SAFE_NGRAM_SEGMENT_RE = /^[A-Za-z0-9\u3400-\u4DBF\u4E00-\u9FFF]+$/;

function hasIndexableNgramToken(segment: string): boolean {
  if (!SAFE_NGRAM_SEGMENT_RE.test(segment)) {
    return false;
  }

  const lower = segment.toLowerCase();
  if (lower.length < 2) {
    return false;
  }

  for (let idx = 0; idx < lower.length - 1; idx += 1) {
    const first = lower[idx];
    const second = lower[idx + 1];
    if (
      NGRAM_ONE_CHAR_STOPWORDS.has(first) ||
      NGRAM_ONE_CHAR_STOPWORDS.has(second)
    ) {
      continue;
    }
    if (!NGRAM_TWO_CHAR_STOPWORDS.has(`${first}${second}`)) {
      return true;
    }
  }

  return false;
}

/**
 * 将一个或多个搜索词转换为 MySQL `IN BOOLEAN MODE` 的 ngram 预筛查询串。
 * - 仅接受纯 ASCII 字母数字与 BMP 汉字词段，天然剥离 `+ - * ~ " ( ) < > @` 等控制符，
 *   并排除非 ASCII 拉丁扩展字符（如 `xı`、`bé`、`ß`）与单码点符号（`½`、`⑩`）；
 * - 过滤长度 < 2 或全部 2-gram 均落入 InnoDB 默认停用词的词段；
 * - 若不存在任何可安全命中倒排索引的词段，返回 `null`，调用方回退精确 `LIKE` 查询。
 */
export function buildNgramBooleanQuery(
  inputs: ReadonlyArray<string | undefined>,
): string | null {
  const deduped = new Map<string, string>();

  for (const input of inputs) {
    if (!input) {
      continue;
    }
    const segments = input.match(WORD_SEGMENT_RE);
    if (!segments) {
      continue;
    }
    for (const segment of segments) {
      if (!hasIndexableNgramToken(segment)) {
        continue;
      }
      const key = segment.toLowerCase();
      if (!deduped.has(key)) {
        deduped.set(key, segment);
      }
    }
  }

  if (deduped.size === 0) {
    return null;
  }

  return Array.from(deduped.values(), (term) => `+"${term}"`).join(' ');
}

/**
 * 构造 `LIKE ... ESCAPE '\\'` 使用的字面包含匹配模式，转义字面 `\`, `%`, `_`。
 */
export function buildContainsLikePattern(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  return `%${escaped}%`;
}
