import { ApiProperty } from '@nestjs/swagger';

export class AddressDto {
  @ApiProperty({ example: 1, description: '收货地址 ID' })
  id!: number;

  @ApiProperty({ example: '张三', description: '收货人姓名' })
  receiver_name!: string;

  @ApiProperty({ example: '13800138000', description: '收货人联系电话' })
  receiver_phone!: string;

  @ApiProperty({ example: true, description: '是否为默认收货地址' })
  is_default_address!: boolean;

  @ApiProperty({ example: false, description: '是否为当前选中结算地址' })
  is_checked!: boolean;

  @ApiProperty({ example: '广东省', description: '省/直辖市' })
  province!: string;

  @ApiProperty({ example: '深圳市', description: '城市' })
  city!: string;

  @ApiProperty({ example: '南山区', description: '区/县' })
  area!: string;

  @ApiProperty({
    example: '科技园南区 88 号 3 栋 501',
    description: '详细地址',
  })
  address_detail!: string;

  @ApiProperty({ example: '2026-12-25T02:00:00.000Z' })
  create_at!: string;

  @ApiProperty({
    type: 'string',
    nullable: true,
    example: null,
  })
  update_at!: string | null;
}

export class DeleteAddressResponseDto {
  @ApiProperty({ example: 1, description: '被删除的收货地址 ID' })
  id!: number;

  @ApiProperty({ example: true })
  deleted!: boolean;
}
