/**
 * P1-T05 — standalone task worker entry point.
 *
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/task-worker.ts
 *   # in the production image (no pnpm):
 *   node apps/web/node_modules/tsx/dist/cli.mjs --tsconfig apps/web/tsconfig.json apps/web/scripts/task-worker.ts
 *
 * The image contains production tsx and the generated Prisma client, so the
 * same script runs unchanged inside the self-hosted Compose stack (see
 * docker-compose.prod.yml). SIGTERM/SIGINT trigger graceful shutdown: in-flight
 * handlers get up to TASK_SHUTDOWN_GRACE_MS to finish, then their locks are
 * released and the work is requeued for another worker/restart.
 */
import { prisma } from "@paper-viewer/db";
import { readWorkerConfig } from "../lib/background/config";
import { createWorker, jsonLogger } from "../lib/background/worker";
import { verifyTaskWorkspace } from "../lib/background/workspace-guard";
import { assertDeploymentSecrets, getEnv } from "../lib/env";
import { drainAuditSpool } from "../lib/audit";
import { readAuditSpoolDrainIntervalMs } from "../lib/logging/audit-spool";
import { EMBEDDING_HANDLERS } from "../lib/embedding/task-handler";
import { EMBEDDING_INDEX_HANDLERS } from "../lib/embedding/index-task-handler";
import { EMBEDDING_RECONCILE_HANDLERS } from "../lib/embedding/reconcile";
import { DOCUMENT_HANDLERS } from "../lib/documents/document-task-handlers";
import { DOCUMENT_BACKFILL_HANDLERS } from "../lib/documents/document-backfill-handler";
import { AGENT_HANDLERS } from "../lib/agent/worker";
import { GALAXY_HANDLERS } from "../lib/galaxy/expansion-task";

async function main(): Promise<void> {
  // Fail fast on the same insecure deployment configuration the app rejects.
  assertDeploymentSecrets(getEnv());

  // Feature handlers are registered explicitly here (P1-T05 convention). The
  // built-in `infrastructure.noop` handler remains available for smoke tests.
  const worker = createWorker({
    db: prisma,
    config: readWorkerConfig(),
    handlers: { ...EMBEDDING_HANDLERS, ...EMBEDDING_INDEX_HANDLERS, ...EMBEDDING_RECONCILE_HANDLERS, ...DOCUMENT_HANDLERS, ...DOCUMENT_BACKFILL_HANDLERS, ...AGENT_HANDLERS, ...GALAXY_HANDLERS },
    validateWorkspace: verifyTaskWorkspace
  });
  let drainTimer: NodeJS.Timeout | undefined;
  let drainInFlight: Promise<void> | null = null;
  const runDrain = (): Promise<void> => {
    if (drainInFlight) return drainInFlight;
    drainInFlight = (async () => {
      try {
        const result = await drainAuditSpool(prisma, { limit: 5_000 });
        if (
          result.drained > 0 ||
          result.deduplicated > 0 ||
          result.failed > 0 ||
          result.errors.length > 0
        ) {
          jsonLogger({
            level: result.failed > 0 || result.errors.length > 0 ? "error" : "info",
            event: "audit_spool_drain",
            drained: result.drained,
            deduplicated: result.deduplicated,
            failed: result.failed,
            remaining: result.remaining
          });
        }
      } catch (error) {
        jsonLogger({
          level: "error",
          event: "audit_spool_drain_failed",
          error: error instanceof Error ? error.message.slice(0, 300) : "unknown error"
        });
      } finally {
        drainInFlight = null;
      }
    })();
    return drainInFlight;
  };

  let stopping = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    jsonLogger({ level: "info", event: "shutdown_signal", signal });
    if (drainTimer) clearInterval(drainTimer);
    drainTimer = undefined;
    await worker.stop();
    if (drainInFlight) await drainInFlight.catch(() => undefined);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  // Operator-independent audit spool recovery: the worker owns the same
  // durable spool directory in Compose/systemd deployments, so it drains
  // pending audit events after a database outage. Drain is single-writer
  // locked, idempotent via each entry's spoolId, and bounded per pass. Set
  // AUDIT_SPOOL_DRAIN_INTERVAL_MS=0 to disable (manual CLI remains available).
  const drainInterval = readAuditSpoolDrainIntervalMs();
  if (drainInterval > 0) {
    void runDrain();
    drainTimer = setInterval(() => void runDrain(), drainInterval);
  }

  worker.start();
}
main().catch((error: unknown) => {
  // Never print stacks: they may contain configuration or request details.
  jsonLogger({ level: "error", event: "worker_fatal", error: error instanceof Error ? error.message : "unknown error" });
  process.exitCode = 1;
});
