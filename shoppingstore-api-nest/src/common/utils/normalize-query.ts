export const MAX_MYSQL_INT = 2_147_483_647;

export const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export const emptyToUndefined = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
};

export const trimToUndefined = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return value;
};

export const parseOptionalNumber = ({ value }: { value: unknown }): unknown => {
  const normalized = emptyToUndefined({ value });
  if (normalized === undefined) {
    return undefined;
  }
  if (typeof normalized === 'number') {
    return normalized;
  }
  if (typeof normalized === 'string') {
    return Number(normalized.trim());
  }
  return normalized;
};

export const parseOptionalBoolean = ({
  value,
}: {
  value: unknown;
}): unknown => {
  const normalized = emptyToUndefined({ value });
  if (normalized === undefined) {
    return undefined;
  }
  if (typeof normalized === 'boolean') {
    return normalized;
  }
  if (typeof normalized === 'string') {
    const lower = normalized.trim().toLowerCase();
    if (lower === 'true' || lower === '1') {
      return true;
    }
    if (lower === 'false' || lower === '0') {
      return false;
    }
  }
  return normalized;
};
