import {
  buildContainsLikePattern,
  buildNgramBooleanQuery,
} from './ngram-search.js';

describe('ngram-search utilities', () => {
  it('builds boolean phrase terms for >= 2-char CJK, numeric, and mixed segments', () => {
    expect(buildNgramBooleanQuery(['坚果'])).toBe('+"坚果"');
    expect(buildNgramBooleanQuery(['三只松鼠 礼盒'])).toBe(
      '+"三只松鼠" +"礼盒"',
    );
    expect(buildNgramBooleanQuery(['iPhone 16 Pro'])).toBe(
      '+"iPhone" +"16" +"Pro"',
    );
    expect(buildNgramBooleanQuery(['24*40'])).toBe('+"24" +"40"');
    expect(buildNgramBooleanQuery(['1.5米'])).toBe('+"5米"');
  });

  it('deduplicates repeated terms case-insensitively across keyword and product_name', () => {
    expect(buildNgramBooleanQuery(['Pro 手机', 'pro 礼盒'])).toBe(
      '+"Pro" +"手机" +"礼盒"',
    );
  });

  it('returns null for 1-codepoint characters (including NFKC-expanding ones) and InnoDB stopword-only inputs', () => {
    expect(buildNgramBooleanQuery([undefined, ''])).toBeNull();
    expect(buildNgramBooleanQuery(['书'])).toBeNull();
    expect(buildNgramBooleanQuery(['a b c'])).toBeNull();
    expect(buildNgramBooleanQuery(['++--@@()'])).toBeNull();
    // 单码点但 NFKC 会展开为 >= 2 字符：MySQL ngram 仍按单码点长度 1 处理，必须回退 LIKE
    expect(buildNgramBooleanQuery(['⑩'])).toBeNull();
    expect(buildNgramBooleanQuery(['½'])).toBeNull();
    expect(buildNgramBooleanQuery(['¾'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬀ'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬂ'])).toBeNull();
    expect(buildNgramBooleanQuery(['⑩a'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬁx'])).toBeNull();
    // InnoDB 默认停用词及其重音/全角变体（utf8mb4_general_ci 重音不敏感）
    expect(buildNgramBooleanQuery(['mac'])).toBeNull();
    expect(buildNgramBooleanQuery(['WIN'])).toBeNull();
    expect(buildNgramBooleanQuery(['air'])).toBeNull();
    expect(buildNgramBooleanQuery(['in'])).toBeNull();
    expect(buildNgramBooleanQuery(['on'])).toBeNull();
    expect(buildNgramBooleanQuery(['ＡＣ'])).toBeNull();
    expect(buildNgramBooleanQuery(['bé'])).toBeNull();
    expect(buildNgramBooleanQuery(['dé'])).toBeNull();
    expect(buildNgramBooleanQuery(['mác'])).toBeNull();
    expect(buildNgramBooleanQuery(['wín'])).toBeNull();
  });

  it('keeps indexable segments while skipping stopword-only or 1-char siblings', () => {
    expect(buildNgramBooleanQuery(['mac Pro'])).toBe('+"Pro"');
    expect(buildNgramBooleanQuery(['C++ 编程'])).toBe('+"编程"');
  });

  it('escapes backslash, percent, and underscore in LIKE contains patterns', () => {
    expect(buildContainsLikePattern('坚果')).toBe('%坚果%');
    expect(buildContainsLikePattern('100%_a\\b')).toBe('%100\\%\\_a\\\\b%');
  });
});
