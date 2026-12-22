import { BadRequestException } from '@nestjs/common';
import {
  generateOrderNo,
  ORDER_NO_PATTERN,
  parseOrderNo,
} from './order-no.util.js';

describe('order-no.util', () => {
  it('generates 34-char unique SO-prefixed hex order numbers', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const no = generateOrderNo();
      expect(no).toMatch(/^SO[0-9a-f]{32}$/);
      expect(no.length).toBe(34);
      expect(ORDER_NO_PATTERN.test(no)).toBe(true);
      generated.add(no);
    }
    expect(generated.size).toBe(50);
  });

  it('accepts valid legacy/new order numbers and rejects malformed values', () => {
    expect(parseOrderNo('SO000000000001')).toBe('SO000000000001');
    expect(parseOrderNo('SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c')).toBe(
      'SO7f3c9d1b8a2e4f109c3b6d8e1a2f4b5c',
    );
    for (const invalid of [
      '',
      ' ',
      ' SO001',
      'SO001 ',
      '../etc',
      'SO$001',
      'S'.repeat(41),
      123,
      null,
    ]) {
      expect(() => parseOrderNo(invalid)).toThrow(BadRequestException);
    }
  });
});
