import { createHash, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import bcrypt from 'bcryptjs';
import {
  BCRYPT_MAX_PASSWORD_UTF8_BYTES,
  isWithinMaxUtf8Bytes,
} from '../common/validators/max-utf8-bytes.validator.js';

const BCRYPT_ROUNDS = 10;
const BCRYPT_PREFIX_RE = /^\$2[aby]\$/;
const MD5_HEX_RE = /^[a-f0-9]{32}$/i;

export interface PasswordVerifyResult {
  valid: boolean;
  needsUpgrade: boolean;
}

@Injectable()
export class PasswordService {
  private readonly legacyMd5Salt: string;

  constructor(@Optional() config?: ConfigService) {
    this.legacyMd5Salt = config?.get<string>('LEGACY_MD5_SALT') ?? '';
  }

  async hash(plain: string): Promise<string> {
    if (!isWithinMaxUtf8Bytes(plain, BCRYPT_MAX_PASSWORD_UTF8_BYTES)) {
      throw new BadRequestException('密码 UTF-8 字节长度不能超过 72 字节');
    }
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
      const candidate = createHash('md5')
        .update(`${plain}${this.legacyMd5Salt}`)
        .digest('hex');
      const valid = timingSafeEqual(
        Buffer.from(candidate, 'utf8'),
        Buffer.from(stored.toLowerCase(), 'utf8'),
      );
      // 超过 bcrypt 72 UTF-8 字节的历史 MD5 密码不自动升级，避免静默截断弱化认证
      return {
        valid,
        needsUpgrade:
          valid && isWithinMaxUtf8Bytes(plain, BCRYPT_MAX_PASSWORD_UTF8_BYTES),
      };
    }

    return { valid: false, needsUpgrade: false };
  }
}
