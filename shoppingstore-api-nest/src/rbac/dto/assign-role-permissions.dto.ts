import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, Max, Min } from 'class-validator';
import { MAX_MYSQL_INT } from '../../common/utils/normalize-query.js';
import { MAX_ASSIGNABLE_PERMISSIONS } from '../rbac.constants.js';

export class AssignRolePermissionsDto {
  @ApiProperty({
    type: [Number],
    example: [1, 2, 3],
    description: '目标角色最终生效的权限 ID 列表（全量替换，可传空数组清空）',
  })
  @IsArray()
  @ArrayMaxSize(MAX_ASSIGNABLE_PERMISSIONS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_MYSQL_INT, { each: true })
  permission_ids!: number[];
}
