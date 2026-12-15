import { isSafePhotoUrl } from './is-safe-photo-url.validator.js';

describe('isSafePhotoUrl', () => {
  it('accepts valid site-relative paths and http/https URLs', () => {
    expect(isSafePhotoUrl('/uploads/products/2026-12/sample.png')).toBe(true);
    expect(isSafePhotoUrl('/public/02.jpg')).toBe(true);
    expect(isSafePhotoUrl('https://cdn.example.com/img/1.webp')).toBe(true);
    expect(isSafePhotoUrl('http://127.0.0.1:9000/bucket/a.jpg?v=1')).toBe(true);
  });

  it('rejects empty, bare root, path traversal, backslash, control chars, credentials, and malformed URLs', () => {
    for (const bad of [
      '',
      '/',
      '//evil.example/a.png',
      '/%2Fevil.example/a.png',
      '/\\evil.example/a.png',
      '/uploads/a\\b.png',
      '/uploads/../secret.png',
      '/uploads/%2e%2e/secret.png',
      '/uploads/./a.png',
      '/uploads/a\nb.png',
      '/uploads/a b.png',
      'https:///',
      'https://#',
      'http://[',
      'https://host:bad/image.png',
      'https:///images/foo.png',
      'http://:80',
      'http://user:pass@example.com/a.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'ftp://example.com/a.png',
      'relative/without-leading-slash.png',
    ]) {
      expect(isSafePhotoUrl(bad)).toBe(false);
    }
  });
});
