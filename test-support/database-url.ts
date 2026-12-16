/**
 * Convert a Prisma-style PostgreSQL URL into a libpq/psql-compatible URL.
 *
 * Prisma accepts a `?schema=public` query parameter (and similar Prisma-only
 * options), while the `psql` CLI rejects unknown URI query parameters with
 * `invalid URI query parameter: "schema"`. Tests that invoke `psql` directly
 * for migration rehearsal must strip only the query string for the child
 * process; Prisma clients and the disposable-database guards keep using the
 * original URL unchanged.
 */
export function psqlConnectionUrl(databaseUrl: string): string {
  const queryIndex = databaseUrl.indexOf("?");
  return queryIndex === -1 ? databaseUrl : databaseUrl.slice(0, queryIndex);
}
