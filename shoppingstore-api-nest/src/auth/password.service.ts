import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;
const BCRYPT_PREFIX_RE = /^\$2[aby]\$/;
const MD5_HEX_RE = /^[a-f0-9]{32}$/i;

export interface PasswordVerifyResult {
  valid: boolean;
  needsUpgrade: boolean;
}

@Injectable()
export class PasswordService {
  async hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_ROUNDS);
  }

  async verify(plain: string, stored: string): Promise<PasswordVerifyResult> {
    if (!stored) {
      return { valid: false, needsUpgrade: false };
    }

    if (BCRYPT_PREFIX_RE.test(stored)) {
      const valid = await bcrypt.compare(plain, stored);
      return { valid, needsUpgrade: false };
    }

    if (MD5_HEX_RE.test(stored)) {
      const candidate = createHash('md5').update(plain).digest('hex');
      const valid = timingSafeEqual(
        Buffer.from(candidate, 'utf8'),
        Buffer.from(stored.toLowerCase(), 'utf8'),
      );
      return { valid, needsUpgrade: valid };
    }

    return { valid: false, needsUpgrade: false };
  }
}
