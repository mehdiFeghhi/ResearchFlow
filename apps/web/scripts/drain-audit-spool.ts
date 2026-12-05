/**
 * Replay fsynced audit events into PostgreSQL after a delivery outage.
 *
 *   pnpm audit:spool:drain
 *
 * Safe to run repeatedly: successful entries are removed, failures remain. This
 * is an operator recovery tool, not part of ordinary request handling.
 */
import { prisma } from "@paper-viewer/db";
import { drainAuditSpool } from "../lib/audit";

async function main(): Promise<void> {
  const result = await drainAuditSpool(prisma, { limit: 5_000 });
  process.stdout.write(
    `${JSON.stringify({
      event: "AUDIT_SPOOL_DRAIN_RESULT",
      drained: result.drained,
      failed: result.failed,
      remaining: result.remaining
    })}\n`
  );
  await prisma.$disconnect();
  if (result.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      event: "AUDIT_SPOOL_DRAIN_FAILED",
      message: error instanceof Error ? error.message.slice(0, 300) : "unknown error"
    })}\n`
  );
  process.exitCode = 1;
});
