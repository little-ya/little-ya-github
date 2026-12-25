import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MAX_USER_ADDRESSES } from '../address.constants.js';

export interface AddressRecord {
  id: number;
  receiver_name: string;
  receiver_phone: string;
  is_default_address: boolean;
  is_checked: boolean;
  user_id: number;
  province: string;
  city: string;
  area: string;
  address_detail: string;
  create_at: Date;
  update_at: Date | null;
}

export interface CreateAddressInput {
  userId: number;
  receiver_name: string;
  receiver_phone: string;
  province: string;
  city: string;
  area: string;
  address_detail: string;
  is_default_address: boolean;
  is_checked: boolean;
}

export interface AddressPatchFields {
  receiver_name?: string;
  receiver_phone?: string;
  province?: string;
  city?: string;
  area?: string;
  address_detail?: string;
  is_default_address?: boolean;
  is_checked?: boolean;
}

export interface UpdateAddressInput extends AddressPatchFields {
  userId: number;
  addressId: number;
}

type AddressBooleanFlag = 'is_default_address' | 'is_checked';

const ADDRESS_SELECT = {
  id: true,
  receiver_name: true,
  receiver_phone: true,
  is_default_address: true,
  is_checked: true,
  user_id: true,
  province: true,
  city: true,
  area: true,
  address_detail: true,
  create_at: true,
  update_at: true,
} as const;

const PATCHABLE_FIELD_KEYS: ReadonlyArray<keyof AddressPatchFields> = [
  'receiver_name',
  'receiver_phone',
  'province',
  'city',
  'area',
  'address_detail',
  'is_default_address',
  'is_checked',
];

export function pickDefinedAddressFields(
  source: AddressPatchFields,
): AddressPatchFields {
  const picked: AddressPatchFields = {};
  for (const key of PATCHABLE_FIELD_KEYS) {
    const value = source[key];
    if (value !== undefined) {
      (picked as Record<keyof AddressPatchFields, unknown>)[key] = value;
    }
  }
  return picked;
}

