import path from 'node:path';
import type { ConfigService } from '@nestjs/config';

export const DEFAULT_UPLOAD_DIR = './uploads';
export const DEFAULT_UPLOAD_PUBLIC_PREFIX = '/uploads';
export const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_ALLOWED_FILE_SIZE_BYTES = 20 * 1024 * 1024;
const SAFE_PUBLIC_PREFIX_PATTERN = /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/;
const MAX_PUBLIC_PREFIX_LENGTH = 128;

export interface StorageConfig {
  uploadDir: string;
  publicPrefix: string;
  maxFileSizeBytes: number;
}

export function readStorageConfig(config: ConfigService): StorageConfig {
  const rawDir = config.get<string>('UPLOAD_DIR')?.trim();
  const uploadDir = path.resolve(
    process.cwd(),
    rawDir && rawDir.length > 0 ? rawDir : DEFAULT_UPLOAD_DIR,
  );

  const rawPrefix =
    config.get<string>('UPLOAD_PUBLIC_PREFIX')?.trim() ||
    DEFAULT_UPLOAD_PUBLIC_PREFIX;
  const publicPrefix = rawPrefix.replace(/\/+$/, '');
  if (
    publicPrefix.length === 0 ||
    publicPrefix.length > MAX_PUBLIC_PREFIX_LENGTH ||
    !SAFE_PUBLIC_PREFIX_PATTERN.test(publicPrefix)
  ) {
    throw new Error(
      `UPLOAD_PUBLIC_PREFIX must match "/<segment>(/<segment>)*" with length <= ${MAX_PUBLIC_PREFIX_LENGTH}`,
    );
  }

  const rawMaxSize = config.get<string>('UPLOAD_MAX_FILE_SIZE_BYTES')?.trim();
  let maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES;
  if (rawMaxSize !== undefined && rawMaxSize !== '') {
    const parsed = Number(rawMaxSize);
    if (
      !Number.isInteger(parsed) ||
      parsed <= 0 ||
      parsed > MAX_ALLOWED_FILE_SIZE_BYTES
    ) {
      throw new Error(
        `UPLOAD_MAX_FILE_SIZE_BYTES must be a positive integer <= ${MAX_ALLOWED_FILE_SIZE_BYTES}`,
      );
    }
    maxFileSizeBytes = parsed;
  }

  return {
    uploadDir,
    publicPrefix,
    maxFileSizeBytes,
  };
}
