import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  readStorageConfig,
  type LocalStorageConfig,
} from './storage-config.js';
import type {
  StorageSaveInput,
  StorageService,
  StoredFile,
} from './storage.interface.js';

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXT_PATTERN = /^[a-z0-9]{2,8}$/;

export const LOCAL_FILE_WRITER = Symbol('LOCAL_FILE_WRITER');
export type LocalFileWriter = (filePath: string, data: Buffer) => Promise<void>;

/**
 * 本地磁盘存储实现（用于本地无 MinIO 开发及离线单测/E2E）。
 * 生产与 Docker Compose 环境可通过 STORAGE_DRIVER=s3 切换至 S3StorageService，业务层无需改动。
 */
@Injectable()
export class LocalStorageService implements StorageService {
  private readonly logger = new Logger(LocalStorageService.name);
  private readonly storageConfig: LocalStorageConfig;
  private readonly writeFileFn: LocalFileWriter;

  constructor(
    config: ConfigService,
    @Optional()
    @Inject(LOCAL_FILE_WRITER)
    writeFileFn?: LocalFileWriter,
  ) {
    const parsedConfig = readStorageConfig(config);
    if (parsedConfig.driver !== 'local') {
      throw new Error('LocalStorageService requires STORAGE_DRIVER=local');
    }
    this.storageConfig = parsedConfig;
    this.writeFileFn =
      writeFileFn ?? ((filePath, data) => writeFile(filePath, data));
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
    try {
      await this.writeFileFn(fullPath, input.buffer);
    } catch (error) {
      // 磁盘写满或写入中断时主动清理可能残留的半截文件，且不掩盖原始 I/O 异常
      try {
        await this.delete(key);
      } catch (cleanupError) {
        this.logger.warn(
          `写入失败后清理残留文件失败 (${key}): ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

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
