import { PrismaClient } from "@prisma/client";
import { observeDatabase } from "./observability";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Query observation is opt-in: Prisma emits a query event per statement, which
 * has a measurable cost. When DB_SLOW_QUERY_MS is configured we subscribe and
 * report only statements above the threshold. Parameters are never forwarded.
 */
const slowQueryMs = (() => {
  const raw = process.env.DB_SLOW_QUERY_MS;
  if (!raw) return 0;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
})();

function createClient(): PrismaClient {
  const client = new PrismaClient({
    log:
      slowQueryMs > 0
        ? [
            { emit: "event", level: "query" },
            { emit: "event", level: "error" }
          ]
        : [{ emit: "event", level: "error" }]
  });

  client.$on("error", (event) => {
    observeDatabase({
      kind: "error",
      message: event.message,
      ...(event.target ? { target: event.target } : {})
    });
  });

  if (slowQueryMs > 0) {
    client.$on("query", (event) => {
      if (event.duration >= slowQueryMs) {
        observeDatabase({ kind: "slow_query", durationMs: event.duration });
      }
    });
  }

  return client;
}

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
