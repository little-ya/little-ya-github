import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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

  it('verifies legacy salted MD5 hash using LEGACY_MD5_SALT from config', async () => {
    const testSalt = 'sample-legacy-salt!';
    const saltedService = new PasswordService(
      new ConfigService({ LEGACY_MD5_SALT: testSalt }),
    );
    const saltedMd5 = createHash('md5')
      .update(`123456${testSalt}`)
      .digest('hex');
    const unsaltedMd5 = createHash('md5').update('123456').digest('hex');

    expect(await saltedService.verify('123456', saltedMd5)).toEqual({
      valid: true,
      needsUpgrade: true,
    });
    expect(await saltedService.verify('123456', unsaltedMd5)).toEqual({
      valid: false,
      needsUpgrade: false,
    });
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

  it('prevents bcrypt truncation on hash() and skips MD5 lazy upgrade when plain exceeds 72 UTF-8 bytes', async () => {
    const longCjk = '密'.repeat(25); // 75 UTF-8 bytes
    await expect(service.hash(longCjk)).rejects.toThrow(BadRequestException);

    const legacyMd5 = createHash('md5').update(longCjk).digest('hex');
    expect(await service.verify(longCjk, legacyMd5)).toEqual({
      valid: true,
      needsUpgrade: false,
    });
  });
});
