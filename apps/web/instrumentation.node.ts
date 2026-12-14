/**
 * Node.js-only instrumentation.
 *
 * Loaded exclusively from `instrumentation.ts` inside the
 * `NEXT_RUNTIME === "nodejs"` branch. This module may import `node:*` modules
 * and the filesystem-backed log sink; it must never be statically imported by
 * a client component, Edge middleware, or the Edge instrumentation bundle.
 *
 * Startup, shutdown and last-resort exception records are emitted here so every
 * Node process contributes to the same canonical log stream.
 */
import { setDatabaseObserver } from "@paper-viewer/db/observability";
import { assertDeploymentSecrets, getEnv } from "./lib/env";
import { createLogger } from "./lib/logging/logger";
import { flushLogsSync } from "./lib/logging/sink";
import { LOG_EVENTS } from "./lib/logging/types";

export async function registerNodeInstrumentation(): Promise<void> {
  const globalState = globalThis as typeof globalThis & {
    __researchflowObservability?: boolean;
  };
  if (globalState.__researchflowObservability) return;
  globalState.__researchflowObservability = true;

  const log = createLogger({ category: "APPLICATION", subsystem: "SYSTEM" });
  const dbLog = createLogger({ category: "DATABASE", subsystem: "DATABASE" });

  setDatabaseObserver((observation) => {
    if (observation.kind === "slow_query") {
      dbLog.warn(LOG_EVENTS.DB_SLOW_QUERY, {
        message: "Slow database query",
        durationMs: observation.durationMs,
        metadata: { thresholdMs: Number(process.env.DB_SLOW_QUERY_MS ?? 0) }
      });
      return;
    }
    const connectionRelated = /connect|ECONN|ENOTFOUND|P1001|P1002|P1017|pool|timeout/i.test(observation.message);
    dbLog.error(connectionRelated ? LOG_EVENTS.DB_CONNECTION_FAILED : LOG_EVENTS.DB_QUERY_FAILED, {
      message: connectionRelated ? "Database connectivity error" : "Database query error",
      error: new Error(observation.message),
      ...(observation.target ? { metadata: { target: observation.target } } : {})
    });
  });
  const service = process.env.LOG_SERVICE_NAME ?? "researchflow-web";
  const base = {
    service,
    metadata: {
      pid: process.pid,
      node: process.version,
      runtime: process.env.NEXT_RUNTIME ?? "nodejs"
    }
  };

  log.info(LOG_EVENTS.APPLICATION_STARTED, {
    ...base,
    message: "Application process started"
  });

  try {
    assertDeploymentSecrets(getEnv());
  } catch (error) {
    // Configuration errors are actionable, but must not be dumped verbatim:
    // the logger redacts the message and the exception serializer omits stacks
    // by default in production. Rethrowing aborts startup: serving with a
    // placeholder session key is worse than refusing to boot.
    log.critical(LOG_EVENTS.APPLICATION_CONFIGURATION_INVALID, {
      ...base,
      message: "Environment configuration failed validation at startup",
      error
    });
    flushLogsSync();
    throw error;
  }

  process.on("uncaughtExceptionMonitor", (error) => {
    log.critical(LOG_EVENTS.APPLICATION_UNEXPECTED_EXCEPTION, {
      ...base,
      message: "Uncaught exception; the process will terminate",
      error
    });
    flushLogsSync();
  });

  process.on("unhandledRejection", (reason) => {
    log.critical(LOG_EVENTS.APPLICATION_UNHANDLED_REJECTION, {
      ...base,
      message: "Unhandled promise rejection",
      error: reason
    });
  });

  process.on("beforeExit", () => {
    log.info(LOG_EVENTS.APPLICATION_STOPPING, {
      ...base,
      message: "Application process is exiting"
    });
    flushLogsSync();
  });
}
