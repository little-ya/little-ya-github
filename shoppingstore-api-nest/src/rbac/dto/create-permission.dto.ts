import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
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
import {
  PERMISSION_TYPES,
  type PermissionTypeValue,
} from '../rbac.constants.js';

export class CreatePermissionDto {
  @ApiProperty({
    example: '角色管理',
    maxLength: 255,
    description: '权限名称',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  permission_name!: string;

  @ApiProperty({
    example: 1,
    enum: PERMISSION_TYPES,
    description: '权限类型：0=目录，1=页面，2=按钮',
  })
  @IsInt()
  @IsIn(PERMISSION_TYPES)
  permission_type!: PermissionTypeValue;

  @ApiProperty({
    example: 'roleInfo:getListByPage',
    maxLength: 255,
    description: '权限标识（有效权限内唯一）',
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  permission_key!: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 0,
    minimum: 0,
    maximum: MAX_MYSQL_INT,
    description: '父权限 ID（0 或 null 或不传表示根节点）',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_MYSQL_INT)
  parent_id?: number | null;

  @ApiPropertyOptional({
    example: 0,
    minimum: 0,
    maximum: MAX_MYSQL_INT,
    description: '同级排序值（升序，默认 0）',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_MYSQL_INT)
  sort?: number;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'UserFilled',
    maxLength: 255,
    description: '图标名称',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  icon?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '/manager/roleInfoList',
    maxLength: 255,
    description: '前端路由路径',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  route_path?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '/views/roleInfo/RoleInfoList',
    maxLength: 255,
    description: '前端组件路径',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  component_path?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '角色列表页面',
    maxLength: 255,
    description: '权限说明备注',
  })
  @ValidateIf((_, value: unknown) => value !== null && value !== undefined)
  @Transform(trimString)
  @IsString()
  @MaxLength(255)
  marks?: string | null;
}
