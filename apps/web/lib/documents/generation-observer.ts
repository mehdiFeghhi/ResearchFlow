import type {
  GenerationLifecycleAction,
  GenerationLifecycleEvent,
  GenerationLifecycleObserver
} from "@paper-viewer/db/generation";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

/**
 * T3-4a — canonical-logging adapter for combined generation activation.
 *
 * The event carries identifiers, states, extractor identity and counts only.
 * Page text, block text, chunk text and PDF bytes are never included.
 */

const EVENT_BY_ACTION: Record<GenerationLifecycleAction, string> = {
  ACTIVATED: LOG_EVENTS.DOCUMENT_GENERATION_ACTIVATED
};

export type GenerationObserverOptions = {
  service?: string;
};

export function createGenerationLifecycleObserver(
  options: GenerationObserverOptions = {}
): GenerationLifecycleObserver {
  const log = createLogger({
    category: "DOCUMENT_EXTRACTION",
    subsystem: "EXTRACTION",
    service: options.service ?? "researchflow-web"
  });

  return (event: GenerationLifecycleEvent): void => {
    log.log({
      event: EVENT_BY_ACTION[event.action],
      level: event.outcome === "FAILURE" ? "ERROR" : "INFO",
      message: "Document generation activated",
      outcome: event.outcome,
      workspaceId: event.workspaceId,
      resourceType: "DocumentVersion",
      resourceId: event.documentVersionId,
      operation: event.action,
      metadata: {
        documentId: event.documentId,
        documentVersionId: event.documentVersionId,
        extractionRunId: event.extractionRunId,
        chunkSetId: event.chunkSetId,
        pageCount: event.pageCount,
        chunkCount: event.chunkCount,
        extractor: event.extractor,
        previousActiveExtractionRunId: event.previousActiveExtractionRunId,
        previousActiveChunkSetId: event.previousActiveChunkSetId,
        ...(event.errorCode ? { errorCode: event.errorCode } : {})
      }
    });
  };
}
