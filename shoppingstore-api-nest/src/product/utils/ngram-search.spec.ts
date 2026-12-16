import {
  buildContainsLikePattern,
  buildNgramBooleanQuery,
} from './ngram-search.js';

describe('ngram-search utilities', () => {
  it('builds boolean phrase terms for safe >= 2-char CJK and ASCII alphanumeric segments', () => {
    expect(buildNgramBooleanQuery(['坚果'])).toBe('+"坚果"');
    expect(buildNgramBooleanQuery(['三只松鼠 礼盒'])).toBe(
      '+"三只松鼠" +"礼盒"',
    );
    expect(buildNgramBooleanQuery(['iPhone 16 Pro'])).toBe(
      '+"iPhone" +"16" +"Pro"',
    );
    expect(buildNgramBooleanQuery(['24*40'])).toBe('+"24" +"40"');
    expect(buildNgramBooleanQuery(['24_40'])).toBe('+"24" +"40"');
    expect(buildNgramBooleanQuery(['1.5米'])).toBe('+"5米"');
    expect(buildNgramBooleanQuery(['充电%'])).toBe('+"充电"');
  });

  it('deduplicates repeated terms case-insensitively across keyword and product_name', () => {
    expect(buildNgramBooleanQuery(['Pro 手机', 'pro 礼盒'])).toBe(
      '+"Pro" +"手机" +"礼盒"',
    );
  });

  it('returns null for < 2-char, InnoDB stopword-only, and non-ASCII Latin / special Unicode segments', () => {
    expect(buildNgramBooleanQuery([undefined, ''])).toBeNull();
    expect(buildNgramBooleanQuery(['书'])).toBeNull();
    expect(buildNgramBooleanQuery(['a b c'])).toBeNull();
    expect(buildNgramBooleanQuery(['++--@@()'])).toBeNull();
    // 单码点但 NFKC 会展开为 >= 2 字符：必须回退 LIKE
    expect(buildNgramBooleanQuery(['⑩'])).toBeNull();
    expect(buildNgramBooleanQuery(['½'])).toBeNull();
    expect(buildNgramBooleanQuery(['¾'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬀ'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬂ'])).toBeNull();
    expect(buildNgramBooleanQuery(['⑩a'])).toBeNull();
    expect(buildNgramBooleanQuery(['ﬁx'])).toBeNull();
    // utf8mb4_general_ci 下可能折叠为停用词或产生异体等价的非 ASCII 拉丁字符（如土耳其无点 ı U+0131）
    expect(buildNgramBooleanQuery(['xı'])).toBeNull();
    expect(buildNgramBooleanQuery(['wın'])).toBeNull();
    expect(buildNgramBooleanQuery(['Straße'])).toBeNull();
    expect(buildNgramBooleanQuery(['café'])).toBeNull();
    expect(buildNgramBooleanQuery(['e\u0301pro'])).toBeNull();
    expect(buildNgramBooleanQuery(['bé'])).toBeNull();
    expect(buildNgramBooleanQuery(['dé'])).toBeNull();
    expect(buildNgramBooleanQuery(['mác'])).toBeNull();
    expect(buildNgramBooleanQuery(['wín'])).toBeNull();
    expect(buildNgramBooleanQuery(['ＡＣ'])).toBeNull();
    // InnoDB 默认停用词（长度 <= 2）
    expect(buildNgramBooleanQuery(['mac'])).toBeNull();
    expect(buildNgramBooleanQuery(['WIN'])).toBeNull();
    expect(buildNgramBooleanQuery(['air'])).toBeNull();
    expect(buildNgramBooleanQuery(['in'])).toBeNull();
    expect(buildNgramBooleanQuery(['on'])).toBeNull();
  });

  it('keeps safe ASCII/CJK segments while skipping stopword, 1-char, or non-ASCII Latin siblings', () => {
    expect(buildNgramBooleanQuery(['mac Pro'])).toBe('+"Pro"');
    expect(buildNgramBooleanQuery(['C++ 编程'])).toBe('+"编程"');
    expect(buildNgramBooleanQuery(['Pro café'])).toBe('+"Pro"');
  });

  it('escapes backslash, percent, and underscore in LIKE contains patterns', () => {
    expect(buildContainsLikePattern('坚果')).toBe('%坚果%');
    expect(buildContainsLikePattern('24_40')).toBe('%24\\_40%');
    expect(buildContainsLikePattern('充电%')).toBe('%充电\\%%');
    expect(buildContainsLikePattern('100%_a\\b')).toBe('%100\\%\\_a\\\\b%');
  });
});
