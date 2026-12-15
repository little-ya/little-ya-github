import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { LocalStorageService } from './local-storage.service.js';

describe('LocalStorageService', () => {
  let tempDir: string;
  let config: ConfigService;
  let service: LocalStorageService;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nest-local-storage-'));
    config = {
      get: vi.fn((key: string) => {
        if (key === 'UPLOAD_DIR') return tempDir;
        if (key === 'UPLOAD_PUBLIC_PREFIX') return '/uploads';
        return undefined;
      }),
    } as unknown as ConfigService;
    service = new LocalStorageService(config);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('writes file bytes under folder/YYYY-MM/<uuid>.<ext> and returns public URL', async () => {
    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
    const saved = await service.save({
      buffer: payload,
      extension: 'png',
      mimeType: 'image/png',
      folder: 'products',
    });

    expect(saved.key).toMatch(/^products\/\d{4}-\d{2}\/[0-9a-f-]+\.png$/);
    expect(saved.url).toBe(`/uploads/${saved.key}`);

    const written = await readFile(path.join(tempDir, saved.key));
    expect(written.equals(payload)).toBe(true);
  });

  it('removes partially written file when disk write fails (e.g. ENOSPC)', async () => {
    const failingService = new LocalStorageService(config, async (filePath) => {
      // 模拟磁盘写满前已创建并写入部分字节，随后抛出 ENOSPC
      await writeFile(filePath, Buffer.from('partial'));
      const err = Object.assign(new Error('ENOSPC: no space left on device'), {
        code: 'ENOSPC',
      });
      throw err;
    });

    await expect(
      failingService.save({
        buffer: Buffer.from('full-image-data'),
        extension: 'png',
        mimeType: 'image/png',
        folder: 'products',
      }),
    ).rejects.toThrow(/ENOSPC/);

    const productsDir = path.join(tempDir, 'products');
    const monthDirs = await readdir(productsDir);
    for (const month of monthDirs) {
      const remaining = await readdir(path.join(productsDir, month));
      expect(remaining).toEqual([]);
    }
  });

  it('warns if partial file cleanup fails and preserves the original error', async () => {
    const original = new Error('write failed');
    const failingService = new LocalStorageService(config, async (filePath) => {
      // 用同名目录触发真实的 unlink 失败，不依赖运行用户的文件权限。
      await mkdir(filePath);
      throw original;
    });
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => {});
    try {
      await expect(
        failingService.save({
          buffer: Buffer.from('data'),
          extension: 'png',
          mimeType: 'image/png',
          folder: 'products',
        }),
      ).rejects.toBe(original);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('products/'));
    } finally {
      warn.mockRestore();
    }
  });

  it('deletes saved files and ignores missing files idempotently', async () => {
    const saved = await service.save({
      buffer: Buffer.from('abc'),
      extension: 'jpg',
      mimeType: 'image/jpeg',
      folder: 'products',
    });

    await service.delete(saved.key);
    await expect(service.delete(saved.key)).resolves.toBeUndefined();
  });

  it('rejects path traversal keys on save and delete', async () => {
    await expect(
      service.save({
        buffer: Buffer.from('x'),
        extension: 'png',
        mimeType: 'image/png',
        folder: '../../etc',
      }),
    ).rejects.toThrow(/非法存储路径/);

    await expect(service.delete('../../etc/passwd')).rejects.toThrow(
      /非法存储路径/,
    );
  });
});
