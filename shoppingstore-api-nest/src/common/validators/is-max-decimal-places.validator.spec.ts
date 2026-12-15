import { hasAtMostDecimalPlaces } from './is-max-decimal-places.validator.js';

describe('hasAtMostDecimalPlaces', () => {
  it('accepts integers and decimals within max decimal places', () => {
    expect(hasAtMostDecimalPlaces(0, 2)).toBe(true);
    expect(hasAtMostDecimalPlaces(178, 2)).toBe(true);
    expect(hasAtMostDecimalPlaces(178.5, 2)).toBe(true);
    expect(hasAtMostDecimalPlaces(99999999.99, 2)).toBe(true);
    expect(hasAtMostDecimalPlaces(0.01, 2)).toBe(true);
  });

  it('rejects over-precision decimals including scientific notation like 0.0000001 without crashing', () => {
    expect(hasAtMostDecimalPlaces(0.001, 2)).toBe(false);
    expect(hasAtMostDecimalPlaces(0.0000001, 2)).toBe(false);
    expect(hasAtMostDecimalPlaces(1e-7, 2)).toBe(false);
    expect(hasAtMostDecimalPlaces(1.23e-5, 2)).toBe(false);
    expect(hasAtMostDecimalPlaces(NaN, 2)).toBe(false);
    expect(hasAtMostDecimalPlaces(Infinity, 2)).toBe(false);
  });
});
