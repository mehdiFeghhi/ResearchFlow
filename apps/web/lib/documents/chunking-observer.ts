import type {
  ChunkLifecycleAction,
  ChunkLifecycleEvent,
  ChunkLifecycleObserver
} from "@paper-viewer/db/chunking";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS, type LogLevel } from "@/lib/logging/types";

/**
 * T3-3 — canonical-logging adapter for chunking lifecycle events.
 *
 * The persistence layer emits identifiers, states and counts only. This adapter
 * maps them to the existing Observability v1 logger; it never receives chunk
 * text, page text, credentials or raw provider payloads.
 */

const EVENT_BY_ACTION: Record<ChunkLifecycleAction, string> = {
  CREATED: LOG_EVENTS.CHUNK_SET_CREATED,
  READY: LOG_EVENTS.CHUNK_SET_READY,
  FAILED: LOG_EVENTS.CHUNK_SET_FAILED,
  ACTIVATED: LOG_EVENTS.CHUNK_SET_ACTIVATED
};

const MESSAGE_BY_ACTION: Record<ChunkLifecycleAction, string> = {
  CREATED: "Chunk set created",
  READY: "Chunk set ready",
  FAILED: "Chunk set failed",
  ACTIVATED: "Chunk set activated"
};

export type ChunkObserverOptions = {
  service?: string;
};

export function createChunkLifecycleObserver(
  options: ChunkObserverOptions = {}
): ChunkLifecycleObserver {
  const log = createLogger({
    category: "DOCUMENT_EXTRACTION",
    subsystem: "EXTRACTION",
    service: options.service ?? "researchflow-web"
  });

  return (event: ChunkLifecycleEvent): void => {
    const level: LogLevel = event.outcome === "FAILURE" ? "ERROR" : "INFO";

    log.log({
      event: EVENT_BY_ACTION[event.action],
      level,
      message: MESSAGE_BY_ACTION[event.action],
      outcome: event.outcome,
      workspaceId: event.workspaceId,
      resourceType: "ChunkSet",
      resourceId: event.chunkSetId,
      operation: event.action,
      metadata: {
        documentId: event.documentId,
        documentVersionId: event.documentVersionId,
        chunkSetId: event.chunkSetId,
        extractionRunId: event.extractionRunId,
        ...(event.chunkCount !== undefined ? { chunkCount: event.chunkCount } : {}),
        ...(event.previousStatus ? { previousStatus: event.previousStatus } : {}),
        ...(event.status ? { status: event.status } : {}),
        ...(event.previousActiveChunkSetId !== undefined
          ? { previousActiveChunkSetId: event.previousActiveChunkSetId }
          : {}),
        ...(event.activeChunkSetId !== undefined
          ? { activeChunkSetId: event.activeChunkSetId }
          : {}),
        ...(event.errorCode ? { errorCode: event.errorCode } : {})
      }
    });
  };
}
