import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of } from 'rxjs';
import { SKIP_TRANSFORM_KEY } from '../decorators/skip-transform.decorator.js';
import { TransformResponseInterceptor } from './transform-response.interceptor.js';

function createContext(): ExecutionContext {
  return {
    getHandler: () => (() => undefined) as (...args: unknown[]) => unknown,
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;
}

describe('TransformResponseInterceptor', () => {
  it('wraps object payloads into { code: 0, data, message: "ok" }', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const next: CallHandler = { handle: () => of({ id: 1, name: '苹果' }) };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(), next),
    );

    expect(result).toEqual({
      code: 0,
      data: { id: 1, name: '苹果' },
      message: 'ok',
    });
  });

  it('wraps primitive payloads into { code: 0, data, message: "ok" }', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const next: CallHandler = { handle: () => of('Hello World!') };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(), next),
    );

    expect(result).toEqual({
      code: 0,
      data: 'Hello World!',
      message: 'ok',
    });
  });

  it('normalizes undefined handler return values to null', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const next: CallHandler = { handle: () => of(undefined) };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(), next),
    );

    expect(result).toEqual({
      code: 0,
      data: null,
      message: 'ok',
    });
  });

  it('passes response through untouched when @SkipTransform() is set', async () => {
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => key === SKIP_TRANSFORM_KEY),
    } as unknown as Reflector;
    const interceptor = new TransformResponseInterceptor(reflector);
    const next: CallHandler = { handle: () => of('raw-text') };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(), next),
    );

    expect(result).toBe('raw-text');
  });
});
