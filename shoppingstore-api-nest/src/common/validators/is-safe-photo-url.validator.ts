import { registerDecorator, type ValidationOptions } from 'class-validator';

const CONTROL_OR_WHITESPACE_PATTERN = /[\s\p{Cc}]/u;

export function isSafePhotoUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > 255) {
    return false;
  }

  if (CONTROL_OR_WHITESPACE_PATTERN.test(value) || value.includes('\\')) {
    return false;
  }

  // URL 会把 https:///images/a.png 自动补成以 images 为主机名的地址。
  if (/^https?:\/\/[^/]/i.test(value)) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return false;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (
      parsed.hostname.length === 0 ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return false;
    }
    return true;
  }

  // 站内相对路径：必须以单 "/" 开头，不能为 "/" 或含 "."/".." 路径段（含百分号编码形式）
  if (!value.startsWith('/') || value.startsWith('//')) {
    return false;
  }

  const pathOnly = value.split(/[?#]/, 1)[0];
  if (pathOnly === '/') {
    return false;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathOnly);
  } catch {
    return false;
  }

  if (
    decodedPath.startsWith('//') ||
    CONTROL_OR_WHITESPACE_PATTERN.test(decodedPath) ||
    decodedPath.includes('\\')
  ) {
    return false;
  }

  const rawSegments = pathOnly.split('/').filter(Boolean);
  const decodedSegments = decodedPath.split('/').filter(Boolean);
  if (rawSegments.length === 0 || decodedSegments.length === 0) {
    return false;
  }

  const hasUnsafeSegment = (segments: string[]) =>
    segments.some((segment) => segment === '.' || segment === '..');

  return !hasUnsafeSegment(rawSegments) && !hasUnsafeSegment(decodedSegments);
}

export function IsSafePhotoUrl(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isSafePhotoUrl',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: '图片地址必须为合法的站内相对路径或 http/https 链接',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return isSafePhotoUrl(value);
        },
      },
    });
  };
}
