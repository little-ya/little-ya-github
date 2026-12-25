import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { MAX_USER_ADDRESSES } from '../address.constants.js';
import { AddressRepository, type AddressRecord } from './address.repository.js';

function makeAddressRecord(overrides?: Partial<AddressRecord>): AddressRecord {
  return {
    id: 1,
    user_id: 10,
    receiver_name: '张三',
    receiver_phone: '13800138000',
    is_default_address: false,
    is_checked: false,
    province: '广东省',
    city: '深圳市',
    area: '南山区',
    address_detail: '科技园 88 号',
    create_at: new Date('2026-12-25T02:00:00Z'),
    update_at: null,
    ...overrides,
  };
}

describe('AddressRepository', () => {
  let txMock: {
    $queryRaw: ReturnType<typeof vi.fn>;
    user_address: {
      count: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
  };
  let prismaMock: {
    $transaction: ReturnType<typeof vi.fn>;
    user_address: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
    };
  };
  let repo: AddressRepository;

  beforeEach(() => {
    txMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 10 }]),
      user_address: {
        count: vi.fn().mockResolvedValue(0),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prismaMock = {
      $transaction: vi.fn(async (fn: (tx: typeof txMock) => Promise<unknown>) =>
        fn(txMock),
      ),
      user_address: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
      },
    };
    repo = new AddressRepository(prismaMock as unknown as PrismaService);
  });

  it('按默认优先、选中次之、创建时间倒序查询当前用户有效地址', async () => {
    const rows = [makeAddressRecord({ id: 2, is_default_address: true })];
    prismaMock.user_address.findMany.mockResolvedValueOnce(rows);

    const result = await repo.findActiveByUser(10);

    expect(result).toEqual(rows);
    expect(prismaMock.user_address.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 10, is_del: false },
        orderBy: [
          { is_default_address: 'desc' },
          { is_checked: 'desc' },
          { create_at: 'desc' },
          { id: 'desc' },
        ],
      }),
    );
  });

  it('查询默认地址和当前选中地址时对历史多条脏数据按更新时间与 ID 倒序确定性返回', async () => {
    const defaultRow = makeAddressRecord({ id: 3, is_default_address: true });
    const checkedRow = makeAddressRecord({ id: 4, is_checked: true });
    prismaMock.user_address.findFirst
      .mockResolvedValueOnce(defaultRow)
      .mockResolvedValueOnce(checkedRow);

    await expect(repo.findDefaultByUser(10)).resolves.toEqual(defaultRow);
    await expect(repo.findCheckedByUser(10)).resolves.toEqual(checkedRow);

    expect(prismaMock.user_address.findFirst).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { user_id: 10, is_del: false, is_default_address: true },
        orderBy: [{ update_at: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(prismaMock.user_address.findFirst).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { user_id: 10, is_del: false, is_checked: true },
        orderBy: [{ update_at: 'desc' }, { id: 'desc' }],
      }),
    );
  });

  it('新增默认且选中的地址时先锁用户行，再清除同用户其他默认与选中标记，使用 ReadCommitted 事务', async () => {
    const created = makeAddressRecord({
      id: 9,
      is_default_address: true,
      is_checked: true,
    });
    txMock.user_address.create.mockResolvedValueOnce(created);

    const result = await repo.create({
      userId: 10,
      receiver_name: '张三',
      receiver_phone: '13800138000',
      province: '广东省',
      city: '深圳市',
      area: '南山区',
      address_detail: '科技园 88 号',
      is_default_address: true,
      is_checked: true,
    });

    expect(result).toEqual(created);
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
    expect(txMock.$queryRaw).toHaveBeenCalledTimes(1);
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: { user_id: 10, is_del: false, is_default_address: true },
      data: { is_default_address: false, updated_by: 10 },
    });
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: { user_id: 10, is_del: false, is_checked: true },
      data: { is_checked: false, updated_by: 10 },
    });
    expect(txMock.user_address.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          user_id: 10,
          is_default_address: true,
          is_checked: true,
          is_del: false,
          created_by: 10,
        }),
      }),
    );
  });

  it('新增地址时校验用户存在且有效地址数未超上限', async () => {
    txMock.$queryRaw.mockResolvedValueOnce([]);
    await expect(
      repo.create({
        userId: 999,
        receiver_name: '张三',
        receiver_phone: '13800138000',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        is_default_address: false,
        is_checked: false,
      }),
    ).rejects.toThrow(NotFoundException);

    txMock.$queryRaw.mockResolvedValueOnce([{ id: 10 }]);
    txMock.user_address.count.mockResolvedValueOnce(MAX_USER_ADDRESSES);
    await expect(
      repo.create({
        userId: 10,
        receiver_name: '张三',
        receiver_phone: '13800138000',
        province: '广东省',
        city: '深圳市',
        area: '南山区',
        address_detail: '科技园 88 号',
        is_default_address: false,
        is_checked: false,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(txMock.user_address.create).not.toHaveBeenCalled();
  });

  it('更新地址设为默认时仅清除同用户其他有效地址默认标记，写入复核归属与未删除状态，地址不存在抛出 NotFoundException', async () => {
    txMock.user_address.findFirst.mockResolvedValueOnce(null);
    await expect(
      repo.update({ userId: 10, addressId: 99, receiver_name: '李四' }),
    ).rejects.toThrow(NotFoundException);

    // 模拟检查通过后写入前被外部软删：updateMany 命中 0 行应抛 404 回滚
    txMock.user_address.findFirst.mockResolvedValueOnce({ id: 5 });
    txMock.user_address.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      repo.update({ userId: 10, addressId: 5, receiver_name: '李四' }),
    ).rejects.toThrow(NotFoundException);

    const updated = makeAddressRecord({
      id: 5,
      receiver_name: '李四',
      is_default_address: true,
    });
    txMock.user_address.findFirst
      .mockResolvedValueOnce({ id: 5 })
      .mockResolvedValueOnce(updated);
    txMock.user_address.updateMany
      .mockResolvedValueOnce({ count: 1 }) // clearActiveFlag
      .mockResolvedValueOnce({ count: 1 }); // scoped update

    const result = await repo.update({
      userId: 10,
      addressId: 5,
      receiver_name: '李四',
      is_default_address: true,
    });

    expect(result).toEqual(updated);
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: {
        user_id: 10,
        is_del: false,
        is_default_address: true,
        id: { not: 5 },
      },
      data: { is_default_address: false, updated_by: 10 },
    });
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: { id: 5, user_id: 10, is_del: false },
      data: expect.objectContaining({
        receiver_name: '李四',
        is_default_address: true,
        updated_by: 10,
      }),
    });
  });

  it('setDefault 和 setChecked 清除其他有效行标志并更新目标行', async () => {
    const defaultUpdated = makeAddressRecord({
      id: 6,
      is_default_address: true,
    });
    txMock.user_address.findFirst
      .mockResolvedValueOnce({ id: 6 })
      .mockResolvedValueOnce(defaultUpdated);
    txMock.user_address.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(repo.setDefault(10, 6)).resolves.toEqual(defaultUpdated);
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: {
        user_id: 10,
        is_del: false,
        is_default_address: true,
        id: { not: 6 },
      },
      data: { is_default_address: false, updated_by: 10 },
    });

    const checkedUpdated = makeAddressRecord({ id: 7, is_checked: true });
    txMock.user_address.findFirst
      .mockResolvedValueOnce({ id: 7 })
      .mockResolvedValueOnce(checkedUpdated);
    txMock.user_address.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(repo.setChecked(10, 7)).resolves.toEqual(checkedUpdated);
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: {
        user_id: 10,
        is_del: false,
        is_checked: true,
        id: { not: 7 },
      },
      data: { is_checked: false, updated_by: 10 },
    });
  });

  it('软删除仅作用于当前用户未删除记录并返回是否命中', async () => {
    txMock.user_address.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(repo.softDelete(10, 5)).resolves.toBe(true);
    expect(txMock.user_address.updateMany).toHaveBeenCalledWith({
      where: { id: 5, user_id: 10, is_del: false },
      data: { is_del: true, deleted_by: 10 },
    });

    txMock.user_address.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(repo.softDelete(10, 999)).resolves.toBe(false);
  });
});
