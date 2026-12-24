import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  buildS3PublicBaseUrl,
  MAX_STORED_FILE_URL_LENGTH,
  readStorageConfig,
  type S3StorageConfig,
} from './storage-config.js';
import type {
  StorageSaveInput,
  StorageService,
  StoredFile,
} from './storage.interface.js';

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXT_PATTERN = /^[a-z0-9]{2,8}$/;
const SAFE_KEY_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

export const S3_CLIENT = Symbol('S3_CLIENT');

export interface S3ClientLike {
  send(command: PutObjectCommand | DeleteObjectCommand): Promise<unknown>;
  destroy?(): void;
}

function isNotFoundS3Error(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const candidate = error as {
    name?: unknown;
    Code?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return (
    candidate.name === 'NoSuchKey' ||
    candidate.name === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

/**
 * S3 兼容对象存储实现（默认用于对接 MinIO）。
 * 支持容器内 `S3_ENDPOINT` 与对外 `S3_PUBLIC_ENDPOINT` 分离，便于 Docker 网络内上传、浏览器直连读取。
 */
@Injectable()
export class S3StorageService implements StorageService, OnModuleDestroy {
  private readonly logger = new Logger(S3StorageService.name);
  private readonly s3Config: S3StorageConfig;
  private readonly publicBaseUrl: string;
  private readonly client: S3ClientLike;
  private readonly ownsClient: boolean;

  constructor(
    config: ConfigService,
    @Optional()
    @Inject(S3_CLIENT)
    client?: S3ClientLike,
  ) {
    const storageConfig = readStorageConfig(config);
    if (storageConfig.driver !== 's3') {
      throw new Error(
        'S3StorageService requires STORAGE_DRIVER=s3 with valid S3_* configuration',
      );
    }

    this.s3Config = storageConfig.s3;
    this.publicBaseUrl = buildS3PublicBaseUrl(this.s3Config);
    if (client) {
      this.client = client;
      this.ownsClient = false;
    } else {
      this.client = new S3Client({
        region: this.s3Config.region,
        endpoint: this.s3Config.endpoint,
        forcePathStyle: this.s3Config.forcePathStyle,
        credentials: {
          accessKeyId: this.s3Config.accessKey,
          secretAccessKey: this.s3Config.secretKey,
        },
      });
      this.ownsClient = true;
    }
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
    const url = `${this.publicBaseUrl}/${key}`;
    if (url.length > MAX_STORED_FILE_URL_LENGTH) {
      throw new Error(
        `存储文件访问地址超出最大长度限制 (${MAX_STORED_FILE_URL_LENGTH})`,
      );
    }

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.s3Config.bucket,
          Key: key,
          Body: input.buffer,
          ContentType: input.mimeType,
        }),
      );
    } catch (error) {
      // 上传超时或连接中断时对象可能已落盘，尝试补偿删除避免残留公开可读孤儿对象，且不掩盖原始异常
      try {
        await this.delete(key);
      } catch (cleanupError) {
        this.logger.warn(
          `S3 上传失败后清理残留对象失败 (${key}): ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`,
        );
      }
      throw error;
    }

    return {
      key,
      url,
    };
  }

  async delete(key: string): Promise<void> {
    const safeKey = this.validateKey(key);
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.s3Config.bucket,
          Key: safeKey,
        }),
      );
    } catch (error) {
      if (isNotFoundS3Error(error)) {
        return;
      }
      throw error;
    }
  }

  onModuleDestroy(): void {
    if (this.ownsClient) {
      this.client.destroy?.();
    }
  }

  private validateKey(rawKey: string): string {
    if (
      !rawKey ||
      rawKey.includes('\\') ||
      rawKey.startsWith('/') ||
      rawKey.includes('..') ||
      rawKey.includes('\0')
    ) {
      throw new Error('非法存储路径');
    }

    const segments = rawKey.split('/');
    if (
      segments.some(
        (segment) =>
          segment.length === 0 ||
          segment === '.' ||
          !SAFE_KEY_SEGMENT_PATTERN.test(segment),
      )
    ) {
      throw new Error('非法存储路径');
    }

    return rawKey;
  }
}
