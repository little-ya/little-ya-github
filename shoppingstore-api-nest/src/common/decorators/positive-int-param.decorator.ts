import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { parsePositiveInt } from '../pipes/parse-positive-int.pipe.js';

/**
 * 直接从原始 Express req.params 读取字符串并校验正整数，
 * 避免全局 ValidationPipe(transform: true) 先将 "1e1" / "0x10" / "1.0" / "01" 隐式强转为 number。
 */
export const PositiveIntParam = createParamDecorator(
  (paramName: string, ctx: ExecutionContext): number => {
    const req = ctx.switchToHttp().getRequest<{
      params?: Record<string, unknown>;
    }>();
    return parsePositiveInt(req.params?.[paramName]);
  },
);
