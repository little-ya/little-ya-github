import { BadRequestException } from '@nestjs/common';

export interface ValidatedImageFile {
  extension: 'jpg' | 'png' | 'gif' | 'webp';
  mimeType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
}

interface ImageFileInput {
  buffer?: Buffer;
  mimetype?: string;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function detectImageType(buffer: Buffer): ValidatedImageFile | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return { extension: 'jpg', mimeType: 'image/jpeg' };
  }

  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    return { extension: 'png', mimeType: 'image/png' };
  }

  if (buffer.length >= 6) {
    const gifHeader = buffer.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return { extension: 'gif', mimeType: 'image/gif' };
    }
  }

  if (buffer.length >= 12) {
    const riff = buffer.subarray(0, 4).toString('ascii');
    const webp = buffer.subarray(8, 12).toString('ascii');
    if (riff === 'RIFF' && webp === 'WEBP') {
      return { extension: 'webp', mimeType: 'image/webp' };
    }
  }

  return null;
}

export function validateImageFile(file: ImageFileInput): ValidatedImageFile {
  if (!file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('图片文件不能为空');
  }

  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw new BadRequestException(
      '仅支持有效的 JPEG、PNG、GIF 或 WebP 图片文件',
    );
  }

  const declaredMime = (file.mimetype ?? '').toLowerCase();
  const normalizedMime =
    declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;

  if (normalizedMime !== detected.mimeType) {
    throw new BadRequestException('图片 MIME 类型与文件真实格式不匹配');
  }

  return detected;
}
