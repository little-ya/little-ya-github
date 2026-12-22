import { BadRequestException } from '@nestjs/common';
import {
  calculateOrderTotals,
  centsToDecimalString,
  centsToYuanNumber,
  toCents,
} from './money.util.js';

describe('money.util', () => {
  it('calculates exact integer cents without IEEE-754 floating-point drift', () => {
    expect(toCents('0.1')).toBe(10);
    expect(toCents('0.2')).toBe(20);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents({ toString: () => '178.50' })).toBe(17850);

    const result = calculateOrderTotals([
      { product_id: 1, product_count: 3, product_price: '19.99' },
      { product_id: 2, product_count: 1, product_price: '0.10' },
      { product_id: 3, product_count: 1, product_price: '0.20' },
    ]);

    expect(result.totalCents).toBe(6027);
    expect(result.totalYuan).toBe(60.27);
    expect(result.totalDecimal).toBe('60.27');
    expect(result.lines[0].subtotalYuan).toBe(59.97);
    expect(centsToDecimalString(5)).toBe('0.05');
    expect(centsToYuanNumber(5)).toBe(0.05);
  });

  it('rejects negative prices, over-precision values, and DECIMAL(10,2) overflow', () => {
    expect(() => toCents('-1.00')).toThrow(BadRequestException);
    expect(() => toCents('1.234')).toThrow(BadRequestException);
    expect(() => toCents(1.234)).toThrow(BadRequestException);
    expect(() => toCents(1e-7)).toThrow(BadRequestException);
    expect(() => toCents(Number.NaN)).toThrow(BadRequestException);

    expect(() =>
      calculateOrderTotals([
        { product_id: 1, product_count: 2, product_price: '60000000.00' },
      ]),
    ).toThrow(BadRequestException);
  });
});
