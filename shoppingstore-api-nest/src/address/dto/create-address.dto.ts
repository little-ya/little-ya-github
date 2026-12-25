import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { trimString } from '../../common/utils/normalize-query.js';
import { RECEIVER_PHONE_PATTERN } from '../address.constants.js';

export class CreateAddressDto {
  @ApiProperty({ example: '张三', maxLength: 100, description: '收货人姓名' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  receiver_name!: string;

  @ApiProperty({
    example: '13800138000',
    maxLength: 30,
    description: '收货人联系电话（支持手机号或座机）',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @Matches(RECEIVER_PHONE_PATTERN, { message: '联系电话格式不正确' })
  receiver_phone!: string;

  @ApiProperty({ example: '广东省', maxLength: 100, description: '省/直辖市' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  province!: string;

  @ApiProperty({ example: '深圳市', maxLength: 100, description: '城市' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city!: string;

  @ApiProperty({ example: '南山区', maxLength: 100, description: '区/县' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  area!: string;

  @ApiProperty({
    example: '科技园南区 88 号 3 栋 501',
    maxLength: 255,
    description: '详细地址',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address_detail!: string;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: '是否设为默认地址（设为 true 时同事务取消其他地址默认标记）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  is_default_address?: boolean;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description:
      '是否设为当前选中结算地址（设为 true 时同事务取消其他地址选中标记）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  is_checked?: boolean;
}
