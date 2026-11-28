/**
 * P2-T05 application-facing canonical paper-topic projection.
 *
 * The transactional implementation lives in `@paper-viewer/db/paper-topics` so
 * upload, ingest, save and digest paths all use the same legacy/canonical
 * dual-write rules and real-PostgreSQL tests exercise the same code.
 */
export {
  DEFAULT_MAX_LEGACY_TOPIC_TAGS,
  syncPaperTopics,
  syncPaperTopicsInTransaction
} from "@paper-viewer/db/paper-topics";

export type {
  PaperTopicSyncMode,
  SyncPaperTopicsParams,
  SyncPaperTopicsResult
} from "@paper-viewer/db/paper-topics";
