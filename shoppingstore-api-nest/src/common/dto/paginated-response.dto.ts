import { ApiProperty } from '@nestjs/swagger';

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export class PaginatedMetaDto {
  @ApiProperty({ example: 44, description: '总记录数' })
  total!: number;

  @ApiProperty({ example: 1, description: '当前页码' })
  page!: number;

  @ApiProperty({ example: 10, description: '每页条数' })
  pageSize!: number;

  @ApiProperty({ example: 5, description: '总页数' })
  totalPages!: number;
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
): PaginatedResult<T> {
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}
