import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MAX_MYSQL_INT,
  trimString,
} from '../../common/utils/normalize-query.js';

export class UpdateClassificationDto {
  @ApiPropertyOptional({
    example: '智能手机',
    maxLength: 100,
    description: '商品分类名称',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  product_type?: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 1,
    description: '父分类 ID（传 null 可提升为顶级分类）',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  parent_id?: number | null;

  @ApiPropertyOptional({
    example: 10,
    minimum: 0,
    maximum: 999999,
    description: '同级排序值（升序）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(999999)
  sort?: number;
}
