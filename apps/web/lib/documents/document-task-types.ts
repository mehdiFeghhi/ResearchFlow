/**
 * T3-6 — shared document task type identifiers.
 *
 * Kept in a dependency-free module so the background worker guard, the
 * canonical lifecycle service and the heavy extraction/chunk handlers can all
 * reference the same strings without importing each other.
 */
export const DOCUMENT_EXTRACT_TASK_TYPE = "document.extract";
export const DOCUMENT_CHUNK_TASK_TYPE = "document.chunk";
export const DOCUMENT_BACKFILL_TASK_TYPE = "document.backfill";
