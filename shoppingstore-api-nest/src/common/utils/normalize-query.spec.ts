import {
  emptyToUndefined,
  parseOptionalBoolean,
  parseOptionalNumber,
  trimToUndefined,
} from './normalize-query.js';

describe('normalize-query helpers', () => {
  it('trims strings and converts empty or whitespace-only values to undefined', () => {
    expect(trimToUndefined({ value: '  手机  ' })).toBe('手机');
    expect(trimToUndefined({ value: '   ' })).toBeUndefined();
    expect(trimToUndefined({ value: '' })).toBeUndefined();
    expect(trimToUndefined({ value: null })).toBeUndefined();
    expect(trimToUndefined({ value: undefined })).toBeUndefined();
  });

  it('parses optional numeric query values and preserves invalid values for class-validator', () => {
    expect(parseOptionalNumber({ value: '' })).toBeUndefined();
    expect(parseOptionalNumber({ value: '  ' })).toBeUndefined();
    expect(parseOptionalNumber({ value: '199.5' })).toBe(199.5);
    expect(parseOptionalNumber({ value: 42 })).toBe(42);
    expect(Number.isNaN(parseOptionalNumber({ value: 'abc' }))).toBe(true);
  });

  it('parses optional boolean query values cleanly', () => {
    expect(parseOptionalBoolean({ value: '' })).toBeUndefined();
    expect(parseOptionalBoolean({ value: undefined })).toBeUndefined();
    expect(parseOptionalBoolean({ value: 'true' })).toBe(true);
    expect(parseOptionalBoolean({ value: 'TRUE' })).toBe(true);
    expect(parseOptionalBoolean({ value: '1' })).toBe(true);
    expect(parseOptionalBoolean({ value: 'false' })).toBe(false);
    expect(parseOptionalBoolean({ value: '0' })).toBe(false);
    expect(parseOptionalBoolean({ value: true })).toBe(true);
    expect(parseOptionalBoolean({ value: 'yes' })).toBe('yes');
  });

  it('converts empty strings to undefined while keeping non-empty values', () => {
    expect(emptyToUndefined({ value: '' })).toBeUndefined();
    expect(emptyToUndefined({ value: '  ' })).toBeUndefined();
    expect(emptyToUndefined({ value: 'asc' })).toBe('asc');
  });
});
