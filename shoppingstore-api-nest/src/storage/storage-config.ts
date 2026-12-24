import { isIP } from 'node:net';
import path from 'node:path';
import type { ConfigService } from '@nestjs/config';

export type StorageDriver = 'local' | 's3';

export const DEFAULT_UPLOAD_DIR = './uploads';
export const DEFAULT_UPLOAD_PUBLIC_PREFIX = '/uploads';
export const DEFAULT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
export const MAX_ALLOWED_FILE_SIZE_BYTES = 20 * 1024 * 1024;
export const DEFAULT_S3_REGION = 'us-east-1';
/** 对齐 photo_info.img_url VARCHAR(255) 列宽 */
export const MAX_STORED_FILE_URL_LENGTH = 255;
/** 为 "<folder>/<YYYY-MM>/<uuid>.<ext>" 预留的最小对象键长度（如 products/2026-12/<36>.webp = 59） */
const MIN_RESERVED_OBJECT_KEY_LENGTH = 64;

const SAFE_PUBLIC_PREFIX_PATTERN = /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/;
const MAX_PUBLIC_PREFIX_LENGTH = 128;
const SAFE_BUCKET_PATTERN = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const SAFE_REGION_PATTERN = /^[a-z0-9-]+$/i;

export interface S3StorageConfig {
  endpoint: string;
  publicEndpoint: string;
  bucket: string;
  region: string;
  accessKey: string;
  secretKey: string;
  forcePathStyle: boolean;
}

export interface LocalStorageConfig {
  driver: 'local';
  uploadDir: string;
  publicPrefix: string;
  maxFileSizeBytes: number;
}

export interface S3ResolvedStorageConfig {
  driver: 's3';
  maxFileSizeBytes: number;
  s3: S3StorageConfig;
}

export type StorageConfig = LocalStorageConfig | S3ResolvedStorageConfig;

function stripIpv6Brackets(hostname: string): string {
  return hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
}

function isDomainHostname(endpoint: string): boolean {
  const parsed = new URL(endpoint);
  const bareHost = stripIpv6Brackets(parsed.hostname).toLowerCase();
  if (bareHost === 'localhost' || isIP(bareHost) !== 0) {
    return false;
  }
  return true;
}

export function buildS3PublicBaseUrl(s3: S3StorageConfig): string {
  if (s3.forcePathStyle) {
    return `${s3.publicEndpoint}/${s3.bucket}`;
  }

  const parsed = new URL(s3.publicEndpoint);
  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${s3.bucket}.${parsed.host}${normalizedPath}`;
}

function parseHttpEndpoint(raw: string, envName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${envName} must be a valid http:// or https:// URL`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${envName} must use http:// or https://`);
  }
  if (!parsed.hostname) {
    throw new Error(`${envName} must include a hostname`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${envName} must not embed credentials`);
  }
  if (parsed.search || parsed.hash) {
    throw new Error(`${envName} must not contain query parameters or a hash`);
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

function parseBooleanFlag(
  raw: string | undefined,
  fallback: boolean,
  envName: string,
): boolean {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }
  throw new Error(`${envName} must be "true" or "false"`);
}

function readS3Config(config: ConfigService): S3StorageConfig {
  const rawEndpoint = config.get<string>('S3_ENDPOINT')?.trim();
  if (!rawEndpoint) {
    throw new Error('S3_ENDPOINT is required when STORAGE_DRIVER=s3');
  }
  const endpoint = parseHttpEndpoint(rawEndpoint, 'S3_ENDPOINT');

  const rawPublicEndpoint = config.get<string>('S3_PUBLIC_ENDPOINT')?.trim();
  const publicEndpoint = rawPublicEndpoint
    ? parseHttpEndpoint(rawPublicEndpoint, 'S3_PUBLIC_ENDPOINT')
    : endpoint;

  const bucket = config.get<string>('S3_BUCKET')?.trim();
  if (!bucket || !SAFE_BUCKET_PATTERN.test(bucket) || bucket.includes('..')) {
    throw new Error(
      'S3_BUCKET must be a valid 3-63 character lowercase S3 bucket name',
    );
  }

  const region = config.get<string>('S3_REGION')?.trim() || DEFAULT_S3_REGION;
  if (!SAFE_REGION_PATTERN.test(region)) {
    throw new Error('S3_REGION contains invalid characters');
  }

  const accessKey = config.get<string>('S3_ACCESS_KEY')?.trim();
  if (!accessKey) {
    throw new Error('S3_ACCESS_KEY is required when STORAGE_DRIVER=s3');
  }

  const secretKey = config.get<string>('S3_SECRET_KEY')?.trim();
  if (!secretKey) {
    throw new Error('S3_SECRET_KEY is required when STORAGE_DRIVER=s3');
  }

  const forcePathStyle = parseBooleanFlag(
    config.get<string>('S3_FORCE_PATH_STYLE'),
    true,
    'S3_FORCE_PATH_STYLE',
  );

  if (
    !forcePathStyle &&
    (!isDomainHostname(endpoint) || !isDomainHostname(publicEndpoint))
  ) {
    throw new Error(
      'S3_FORCE_PATH_STYLE=false requires domain hostnames for S3_ENDPOINT and S3_PUBLIC_ENDPOINT (IP addresses and localhost are not supported)',
    );
  }

  const s3Config: S3StorageConfig = {
    endpoint,
    publicEndpoint,
    bucket,
    region,
    accessKey,
    secretKey,
    forcePathStyle,
  };

  const publicBaseUrl = buildS3PublicBaseUrl(s3Config);
  if (
    publicBaseUrl.length + 1 + MIN_RESERVED_OBJECT_KEY_LENGTH >
    MAX_STORED_FILE_URL_LENGTH
  ) {
    throw new Error(
      `S3_PUBLIC_ENDPOINT and S3_BUCKET base URL is too long to fit within VARCHAR(${MAX_STORED_FILE_URL_LENGTH})`,
    );
  }

  return s3Config;
}

function readMaxFileSizeBytes(config: ConfigService): number {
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
  return maxFileSizeBytes;
}

export function readStorageConfig(config: ConfigService): StorageConfig {
  const rawDriver = config.get<string>('STORAGE_DRIVER')?.trim().toLowerCase();
  let driver: StorageDriver;

  if (rawDriver) {
    if (rawDriver !== 'local' && rawDriver !== 's3') {
      throw new Error('STORAGE_DRIVER must be "local" or "s3"');
    }
    driver = rawDriver;
  } else {
    const hasS3Hint = Boolean(
      config.get<string>('S3_ENDPOINT')?.trim() ||
      config.get<string>('S3_BUCKET')?.trim(),
    );
    driver = hasS3Hint ? 's3' : 'local';
  }

  const maxFileSizeBytes = readMaxFileSizeBytes(config);

  if (driver === 's3') {
    return {
      driver: 's3',
      maxFileSizeBytes,
      s3: readS3Config(config),
    };
  }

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

  return {
    driver: 'local',
    uploadDir,
    publicPrefix,
    maxFileSizeBytes,
  };
}
