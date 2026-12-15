import { BadRequestException } from '@nestjs/common';
import { ParsePositiveIntPipe } from './parse-positive-int.pipe.js';

describe('ParsePositiveIntPipe', () => {
  const pipe = new ParsePositiveIntPipe();

  it('parses positive integer strings and coerced positive numbers', () => {
    expect(pipe.transform('1')).toBe(1);
    expect(pipe.transform('42')).toBe(42);
    expect(pipe.transform(15)).toBe(15);
  });

  it('rejects zero, negative integers, decimals, NaN, int32 overflow, and non-numeric strings', () => {
    for (const bad of [
      '0',
      '-1',
      '1.5',
      'abc',
      '12abc',
      '',
      '2147483648',
      '3000000000',
      0,
      -5,
      1.5,
      NaN,
      2_147_483_648,
    ]) {
      expect(() => pipe.transform(bad)).toThrow(BadRequestException);
    }
  });
});
