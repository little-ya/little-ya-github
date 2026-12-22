import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import {
  MAX_MYSQL_INT,
  parseOptionalNumber,
} from '../../common/utils/normalize-query.js';
import { QueryOrderDto } from './query-order.dto.js';

export class QueryAdminOrderDto extends QueryOrderDto {
  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    maximum: MAX_MYSQL_INT,
    description: '按买家用户 ID 筛选',
  })
  @IsOptional()
  @Transform(parseOptionalNumber)
  @IsInt()
  @Min(1)
  @Max(MAX_MYSQL_INT)
  user_id?: number;
}
