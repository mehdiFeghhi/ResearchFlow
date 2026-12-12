/**
 * M10-B — standalone external search service process.
 *
 * Run:
 *   pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json \
 *     ../../apps/web/scripts/external-search-server.ts
 *
 * The process is deliberately separate from the Next.js app and worker. It has
 * no database, object-storage, Qdrant, embedding, Hermes or LLM configuration.
 * Startup fails closed when the internal credential or SearXNG location is
 * missing or invalid.
 */

import { createLogger } from "../lib/logging/logger";
import {
  ExternalSearchConfigurationError,
  resolveExternalSearchServiceConfig
} from "../lib/external-research/config";
import { createExternalSearchServer } from "../lib/external-research/server";

const log = createLogger({
  category: "EXTERNAL_INTEGRATIONS",
  subsystem: "INTEGRATIONS",
  service: "researchflow-external-search"
});

async function main(): Promise<void> {
  let config;
  try {
    config = resolveExternalSearchServiceConfig(process.env);
  } catch (error) {
    const message =
      error instanceof ExternalSearchConfigurationError
        ? error.message
        : "external search configuration could not be resolved";
    log.critical("INTEGRATION_CONFIGURATION_FAILED", {
      operation: "external_search_startup",
      message: "External search service configuration is invalid",
      error: new Error(message)
    });
    process.exitCode = 1;
    return;
  }

  const service = createExternalSearchServer(config, { logger: log });
  const address = await service.listen();

  log.info("INTEGRATION_REQUEST_STARTED", {
    operation: "external_search_startup",
    message: "External search service listening",
    outcome: "SUCCESS",
    metadata: {
      host: address.host,
      port: address.port,
      version: config.serviceVersion,
      commit: config.serviceCommit,
      maxResults: config.maxResults,
      maxConcurrency: config.maxConcurrency
    }
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info("INTEGRATION_REQUEST_COMPLETED", {
      operation: "external_search_shutdown",
      message: "External search service shutting down",
      outcome: "SUCCESS",
      metadata: { signal }
    });

    const timer = setTimeout(() => {
      log.warn("INTEGRATION_REQUEST_FAILED", {
        operation: "external_search_shutdown",
        message: "External search service shutdown timed out",
        outcome: "FAILURE"
      });
      process.exit(1);
    }, 10_000);
    timer.unref();

    void service
      .close()
      .then(() => {
        clearTimeout(timer);
        process.exit(0);
      })
      .catch((error: unknown) => {
        clearTimeout(timer);
        log.error("INTEGRATION_REQUEST_FAILED", {
          operation: "external_search_shutdown",
          message: "External search service shutdown failed",
          error: error instanceof Error ? error : new Error("shutdown failed")
        });
        process.exit(1);
      });
  };

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("unhandledRejection", (reason: unknown) => {
    log.critical("INTEGRATION_REQUEST_FAILED", {
      operation: "external_search_runtime",
      message: "Unhandled rejection in external search service",
      error: reason instanceof Error ? reason : new Error("unhandled rejection")
    });
    process.exit(1);
  });
}

void main().catch((error: unknown) => {
  log.critical("INTEGRATION_CONFIGURATION_FAILED", {
    operation: "external_search_startup",
    message: "External search service failed to start",
    error: error instanceof Error ? error : new Error("startup failed")
  });
  process.exit(1);
});
