import { ApiPropertyOptional } from '@nestjs/swagger';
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

export class UpdateAddressDto {
  @ApiPropertyOptional({
    example: '李四',
    maxLength: 100,
    description: '收货人姓名',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  receiver_name?: string;

  @ApiPropertyOptional({
    example: '13900139000',
    maxLength: 30,
    description: '收货人联系电话（支持手机号或座机）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @Matches(RECEIVER_PHONE_PATTERN, { message: '联系电话格式不正确' })
  receiver_phone?: string;

  @ApiPropertyOptional({
    example: '上海市',
    maxLength: 100,
    description: '省/直辖市',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  province?: string;

  @ApiPropertyOptional({
    example: '上海市',
    maxLength: 100,
    description: '城市',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({
    example: '浦东新区',
    maxLength: 100,
    description: '区/县',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  area?: string;

  @ApiPropertyOptional({
    example: '张江高科 100 号',
    maxLength: 255,
    description: '详细地址',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address_detail?: string;

  @ApiPropertyOptional({
    example: true,
    description: '是否设为默认地址（设为 true 时同事务取消其他地址默认标记）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  is_default_address?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      '是否设为当前选中结算地址（设为 true 时同事务取消其他地址选中标记）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  is_checked?: boolean;
}
