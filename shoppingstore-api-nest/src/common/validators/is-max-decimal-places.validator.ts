import { registerDecorator, type ValidationOptions } from 'class-validator';

export function hasAtMostDecimalPlaces(
  value: unknown,
  maxPlaces: number,
): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return false;
  }

  const raw = value.toString().toLowerCase();
  const [mantissa, expPart] = raw.split('e');
  const exp = expPart ? Number(expPart) : 0;
  const [, frac = ''] = mantissa.split('.');
  const trimmedFrac = frac.replace(/0+$/, '');
  const decimalPlaces = Math.max(0, trimmedFrac.length - exp);

  return decimalPlaces <= maxPlaces;
}

export function IsMaxDecimalPlaces(
  maxPlaces: number,
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isMaxDecimalPlaces',
      target: object.constructor,
      propertyName: String(propertyName),
      constraints: [maxPlaces],
      options: {
        message: `${String(propertyName)} 最多允许 ${maxPlaces} 位小数`,
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          return hasAtMostDecimalPlaces(value, maxPlaces);
        },
      },
    });
  };
}
