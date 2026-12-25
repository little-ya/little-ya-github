import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AddressDto,
  DeleteAddressResponseDto,
} from '../dto/address-response.dto.js';
import type { CreateAddressDto } from '../dto/create-address.dto.js';
import type { UpdateAddressDto } from '../dto/update-address.dto.js';
import {
  AddressRepository,
  pickDefinedAddressFields,
  type AddressRecord,
} from '../repositories/address.repository.js';

function toAddressDto(record: AddressRecord): AddressDto {
  return {
    id: record.id,
    receiver_name: record.receiver_name,
    receiver_phone: record.receiver_phone,
    is_default_address: Boolean(record.is_default_address),
    is_checked: Boolean(record.is_checked),
    province: record.province,
    city: record.city,
    area: record.area,
    address_detail: record.address_detail,
    create_at: record.create_at.toISOString(),
    update_at: record.update_at ? record.update_at.toISOString() : null,
  };
}

@Injectable()
export class AddressService {
  constructor(private readonly addressRepository: AddressRepository) {}

  async findAll(userId: number): Promise<AddressDto[]> {
    const records = await this.addressRepository.findActiveByUser(userId);
    return records.map(toAddressDto);
  }

  async findDefault(userId: number): Promise<AddressDto | null> {
    const record = await this.addressRepository.findDefaultByUser(userId);
    return record ? toAddressDto(record) : null;
  }

  async findChecked(userId: number): Promise<AddressDto | null> {
    const record = await this.addressRepository.findCheckedByUser(userId);
    return record ? toAddressDto(record) : null;
  }

  async findById(userId: number, addressId: number): Promise<AddressDto> {
    const record = await this.addressRepository.findActiveById(
      userId,
      addressId,
    );
    if (!record) {
      throw new NotFoundException('收货地址不存在');
    }
    return toAddressDto(record);
  }

  async create(userId: number, dto: CreateAddressDto): Promise<AddressDto> {
    const record = await this.addressRepository.create({
      userId,
      receiver_name: dto.receiver_name,
      receiver_phone: dto.receiver_phone,
      province: dto.province,
      city: dto.city,
      area: dto.area,
      address_detail: dto.address_detail,
      is_default_address: dto.is_default_address ?? false,
      is_checked: dto.is_checked ?? false,
    });
    return toAddressDto(record);
  }

  async update(
    userId: number,
    addressId: number,
    dto: UpdateAddressDto,
  ): Promise<AddressDto> {
    const patch = pickDefinedAddressFields(dto);
    if (Object.keys(patch).length === 0) {
      throw new BadRequestException('请至少提供一个待更新字段');
    }

    const record = await this.addressRepository.update({
      userId,
      addressId,
      ...patch,
    });
    return toAddressDto(record);
  }

  async setDefault(userId: number, addressId: number): Promise<AddressDto> {
    const record = await this.addressRepository.setDefault(userId, addressId);
    return toAddressDto(record);
  }

  async setChecked(userId: number, addressId: number): Promise<AddressDto> {
    const record = await this.addressRepository.setChecked(userId, addressId);
    return toAddressDto(record);
  }

  async remove(
    userId: number,
    addressId: number,
  ): Promise<DeleteAddressResponseDto> {
    const deleted = await this.addressRepository.softDelete(userId, addressId);
    if (!deleted) {
      throw new NotFoundException('收货地址不存在');
    }
    return { id: addressId, deleted: true };
  }
}