@Injectable()
export class AddressRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveByUser(userId: number): Promise<AddressRecord[]> {
    return this.prisma.user_address.findMany({
      where: {
        user_id: userId,
        is_del: false,
      },
      select: ADDRESS_SELECT,
      orderBy: [
        { is_default_address: 'desc' },
        { is_checked: 'desc' },
        { create_at: 'desc' },
        { id: 'desc' },
      ],
    });
  }

  findActiveById(
    userId: number,
    addressId: number,
  ): Promise<AddressRecord | null> {
    return this.prisma.user_address.findFirst({
      where: {
        id: addressId,
        user_id: userId,
        is_del: false,
      },
      select: ADDRESS_SELECT,
    });
  }

  findDefaultByUser(userId: number): Promise<AddressRecord | null> {
    return this.prisma.user_address.findFirst({
      where: {
        user_id: userId,
        is_del: false,
        is_default_address: true,
      },
      select: ADDRESS_SELECT,
      orderBy: [{ update_at: 'desc' }, { id: 'desc' }],
    });
  }

  findCheckedByUser(userId: number): Promise<AddressRecord | null> {
    return this.prisma.user_address.findFirst({
      where: {
        user_id: userId,
        is_del: false,
        is_checked: true,
      },
      select: ADDRESS_SELECT,
      orderBy: [{ update_at: 'desc' }, { id: 'desc' }],
    });
  }

  create(input: CreateAddressInput): Promise<AddressRecord> {
    const now = new Date();

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveUser(tx, input.userId);

        const activeCount = await tx.user_address.count({
          where: {
            user_id: input.userId,
            is_del: false,
          },
        });
        if (activeCount >= MAX_USER_ADDRESSES) {
          throw new BadRequestException(
            `收货地址数量不能超过 ${MAX_USER_ADDRESSES} 条`,
          );
        }

        if (input.is_default_address) {
          await this.clearActiveFlag(tx, input.userId, 'is_default_address');
        }
        if (input.is_checked) {
          await this.clearActiveFlag(tx, input.userId, 'is_checked');
        }

        return tx.user_address.create({
          data: {
            user_id: input.userId,
            receiver_name: input.receiver_name,
            receiver_phone: input.receiver_phone,
            province: input.province,
            city: input.city,
            area: input.area,
            address_detail: input.address_detail,
            is_default_address: input.is_default_address,
            is_checked: input.is_checked,
            create_at: now,
            is_del: false,
            created_by: input.userId,
          },
          select: ADDRESS_SELECT,
        });
      },
      // 先锁 user_info 保持与 cart/order 全链路同向锁序（user_info -> shopping_car -> user_address -> product_info），
      // ReadCommitted 下避免空表并发插入触发 Gap Lock 死锁
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  update(input: UpdateAddressInput): Promise<AddressRecord> {
    const patch = pickDefinedAddressFields(input);

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveUser(tx, input.userId);

        const existing = await tx.user_address.findFirst({
          where: {
            id: input.addressId,
            user_id: input.userId,
            is_del: false,
          },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException('收货地址不存在');
        }

        if (patch.is_default_address === true) {
          await this.clearActiveFlag(
            tx,
            input.userId,
            'is_default_address',
            input.addressId,
          );
        }
        if (patch.is_checked === true) {
          await this.clearActiveFlag(
            tx,
            input.userId,
            'is_checked',
            input.addressId,
          );
        }

        const data: Prisma.user_addressUncheckedUpdateManyInput = {
          updated_by: input.userId,
          ...patch,
        };

        // 写入时复核 id + user_id + is_del=false，防范绕过应用层用户锁的外部并发软删/归属变更；
        // 命中 0 行时抛 404 回滚整个事务（含前置 clearActiveFlag）
        const updated = await tx.user_address.updateMany({
          where: {
            id: input.addressId,
            user_id: input.userId,
            is_del: false,
          },
          data,
        });
        if (updated.count === 0) {
          throw new NotFoundException('收货地址不存在');
        }

        const record = await tx.user_address.findFirst({
          where: {
            id: input.addressId,
            user_id: input.userId,
            is_del: false,
          },
          select: ADDRESS_SELECT,
        });
        if (!record) {
          throw new NotFoundException('收货地址不存在');
        }
        return record;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  setDefault(userId: number, addressId: number): Promise<AddressRecord> {
    return this.update({
      userId,
      addressId,
      is_default_address: true,
    });
  }

  setChecked(userId: number, addressId: number): Promise<AddressRecord> {
    return this.update({
      userId,
      addressId,
      is_checked: true,
    });
  }

  softDelete(userId: number, addressId: number): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockActiveUser(tx, userId);

        const result = await tx.user_address.updateMany({
          where: {
            id: addressId,
            user_id: userId,
            is_del: false,
          },
          data: {
            is_del: true,
            deleted_by: userId,
          },
        });
        return result.count > 0;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async clearActiveFlag(
    tx: Prisma.TransactionClient,
    userId: number,
    flag: AddressBooleanFlag,
    excludeId?: number,
  ): Promise<void> {
    await tx.user_address.updateMany({
      where: {
        user_id: userId,
        is_del: false,
        [flag]: true,
        ...(excludeId !== undefined ? { id: { not: excludeId } } : {}),
      },
      data: {
        [flag]: false,
        updated_by: userId,
      },
    });
  }

  private async lockActiveUser(
    tx: Prisma.TransactionClient,
    userId: number,
  ): Promise<void> {
    const users = await tx.$queryRaw<Array<{ id: number }>>`
      SELECT id FROM user_info WHERE id = ${userId} AND is_del = 0 FOR UPDATE
    `;
    if (users.length === 0) {
      throw new NotFoundException('用户不存在');
    }
  }
}
