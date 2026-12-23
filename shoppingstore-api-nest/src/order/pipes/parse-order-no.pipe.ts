import { Injectable, PipeTransform } from '@nestjs/common';
import { parseOrderNo } from '../domain/order-no.util.js';

@Injectable()
export class ParseOrderNoPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    return parseOrderNo(value);
  }
}
