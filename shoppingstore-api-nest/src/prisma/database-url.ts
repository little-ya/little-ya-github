export function parseLocalDatabaseUrl(databaseUrl: string): URL {
  const url = URL.parse(databaseUrl);
  if (!url || url.protocol !== 'mysql:') {
    throw new Error('DATABASE_URL must be a valid MySQL connection URL.');
  }

  // Resolve localhost consistently to loopback without relying on DNS.
  if (url.hostname.toLowerCase() === 'localhost') {
    url.hostname = '127.0.0.1';
  }
  if (url.hostname !== '127.0.0.1' && url.hostname !== '[::1]') {
    throw new Error('DATABASE_URL must use a local MySQL host.');
  }
  if (url.search || url.hash) {
    throw new Error(
      'DATABASE_URL must not contain query parameters or a fragment.',
    );
  }

  return url;
}
