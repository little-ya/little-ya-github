import { ConfigService } from '@nestjs/config';
import type { JwtSignOptions } from '@nestjs/jwt';

const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_JWT_EXPIRES_IN = '24h';

export interface JwtRuntimeConfig {
  secret: string;
  expiresIn: NonNullable<JwtSignOptions['expiresIn']>;
}

export function readJwtConfig(config: ConfigService): JwtRuntimeConfig {
  const secret = config.get<string>('JWT_SECRET');
  if (typeof secret !== 'string' || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`,
    );
  }

  const rawExpiresIn = config.get<string>('JWT_EXPIRES_IN')?.trim();
  const expiresIn = (
    rawExpiresIn && rawExpiresIn.length > 0
      ? rawExpiresIn
      : DEFAULT_JWT_EXPIRES_IN
  ) as NonNullable<JwtSignOptions['expiresIn']>;

  return { secret, expiresIn };
}
