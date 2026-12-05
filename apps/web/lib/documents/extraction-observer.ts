import type {
  ExtractionLifecycleAction,
  ExtractionLifecycleEvent,
  ExtractionLifecycleObserver
} from "@paper-viewer/db/extraction";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS, type LogLevel } from "@/lib/logging/types";

/**
 * T3-2 — canonical-logging adapter for extraction lifecycle events.
 *
 * The persistence layer emits identifiers, states and outcomes only. This
 * adapter maps them to the existing Observability v1 logger; it never receives
 * extracted text, page contents, credentials or raw provider payloads.
 */

const EVENT_BY_ACTION: Record<ExtractionLifecycleAction, string> = {
  CREATED: LOG_EVENTS.EXTRACTION_RUN_CREATED,
  STARTED: LOG_EVENTS.EXTRACTION_STARTED,
  SUCCEEDED: LOG_EVENTS.EXTRACTION_COMPLETED,
  FAILED: LOG_EVENTS.EXTRACTION_FAILED,
  ACTIVATED: LOG_EVENTS.EXTRACTION_ACTIVATED,
  VERSION_ACTIVATED: LOG_EVENTS.DOCUMENT_VERSION_ACTIVATED
};

const MESSAGE_BY_ACTION: Record<ExtractionLifecycleAction, string> = {
  CREATED: "Extraction run created",
  STARTED: "Extraction run started",
  SUCCEEDED: "Extraction run succeeded",
  FAILED: "Extraction run failed",
  ACTIVATED: "Extraction run activated",
  VERSION_ACTIVATED: "Document version activated"
};

export type ExtractionObserverOptions = {
  service?: string;
};

export function createExtractionLifecycleObserver(
  options: ExtractionObserverOptions = {}
): ExtractionLifecycleObserver {
  const log = createLogger({
    category: "DOCUMENT_EXTRACTION",
    subsystem: "EXTRACTION",
    service: options.service ?? "researchflow-web"
  });

  return (event: ExtractionLifecycleEvent): void => {
    const level: LogLevel = event.outcome === "FAILURE" ? "ERROR" : "INFO";
    const resourceType = event.extractionRunId ? "ExtractionRun" : "DocumentVersion";
    const resourceId = event.extractionRunId ?? event.documentVersionId;

    log.log({
      event: EVENT_BY_ACTION[event.action],
      level,
      message: MESSAGE_BY_ACTION[event.action],
      outcome: event.outcome,
      workspaceId: event.workspaceId,
      resourceType,
      resourceId,
      operation: event.action,
      metadata: {
        documentId: event.documentId,
        documentVersionId: event.documentVersionId,
        ...(event.extractionRunId ? { extractionRunId: event.extractionRunId } : {}),
        ...(event.previousStatus ? { previousStatus: event.previousStatus } : {}),
        ...(event.status ? { status: event.status } : {}),
        ...(event.previousActiveExtractionRunId !== undefined
          ? { previousActiveExtractionRunId: event.previousActiveExtractionRunId }
          : {}),
        ...(event.activeExtractionRunId !== undefined
          ? { activeExtractionRunId: event.activeExtractionRunId }
          : {}),
        ...(event.errorCode ? { errorCode: event.errorCode } : {})
      }
    });
  };
}
