import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';

export const ORDER_NO_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * 生成不透明唯一对外订单号：SO + 32 位无连字符 UUID（共 34 字符，≤ VARCHAR(40)）。
 */
export function generateOrderNo(): string {
  return `SO${randomUUID().replaceAll('-', '')}`;
}

export function parseOrderNo(value: unknown): string {
  if (typeof value === 'string' && ORDER_NO_PATTERN.test(value)) {
    return value;
  }
  throw new BadRequestException('订单号格式无效');
}
