export interface ParseDatabaseUrlOptions {
  allowRemoteHost?: boolean;
}

export interface MysqlDatabaseUrlParts {
  host: string;
  port?: number | string;
  user: string;
  password: string;
  database: string;
}

export function isRemoteDatabaseHostAllowed(
  rawFlag: string | undefined,
): boolean {
  return rawFlag?.trim().toLowerCase() === 'true';
}

export function buildMysqlDatabaseUrl(parts: MysqlDatabaseUrlParts): string {
  const host = parts.host.trim();
  const user = parts.user;
  const database = parts.database.trim();
  if (!host || !user || !database) {
    throw new Error('DB_HOST, DB_USER, and DB_NAME must be non-empty.');
  }

  const formattedHost =
    host.includes(':') && !host.startsWith('[') && !host.endsWith(']')
      ? `[${host}]`
      : host;
  const portSuffix =
    parts.port !== undefined && String(parts.port).trim() !== ''
      ? `:${String(parts.port).trim()}`
      : '';

  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(parts.password)}@${formattedHost}${portSuffix}/${encodeURIComponent(database)}`;
}

export function parseDatabaseUrl(
  databaseUrl: string,
  options: ParseDatabaseUrlOptions = {},
): URL {
  const url = URL.parse(databaseUrl);
  if (!url || url.protocol !== 'mysql:' || !url.hostname) {
    throw new Error('DATABASE_URL must be a valid MySQL connection URL.');
  }

  // Resolve localhost consistently to loopback without relying on DNS.
  if (url.hostname.toLowerCase() === 'localhost') {
    url.hostname = '127.0.0.1';
  }
  if (
    !options.allowRemoteHost &&
    url.hostname !== '127.0.0.1' &&
    url.hostname !== '[::1]'
  ) {
    throw new Error('DATABASE_URL must use a local MySQL host.');
  }
  if (url.search || url.hash) {
    throw new Error(
      'DATABASE_URL must not contain query parameters or a fragment.',
    );
  }

  return url;
}

export function parseLocalDatabaseUrl(databaseUrl: string): URL {
  return parseDatabaseUrl(databaseUrl, { allowRemoteHost: false });
}
