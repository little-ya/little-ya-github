import { BadRequestException } from '@nestjs/common';
import { validateImageFile } from './image-file.validator.js';

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary');
const WEBP_BYTES = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary');

describe('validateImageFile', () => {
  it('accepts valid JPEG, PNG, GIF, and WebP buffers with matching MIME types', () => {
    expect(
      validateImageFile({ buffer: JPEG_BYTES, mimetype: 'image/jpeg' }),
    ).toEqual({ extension: 'jpg', mimeType: 'image/jpeg' });
    expect(
      validateImageFile({ buffer: PNG_BYTES, mimetype: 'image/png' }),
    ).toEqual({ extension: 'png', mimeType: 'image/png' });
    expect(
      validateImageFile({ buffer: GIF_BYTES, mimetype: 'image/gif' }),
    ).toEqual({ extension: 'gif', mimeType: 'image/gif' });
    expect(
      validateImageFile({ buffer: WEBP_BYTES, mimetype: 'image/webp' }),
    ).toEqual({ extension: 'webp', mimeType: 'image/webp' });
  });

  it('rejects empty buffers, spoofed extensions, SVG/HTML, and mismatched MIME vs magic bytes', () => {
    expect(() =>
      validateImageFile({ buffer: Buffer.alloc(0), mimetype: 'image/png' }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateImageFile({
        buffer: Buffer.from('<svg><script>alert(1)</script></svg>'),
        mimetype: 'image/svg+xml',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateImageFile({
        buffer: Buffer.from('plain text disguised as jpeg'),
        mimetype: 'image/jpeg',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      validateImageFile({
        buffer: PNG_BYTES,
        mimetype: 'image/jpeg',
      }),
    ).toThrow(BadRequestException);
  });
});
