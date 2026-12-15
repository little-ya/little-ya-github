import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readStorageConfig, type StorageConfig } from './storage-config.js';
import type {
  StorageSaveInput,
  StorageService,
  StoredFile,
} from './storage.interface.js';

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXT_PATTERN = /^[a-z0-9]{2,8}$/;

/**
 * 本地磁盘存储实现。
 * TODO(minio): 第 6 周引入 Docker Compose 时新增 S3StorageService 对接 MinIO，
 * 并在 StorageModule 中替换 STORAGE_SERVICE Provider 绑定，业务层无需改动。
 */
@Injectable()
export class LocalStorageService implements StorageService {
  private readonly storageConfig: StorageConfig;

  constructor(config: ConfigService) {
    this.storageConfig = readStorageConfig(config);
  }

  async save(input: StorageSaveInput): Promise<StoredFile> {
    if (
      !SAFE_SEGMENT_PATTERN.test(input.folder) ||
      !SAFE_EXT_PATTERN.test(input.extension)
    ) {
      throw new Error('非法存储路径');
    }

    const now = new Date();
    const yearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const key = `${input.folder}/${yearMonth}/${randomUUID()}.${input.extension}`;
    const fullPath = this.resolveSafePath(key);

    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.buffer);

    return {
      key,
      url: `${this.storageConfig.publicPrefix}/${key}`,
    };
  }

  async delete(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    try {
      await unlink(fullPath);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'ENOENT'
      ) {
        return;
      }
      throw error;
    }
  }

  private resolveSafePath(relativeKey: string): string {
    const normalized = relativeKey.replace(/\\/g, '/');
    if (
      normalized.startsWith('/') ||
      normalized.includes('..') ||
      normalized.includes('\0')
    ) {
      throw new Error('非法存储路径');
    }

    const rootDir = this.storageConfig.uploadDir;
    const resolved = path.resolve(rootDir, normalized);
    const prefix = rootDir.endsWith(path.sep)
      ? rootDir
      : `${rootDir}${path.sep}`;

    if (!resolved.startsWith(prefix)) {
      throw new Error('非法存储路径');
    }

    return resolved;
  }
}
