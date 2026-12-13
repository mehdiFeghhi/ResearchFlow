/**
 * Disposable-database fixture reset for DB-gated tests.
 *
 * PostgreSQL fires TRUNCATE triggers even when the table is reached through
 * `CASCADE`. ResearchFlow deliberately makes append-only tables (for example
 * `ActivitySessionEvent`) reject TRUNCATE, so a test that truncates `Workspace`
 * or `User` cannot also cascade into those tables unless the TRUNCATE guard is
 * temporarily disabled.
 *
 * This helper disables every non-internal BEFORE TRUNCATE trigger in the
 * current database for the duration of one statement and re-enables them in a
 * `finally` block. It never disables UPDATE or DELETE guards, so the production
 * append-only invariant is not weakened. Callers are responsible for asserting
 * that the target database is disposable (the existing test guards do this).
 */

export interface TestDatabaseClient {
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
}

type TruncateTrigger = {
  table_name: string;
  trigger_name: string;
};

async function truncateTriggers(db: TestDatabaseClient): Promise<TruncateTrigger[]> {
  return db.$queryRawUnsafe<TruncateTrigger[]>(`
    SELECT c.relname AS table_name, t.tgname AS trigger_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE NOT t.tgisinternal
      AND (t.tgtype & 32) = 32
      AND t.tgenabled = 'O'
      AND n.nspname = current_schema()
    ORDER BY c.relname, t.tgname
  `);
}

export async function truncateDisposableFixture(
  db: TestDatabaseClient,
  statement: string
): Promise<void> {
  const triggers = await truncateTriggers(db);

  for (const trigger of triggers) {
    await db.$executeRawUnsafe(
      `ALTER TABLE "${trigger.table_name}" DISABLE TRIGGER "${trigger.trigger_name}"`
    );
  }

  try {
    await db.$executeRawUnsafe(statement);
  } finally {
    for (const trigger of triggers) {
      await db.$executeRawUnsafe(
        `ALTER TABLE "${trigger.table_name}" ENABLE TRIGGER "${trigger.trigger_name}"`
      );
    }
  }
}
