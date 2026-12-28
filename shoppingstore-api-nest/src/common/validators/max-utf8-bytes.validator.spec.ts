import bcrypt from 'bcryptjs';
import {
  BCRYPT_MAX_PASSWORD_UTF8_BYTES,
  isWithinMaxUtf8Bytes,
} from './max-utf8-bytes.validator.js';

describe('isWithinMaxUtf8Bytes', () => {
  it('accepts up to 72 UTF-8 bytes (24 CJK chars or 72 ASCII chars) and matches bcrypt.truncates', () => {
    const twentyFourCjk = '密'.repeat(24);
    const seventyTwoAscii = 'a'.repeat(72);

    expect(
      isWithinMaxUtf8Bytes(twentyFourCjk, BCRYPT_MAX_PASSWORD_UTF8_BYTES),
    ).toBe(true);
    expect(bcrypt.truncates(twentyFourCjk)).toBe(false);

    expect(
      isWithinMaxUtf8Bytes(seventyTwoAscii, BCRYPT_MAX_PASSWORD_UTF8_BYTES),
    ).toBe(true);
    expect(bcrypt.truncates(seventyTwoAscii)).toBe(false);
  });

  it('rejects passwords exceeding 72 UTF-8 bytes (e.g. 25 CJK chars = 75 bytes)', () => {
    const twentyFiveCjk = '密'.repeat(25);
    const seventyThreeAscii = 'a'.repeat(73);

    expect(
      isWithinMaxUtf8Bytes(twentyFiveCjk, BCRYPT_MAX_PASSWORD_UTF8_BYTES),
    ).toBe(false);
    expect(bcrypt.truncates(twentyFiveCjk)).toBe(true);

    expect(
      isWithinMaxUtf8Bytes(seventyThreeAscii, BCRYPT_MAX_PASSWORD_UTF8_BYTES),
    ).toBe(false);
    expect(bcrypt.truncates(seventyThreeAscii)).toBe(true);
    expect(isWithinMaxUtf8Bytes(null, BCRYPT_MAX_PASSWORD_UTF8_BYTES)).toBe(
      false,
    );
  });
});
