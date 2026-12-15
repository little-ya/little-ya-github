import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { MAX_MYSQL_INT } from '../utils/normalize-query.js';

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

@Injectable()
export class ParsePositiveIntPipe implements PipeTransform<unknown, number> {
  transform(value: unknown): number {
    if (typeof value === 'number') {
      if (Number.isSafeInteger(value) && value > 0 && value <= MAX_MYSQL_INT) {
        return value;
      }
      throw new BadRequestException('参数必须为有效正整数');
    }

    if (typeof value === 'string' && POSITIVE_INT_PATTERN.test(value)) {
      const parsed = Number(value);
      if (
        Number.isSafeInteger(parsed) &&
        parsed > 0 &&
        parsed <= MAX_MYSQL_INT
      ) {
        return parsed;
      }
    }

    throw new BadRequestException('参数必须为有效正整数');
  }
}
