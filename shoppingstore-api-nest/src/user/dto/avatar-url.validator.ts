import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isSafePhotoUrl } from '../../common/validators/is-safe-photo-url.validator.js';

export function isSafeAvatarUrl(value: unknown): boolean {
  return value === '' || isSafePhotoUrl(value);
}

export function IsSafeAvatarUrl(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isSafeAvatarUrl',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: '头像地址必须为空字符串、合法的站内相对路径或 http/https 链接',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return isSafeAvatarUrl(value);
        },
      },
    });
  };
}
