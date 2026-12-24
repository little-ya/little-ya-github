import { BadRequestException } from '@nestjs/common';

// MySQL DECIMAL(10, 2) 最大正值 99999999.99 对应的整数分
export const MAX_ORDER_TOTAL_CENTS = 9_999_999_999;

const NON_NEGATIVE_MONEY_PATTERN = /^(\d+)(?:\.(\d+))?$/;

interface DecimalLike {
  toString(): string;
}

function isDecimalLike(value: unknown): value is DecimalLike {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    'toString' in value &&
    typeof (value as { toString: unknown }).toString === 'function' &&
    (value as { toString: unknown }).toString !== Object.prototype.toString
  );
}

function extractMoneyString(price: unknown): string {
  if (typeof price === 'number') {
    return Number.isFinite(price) ? String(price) : '';
  }
  if (typeof price === 'string') {
    return price.trim();
  }
  if (isDecimalLike(price)) {
    return price.toString().trim();
  }
  return '';
}

export function toCents(price: unknown): number {
  const raw = extractMoneyString(price);

  const match = NON_NEGATIVE_MONEY_PATTERN.exec(raw);
  if (!match) {
    throw new BadRequestException('商品价格格式非法');
  }

  const yuanPart = match[1];
  const fracRaw = match[2] ?? '';
  if (fracRaw.length > 2) {
    const trailing = fracRaw.slice(2);
    if (!/^0+$/.test(trailing)) {
      throw new BadRequestException('商品价格超过 2 位小数精度');
    }
  }

  const centsPart = fracRaw.slice(0, 2).padEnd(2, '0');
  const total = Number(yuanPart) * 100 + Number(centsPart);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new BadRequestException('商品价格超出有效范围');
  }
  return total;
}

export function centsToYuanNumber(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function centsToDecimalString(cents: number): string {
  const yuan = Math.floor(cents / 100);
  const rem = cents % 100;
  return `${yuan}.${String(rem).padStart(2, '0')}`;
}

export interface PricedOrderLine {
  product_id: number;
  product_count: number;
  unitPriceCents: number;
  unitPriceDecimal: string;
  subtotalCents: number;
  subtotalYuan: number;
}

export interface OrderTotalCalculation {
  lines: PricedOrderLine[];
  totalCents: number;
  totalYuan: number;
  totalDecimal: string;
}

export function calculateOrderTotals(
  items: Array<{
    product_id: number;
    product_count: number;
    product_price: unknown;
  }>,
): OrderTotalCalculation {
  let totalCents = 0;
  const lines: PricedOrderLine[] = [];

  for (const item of items) {
    if (!Number.isSafeInteger(item.product_count) || item.product_count <= 0) {
      throw new BadRequestException('商品购买数量必须为正整数');
    }
    const unitPriceCents = toCents(item.product_price);
    const subtotalCents = unitPriceCents * item.product_count;
    if (
      !Number.isSafeInteger(subtotalCents) ||
      subtotalCents > MAX_ORDER_TOTAL_CENTS
    ) {
      throw new BadRequestException('订单总金额超出系统上限');
    }
    totalCents += subtotalCents;
    if (totalCents > MAX_ORDER_TOTAL_CENTS) {
      throw new BadRequestException('订单总金额超出系统上限');
    }
    lines.push({
      product_id: item.product_id,
      product_count: item.product_count,
      unitPriceCents,
      unitPriceDecimal: centsToDecimalString(unitPriceCents),
      subtotalCents,
      subtotalYuan: centsToYuanNumber(subtotalCents),
    });
  }

  return {
    lines,
    totalCents,
    totalYuan: centsToYuanNumber(totalCents),
    totalDecimal: centsToDecimalString(totalCents),
  };
}
