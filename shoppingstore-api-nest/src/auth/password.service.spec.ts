import { createHash } from 'node:crypto';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with bcrypt and verifies matching password without needing upgrade', async () => {
    const hashed = await service.hash('secret123');
    expect(hashed).toMatch(/^\$2[aby]\$/);
    expect(hashed).toHaveLength(60);

    const result = await service.verify('secret123', hashed);
    expect(result).toEqual({ valid: true, needsUpgrade: false });
  });

  it('rejects wrong password against bcrypt hash', async () => {
    const hashed = await service.hash('secret123');
    const result = await service.verify('wrong-pass', hashed);
    expect(result).toEqual({ valid: false, needsUpgrade: false });
  });

  it('verifies legacy 32-char hex MD5 hash and flags needsUpgrade', async () => {
    const legacyMd5 = createHash('md5').update('123456').digest('hex');

    const ok = await service.verify('123456', legacyMd5);
    expect(ok).toEqual({ valid: true, needsUpgrade: true });

    const okUpper = await service.verify('123456', legacyMd5.toUpperCase());
    expect(okUpper).toEqual({ valid: true, needsUpgrade: true });

    const bad = await service.verify('wrong', legacyMd5);
    expect(bad).toEqual({ valid: false, needsUpgrade: false });
  });

  it('rejects malformed or empty stored password hashes', async () => {
    expect(await service.verify('123456', '')).toEqual({
      valid: false,
      needsUpgrade: false,
    });
    expect(await service.verify('123456', 'plaintext-password')).toEqual({
      valid: false,
      needsUpgrade: false,
    });
  });
});
