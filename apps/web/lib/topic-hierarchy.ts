/**
 * P2-T02 application-facing topic backfill module.
 *
 * The implementation lives in `@paper-viewer/db/topic-backfill` so the same
 * engine can be run by the operator CLI, exercised by real-PostgreSQL tests,
 * and reused by later P2 tasks. This module is the stable import point for
 * web/server code and re-exports the pure normalization rules from core.
 *
 * P2-T02 does not expose these functions over HTTP. The backfill is an
 * operator-only, additive migration; topic CRUD and paper-topic management
 * belong to P2-T03+.
 */
export {
  DEFAULT_TOPIC_BACKFILL_BATCH_SIZE,
  MAX_TOPIC_BACKFILL_BATCH_SIZE,
  runTopicBackfill
} from "@paper-viewer/db/topic-backfill";

export type {
  TopicBackfillFailure,
  TopicBackfillOptions,
  TopicBackfillPaperTagReport,
  TopicBackfillProgress,
  TopicBackfillRejection,
  TopicBackfillReport,
  TopicBackfillSource,
  TopicBackfillSourceReport,
  TopicBackfillTotals,
  TopicBackfillWorkspaceReport
} from "@paper-viewer/db/topic-backfill";

export {
  DEFAULT_TOPIC_SLUG_HASH_LENGTH,
  MAX_TOPIC_NAME_LENGTH,
  MAX_TOPIC_SLUG_BASE_LENGTH,
  buildTopicSlug,
  normalizeTopicName,
  previewLegacyValue,
  slugifyTopicName,
  stableTopicHash,
  topicSlugCandidate
} from "@paper-viewer/core/topic-backfill";

export type {
  NormalizedTopicName,
  TopicNameNormalization,
  TopicNameRejectionReason
} from "@paper-viewer/core/topic-backfill";
