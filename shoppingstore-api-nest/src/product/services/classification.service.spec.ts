import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type {
  ClassificationRecord,
  ClassificationRepository,
} from '../repositories/classification.repository.js';
import { ClassificationService } from './classification.service.js';

function makeRecord(
  id: number,
  product_type: string,
  parent_id: number | null = null,
  sort = 0,
): ClassificationRecord {
  return {
    id,
    product_type,
    parent_id,
    sort,
    create_at: new Date('2024-01-01T00:00:00Z'),
    update_at: null,
  };
}

describe('ClassificationService', () => {
  let repo: {
    findAllActive: ReturnType<typeof vi.fn>;
    findPage: ReturnType<typeof vi.fn>;
    findActiveById: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    updateActive: ReturnType<typeof vi.fn>;
    softDeleteIfUnused: ReturnType<typeof vi.fn>;
  };
  let service: ClassificationService;

  beforeEach(() => {
    repo = {
      findAllActive: vi.fn(),
      findPage: vi.fn(),
      findActiveById: vi.fn(),
      create: vi.fn(),
      updateActive: vi.fn(),
      softDeleteIfUnused: vi.fn(),
    };
    service = new ClassificationService(
      repo as unknown as ClassificationRepository,
    );
  });

  it('rejects conflicting root_only=true and non-zero parent_id query', async () => {
    await expect(
      service.findPage({ root_only: true, parent_id: 2 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates parent_id exists when creating a child classification', async () => {
    repo.findActiveById.mockResolvedValueOnce(null);

    await expect(
      service.create({ product_type: '手机', parent_id: 999 }, 1),
    ).rejects.toThrow(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('rejects empty PATCH payload and missing parent_id on update with 400', async () => {
    await expect(service.update(1, {}, 1)).rejects.toThrow(BadRequestException);

    repo.findActiveById.mockResolvedValueOnce(makeRecord(1, '数码', null));
    repo.findAllActive.mockResolvedValueOnce([makeRecord(1, '数码', null)]);

    await expect(service.update(1, { parent_id: 999 }, 1)).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.updateActive).not.toHaveBeenCalled();
  });

  it('prevents self-parenting and ancestor cycles on PATCH', async () => {
    repo.findActiveById.mockResolvedValue(makeRecord(1, '数码', null));
    await expect(service.update(1, { parent_id: 1 }, 1)).rejects.toThrow(
      BadRequestException,
    );

    // 1 -> 2 -> 3, moving 1 under 3 must fail
    repo.findActiveById.mockResolvedValueOnce(makeRecord(1, '数码', null));
    repo.findAllActive.mockResolvedValueOnce([
      makeRecord(1, '数码', null),
      makeRecord(2, '手机', 1),
      makeRecord(3, '安卓手机', 2),
    ]);

    await expect(service.update(1, { parent_id: 3 }, 1)).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.updateActive).not.toHaveBeenCalled();
  });

  it('propagates 409 Conflict when transactional softDeleteIfUnused detects children or products', async () => {
    repo.softDeleteIfUnused.mockRejectedValueOnce(
      new ConflictException('该分类下存在未删除的子分类，无法删除'),
    );

    await expect(service.remove(1, 10)).rejects.toThrow(ConflictException);
  });

  it('throws 404 when target classification does not exist on findById/update/remove', async () => {
    repo.findActiveById.mockResolvedValue(null);
    repo.softDeleteIfUnused.mockRejectedValueOnce(
      new NotFoundException('商品分类不存在'),
    );

    await expect(service.findById(404)).rejects.toThrow(NotFoundException);
    await expect(service.remove(404, 1)).rejects.toThrow(NotFoundException);

    repo.findActiveById.mockResolvedValueOnce(makeRecord(1, '数码', null));
    repo.updateActive.mockResolvedValueOnce(null);
    await expect(
      service.update(1, { product_type: '新名称' }, 1),
    ).rejects.toThrow(NotFoundException);
  });
});
