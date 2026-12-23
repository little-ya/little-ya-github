import { BadRequestException } from '@nestjs/common';
import { ParseOrderNoPipe } from './parse-order-no.pipe.js';

describe('ParseOrderNoPipe', () => {
  const pipe = new ParseOrderNoPipe();

  it('returns valid order number untouched', () => {
    expect(pipe.transform('SO000000000001')).toBe('SO000000000001');
    expect(pipe.transform('SO_test-123')).toBe('SO_test-123');
  });

  it('rejects invalid order numbers with 400', () => {
    expect(() => pipe.transform('')).toThrow(BadRequestException);
    expect(() => pipe.transform('bad order')).toThrow(BadRequestException);
    expect(() => pipe.transform('a'.repeat(41))).toThrow(BadRequestException);
  });
});
