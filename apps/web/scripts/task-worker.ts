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
  let stopping = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    jsonLogger({ level: "info", event: "shutdown_signal", signal });
    await worker.stop();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  worker.start();
}

main().catch((error: unknown) => {
  // Never print stacks: they may contain configuration or request details.
  jsonLogger({ level: "error", event: "worker_fatal", error: error instanceof Error ? error.message : "unknown error" });
  process.exitCode = 1;
});
