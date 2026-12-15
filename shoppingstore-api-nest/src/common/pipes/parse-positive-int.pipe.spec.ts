import { BadRequestException } from '@nestjs/common';
import { ParsePositiveIntPipe } from './parse-positive-int.pipe.js';

describe('ParsePositiveIntPipe', () => {
  const pipe = new ParsePositiveIntPipe();

  it('parses canonical positive integer strings into numbers', () => {
    expect(pipe.transform('1')).toBe(1);
    expect(pipe.transform('42')).toBe(42);
    expect(pipe.transform('2147483647')).toBe(2_147_483_647);
  });

  it('rejects non-canonical strings (1e1, 0x10, 1.0, 01, +1), zero, negatives, overflow, and non-strings', () => {
    for (const bad of [
      '0',
      '-1',
      '1.0',
      '1.5',
      '1e1',
      '0x10',
      '01',
      '+1',
      ' 1 ',
      'abc',
      '12abc',
      '',
      '2147483648',
      '3000000000',
      0,
      1,
      -5,
      1.5,
      NaN,
      2_147_483_648,
    ]) {
      expect(() => pipe.transform(bad)).toThrow(BadRequestException);
    }
  });
});
