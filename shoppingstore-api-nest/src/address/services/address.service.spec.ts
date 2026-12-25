import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  AddressRecord,
  AddressRepository,
} from '../repositories/address.repository.js';
import { AddressService } from './address.service.js';

function makeAddressRecord(overrides?: Partial<AddressRecord>): AddressRecord {
  return {
    id: 1,
    user_id: 10,
    receiver_name: '张三',
    receiver_phone: '13800138000',
    is_default_address: true,
    is_checked: false,
    province: '广东省',
    city: '深圳市',
    area: '南山区',
    address_detail: '科技园 88 号',
    create_at: new Date('2026-12-25T02:00:00Z'),
    update_at: new Date('2026-12-25T03:00:00Z'),
    ...overrides,
  };
}

describe('AddressService', () => {
  let repo: {
    findActiveByUser: ReturnType<typeof vi.fn>;
    findActiveById: ReturnType<typeof vi.fn>;
    findDefaultByUser: ReturnType<typeof vi.fn>;
    findCheckedByUser: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    setDefault: ReturnType<typeof vi.fn>;
    setChecked: ReturnType<typeof vi.fn>;
    softDelete: ReturnType<typeof vi.fn>;
  };
  let service: AddressService;

  beforeEach(() => {
    repo = {
      findActiveByUser: vi.fn(),
      findActiveById: vi.fn(),
      findDefaultByUser: vi.fn(),
      findCheckedByUser: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      setDefault: vi.fn(),
      setChecked: vi.fn(),
      softDelete: vi.fn(),
    };
    service = new AddressService(repo as unknown as AddressRepository);
  });

  it('findAll 映射为外部 AddressDto 且不暴露内部 user_id 字段', async () => {
    repo.findActiveByUser.mockResolvedValueOnce([
      makeAddressRecord({ id: 1, update_at: null }),
    ]);

    const result = await service.findAll(10);

    expect(result).toEqual([
      {
        id: 1,
        receiver_name: '张三',
        receiver_phone: '13800138000',
        is_default_address: true,
        is_checked: false,
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        create_at: '2026-12-25T02:00:00.000Z',
        update_at: null,
      },
    ]);
    expect(result[0]).not.toHaveProperty('user_id');
  });

  it('findDefault 与 findChecked 无记录时返回 null，有记录时返回映射 DTO', async () => {
    repo.findDefaultByUser.mockResolvedValueOnce(null);
    await expect(service.findDefault(10)).resolves.toBeNull();

    repo.findCheckedByUser.mockResolvedValueOnce(
      makeAddressRecord({ id: 2, is_checked: true }),
    );
    await expect(service.findChecked(10)).resolves.toMatchObject({
      id: 2,
      is_checked: true,
    });
  });

  it('findById 不存在或非本人时抛出 NotFoundException', async () => {
    repo.findActiveById.mockResolvedValueOnce(null);
    await expect(service.findById(10, 999)).rejects.toThrow(NotFoundException);

    repo.findActiveById.mockResolvedValueOnce(makeAddressRecord({ id: 3 }));
    await expect(service.findById(10, 3)).resolves.toMatchObject({ id: 3 });
  });

  it('create 未传布尔标志时默认为 false 并透传仓储结果', async () => {
    repo.create.mockResolvedValueOnce(
      makeAddressRecord({
        id: 4,
        is_default_address: false,
        is_checked: false,
      }),
    );

    const created = await service.create(10, {
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 88 号',
    });

    expect(repo.create).toHaveBeenCalledWith({
      userId: 10,
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 88 号',
      is_default_address: false,
      is_checked: false,
    });
    expect(created.id).toBe(4);
  });

  it('update 拒绝空更新体，合法更新透传给仓储', async () => {
    await expect(service.update(10, 1, {})).rejects.toThrow(
      BadRequestException,
    );
    expect(repo.update).not.toHaveBeenCalled();

    repo.update.mockResolvedValueOnce(
      makeAddressRecord({ id: 1, receiver_name: '李四' }),
    );
    const updated = await service.update(10, 1, { receiver_name: '李四' });
    expect(repo.update).toHaveBeenCalledWith({
      userId: 10,
      addressId: 1,
      receiver_name: '李四',
    });
    expect(updated.receiver_name).toBe('李四');
  });

  it('setDefault、setChecked 与 remove 正确透传结果与 404 异常', async () => {
    repo.setDefault.mockResolvedValueOnce(
      makeAddressRecord({ id: 5, is_default_address: true }),
    );
    await expect(service.setDefault(10, 5)).resolves.toMatchObject({
      id: 5,
      is_default_address: true,
    });

    repo.setChecked.mockResolvedValueOnce(
      makeAddressRecord({ id: 6, is_checked: true }),
    );
    await expect(service.setChecked(10, 6)).resolves.toMatchObject({
      id: 6,
      is_checked: true,
    });

    repo.softDelete.mockResolvedValueOnce(true);
    await expect(service.remove(10, 5)).resolves.toEqual({
      id: 5,
      deleted: true,
    });

    repo.softDelete.mockResolvedValueOnce(false);
    await expect(service.remove(10, 999)).rejects.toThrow(NotFoundException);
  });
});
