import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { S3StorageService, type S3ClientLike } from './s3-storage.service.js';

function createConfig(
  values: Record<string, string | undefined>,
): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

const BASE_S3_ENV: Record<string, string> = {
  STORAGE_DRIVER: 's3',
  S3_ENDPOINT: 'http://minio:9000',
  S3_PUBLIC_ENDPOINT: 'http://127.0.0.1:9000',
  S3_BUCKET: 'shoppingstore',
  S3_ACCESS_KEY: 'minioadmin',
  S3_SECRET_KEY: 'minioadmin123',
};

describe('S3StorageService', () => {
  it('uploads object with PutObjectCommand and builds path-style public URL', async () => {
    const send = vi.fn().mockResolvedValue({});
    const client: S3ClientLike = { send };
    const service = new S3StorageService(createConfig(BASE_S3_ENV), client);

    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const saved = await service.save({
      buffer: payload,
      extension: 'png',
      mimeType: 'image/png',
      folder: 'products',
    });

    expect(saved.key).toMatch(/^products\/\d{4}-\d{2}\/[0-9a-f-]+\.png$/);
    expect(saved.url).toBe(`http://127.0.0.1:9000/shoppingstore/${saved.key}`);

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect((command as PutObjectCommand).input).toEqual({
      Bucket: 'shoppingstore',
      Key: saved.key,
      Body: payload,
      ContentType: 'image/png',
    });
  });

  it('builds virtual-hosted public URL when S3_FORCE_PATH_STYLE=false', async () => {
    const send = vi.fn().mockResolvedValue({});
    const service = new S3StorageService(
      createConfig({
        ...BASE_S3_ENV,
        S3_ENDPOINT: 'https://s3.example.com',
        S3_PUBLIC_ENDPOINT: 'https://s3.example.com',
        S3_FORCE_PATH_STYLE: 'false',
      }),
      { send },
    );

    const saved = await service.save({
      buffer: Buffer.from('img'),
      extension: 'webp',
      mimeType: 'image/webp',
      folder: 'products',
    });

    expect(saved.url).toBe(`https://shoppingstore.s3.example.com/${saved.key}`);
  });

  it('attempts best-effort cleanup via DeleteObjectCommand when PutObject fails', async () => {
    const putError = new Error('SocketTimeout');
    const send = vi
      .fn()
      .mockRejectedValueOnce(putError)
      .mockResolvedValueOnce({});
    const service = new S3StorageService(createConfig(BASE_S3_ENV), { send });

    await expect(
      service.save({
        buffer: Buffer.from('partial'),
        extension: 'png',
        mimeType: 'image/png',
        folder: 'products',
      }),
    ).rejects.toBe(putError);

    expect(send).toHaveBeenCalledTimes(2);
    const putCmd = send.mock.calls[0]?.[0] as PutObjectCommand;
    const deleteCmd = send.mock.calls[1]?.[0];
    expect(deleteCmd).toBeInstanceOf(DeleteObjectCommand);
    expect((deleteCmd as DeleteObjectCommand).input).toEqual({
      Bucket: 'shoppingstore',
      Key: putCmd.input.Key,
    });
  });

  it('warns and preserves original upload error when failure cleanup also fails', async () => {
    const putError = new Error('UploadAborted');
    const send = vi
      .fn()
      .mockRejectedValueOnce(putError)
      .mockRejectedValueOnce(new Error('DeleteUnavailable'));
    const service = new S3StorageService(createConfig(BASE_S3_ENV), { send });
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});

    try {
      await expect(
        service.save({
          buffer: Buffer.from('data'),
          extension: 'jpg',
          mimeType: 'image/jpeg',
          folder: 'products',
        }),
      ).rejects.toBe(putError);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('products/'));
    } finally {
      warn.mockRestore();
    }
  });

  it('rejects before uploading when the final URL would exceed VARCHAR(255)', async () => {
    const send = vi.fn();
    const service = new S3StorageService(
      createConfig({
        ...BASE_S3_ENV,
        S3_PUBLIC_ENDPOINT: `https://cdn.example.com/${'p'.repeat(140)}`,
      }),
      { send },
    );

    await expect(
      service.save({
        buffer: Buffer.from('x'),
        extension: 'png',
        mimeType: 'image/png',
        folder: 'f'.repeat(40),
      }),
    ).rejects.toThrow(/255/);
    expect(send).not.toHaveBeenCalled();
  });

  it('deletes object via DeleteObjectCommand and ignores 404/NoSuchKey idempotently', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce({
        name: 'NoSuchKey',
        $metadata: { httpStatusCode: 404 },
      });
    const service = new S3StorageService(createConfig(BASE_S3_ENV), { send });

    await service.delete('products/2026-12/sample.png');
    await expect(
      service.delete('products/2026-12/missing.png'),
    ).resolves.toBeUndefined();

    expect(send).toHaveBeenCalledTimes(2);
    const deleteCommand = send.mock.calls[0]?.[0];
    expect(deleteCommand).toBeInstanceOf(DeleteObjectCommand);
    expect((deleteCommand as DeleteObjectCommand).input).toEqual({
      Bucket: 'shoppingstore',
      Key: 'products/2026-12/sample.png',
    });
  });

  it('rethrows non-404 errors on delete', async () => {
    const send = vi.fn().mockRejectedValue(new Error('AccessDenied'));
    const service = new S3StorageService(createConfig(BASE_S3_ENV), { send });

    await expect(service.delete('products/2026-12/a.png')).rejects.toThrow(
      /AccessDenied/,
    );
  });

  it('rejects path traversal and invalid folder/extension/key inputs', async () => {
    const send = vi.fn();
    const service = new S3StorageService(createConfig(BASE_S3_ENV), { send });

    await expect(
      service.save({
        buffer: Buffer.from('x'),
        extension: 'png',
        mimeType: 'image/png',
        folder: '../secret',
      }),
    ).rejects.toThrow(/非法存储路径/);

    await expect(service.delete('../etc/passwd')).rejects.toThrow(
      /非法存储路径/,
    );
    await expect(service.delete('/leading/slash.png')).rejects.toThrow(
      /非法存储路径/,
    );
    await expect(service.delete('products//double.png')).rejects.toThrow(
      /非法存储路径/,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('fails fast when constructed without s3 driver configuration', () => {
    expect(() => new S3StorageService(createConfig({}))).toThrow(
      /STORAGE_DRIVER=s3/,
    );
  });

  it('does not destroy externally injected client, but destroys owned client', () => {
    const destroy = vi.fn();
    const injectedService = new S3StorageService(createConfig(BASE_S3_ENV), {
      send: vi.fn(),
      destroy,
    });
    injectedService.onModuleDestroy();
    expect(destroy).not.toHaveBeenCalled();

    const ownedService = new S3StorageService(createConfig(BASE_S3_ENV));
    expect(() => ownedService.onModuleDestroy()).not.toThrow();
  });
});
