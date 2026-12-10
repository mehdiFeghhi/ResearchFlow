/**
 * T3-7 remediation — bound PostgreSQL work with a server-side statement timeout.
 *
 * Prisma's interactive transaction is used because PostgreSQL `statement_timeout`
 * is connection-local. When the caller supplies a deadline, every query inside
 * the callback runs on one bounded transaction and is cancelled by PostgreSQL
 * when the budget is exhausted.
 *
 * Test doubles and non-Prisma dependency clients do not expose `$transaction`;
 * for those the callback runs directly so pure unit tests stay database-free.
 */

type TransactionClient = Record<string, unknown>;

export async function withBoundedTransaction<T>(
  db: unknown,
  timeoutMs: number,
  work: (client: unknown) => Promise<T>
): Promise<T> {
  const candidate = db as { $transaction?: unknown };
  if (typeof candidate.$transaction !== "function") {
    return work(db);
  }

  const boundedMs = Math.max(1, Math.trunc(timeoutMs));
  type TransactionRunner = (
    this: unknown,
    callback: (tx: TransactionClient) => Promise<T>,
    options: { maxWait: number; timeout: number }
  ) => Promise<T>;
  const run = candidate.$transaction as TransactionRunner;

  return run.call(
    candidate,
    async (tx) => {
      await (
        tx as {
          $queryRaw: (
            strings: TemplateStringsArray,
            ...values: unknown[]
          ) => Promise<unknown>;
        }
      ).$queryRaw`SELECT set_config('statement_timeout', ${String(boundedMs)}, true)`;
      return work(tx);
    },
    { maxWait: Math.min(1_000, boundedMs), timeout: boundedMs + 1_000 }
  );
}
