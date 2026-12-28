import { registerDecorator, type ValidationOptions } from 'class-validator';

/** bcrypt 算法最多处理 72 字节 UTF-8 密码，超出部分会被静默截断 */
export const BCRYPT_MAX_PASSWORD_UTF8_BYTES = 72;

export function isWithinMaxUtf8Bytes(
  value: unknown,
  maxBytes: number,
): boolean {
  return (
    typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= maxBytes
  );
}

export function MaxUtf8Bytes(
  maxBytes: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'maxUtf8Bytes',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: `UTF-8 字节长度不能超过 ${maxBytes} 字节`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return isWithinMaxUtf8Bytes(value, maxBytes);
        },
      },
    });
  };
}
