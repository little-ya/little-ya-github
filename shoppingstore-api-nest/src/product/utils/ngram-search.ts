/**
 * MySQL InnoDB 默认停用词表（INNODB_FT_DEFAULT_STOPWORD）中长度 <= 2 的条目。
 * 在 ngram_token_size = 2 且 innodb_ft_enable_stopword = ON 时：
 * 任何包含单字符停用词（'a'/'i'）或等于 2 字符停用词的 2-gram 都不会被写入倒排索引。
 */
const NGRAM_ONE_CHAR_STOPWORDS = ['a', 'i'] as const;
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

const WORD_SEGMENT_RE = /[\p{L}\p{N}]+/gu;

/**
 * 将单个原始码点做 NFKD 分解并去重音符号后转小写，对齐 MySQL utf8mb4_general_ci 的
 * 大小写/重音不敏感停用词比对（仅用于保守判断是否可能落入停用词，不改写原始查询段）。
 */
function foldCharForStopword(char: string): string {
  return char.normalize('NFKD').replaceAll(/\p{M}/gu, '').toLowerCase();
}

function containsOneCharStopword(folded: string): boolean {
  return NGRAM_ONE_CHAR_STOPWORDS.some((stopword) => folded.includes(stopword));
}

function hasIndexableNgramToken(segment: string): boolean {
  // 按原始 Unicode 码点切分，严格对齐 MySQL ngram_token_size = 2；
  // 防止 '½'、'⑩'、'ﬀ' 等单码点在 NFKC/NFKD 展开后误判为 >= 2 字。
  const rawChars = Array.from(segment);
  if (rawChars.length < 2) {
    return false;
  }

  for (let idx = 0; idx < rawChars.length - 1; idx += 1) {
    const first = foldCharForStopword(rawChars[idx]);
    const second = foldCharForStopword(rawChars[idx + 1]);
    if (containsOneCharStopword(first) || containsOneCharStopword(second)) {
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
 * - 仅提取 `\p{L}\p{N}` 词段，天然剥离 `+ - * ~ " ( ) < > @` 等控制符，避免语法错误；
 * - 按原始码点过滤长度 < 2 或全部 2-gram 均落入 InnoDB 默认停用词（含重音变体）的词段；
 * - 若不存在任何可命中倒排索引的词段，返回 `null`，调用方回退 `LIKE` 查询。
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
 * 构造 `LIKE ... ESCAPE '\\'` 使用的包含匹配模式，转义字面 `\`, `%`, `_`。
 */
export function buildContainsLikePattern(value: string): string {
  const escaped = value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
  return `%${escaped}%`;
}
