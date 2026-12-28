import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsInt, Max, Min } from 'class-validator';
import { MAX_MYSQL_INT } from '../../common/utils/normalize-query.js';
import { MAX_ASSIGNABLE_ROLES } from '../user.constants.js';

export class AssignUserRolesDto {
  @ApiProperty({
    type: [Number],
    example: [1, 2],
    description:
      '目标用户最终生效的角色 ID 列表（全量替换，可传空数组清空非本人角色）',
  })
  @IsArray()
  @ArrayMaxSize(MAX_ASSIGNABLE_ROLES)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(MAX_MYSQL_INT, { each: true })
  role_ids!: number[];
}
