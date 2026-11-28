/**
 * P2-T02 — deterministic normalization for the legacy topic backfill.
 *
 * Legacy topic data lives in three unconstrained `String[]` columns:
 *   - `ResearchPreferences.topics`
 *   - `ResearchPreferences.keywords`
 *   - `WorkspacePaper.tags`
 *
 * Those arrays have no canonical identity, no casing rule, and may contain
 * duplicates, blanks or very long values. These helpers define the *only*
 * normalization used by the backfill:
 *
 *   display name = trimmed, Unicode NFC, whitespace-collapsed original text
 *   identity     = lower(display name)
 *   slug         = ASCII slug of the identity + a stable hash of the identity
 *
 * Identity is deliberately case-insensitive: "LLM Serving", "llm serving" and
 * "  LLM   Serving  " are the same canonical root topic. Different normalized
 * strings are *never* merged, even when they look like synonyms; synonym
 * resolution is an AI/human concern, not a migration concern.
 *
 * The slug always carries a hash suffix. Without it, two different identities
 * that ASCII-slugify to the same base (for example "LLM Serving" and
 * "LLM/Serving") would depend on processing order for their final slug. With
 * the suffix, a name always maps to the same candidate slug, independent of
 * batch size, source order or resume point. A genuine hash collision is still
 * resolved deterministically by the database writer (`-2`, `-3`, …).
 */

/** Refuse absurd legacy values instead of silently truncating them. */
export const MAX_TOPIC_NAME_LENGTH = 200;

/** Keep the readable part of a slug bounded; the hash carries the identity. */
export const MAX_TOPIC_SLUG_BASE_LENGTH = 64;

/** Ten hex characters (40 bits) keep the slug short with negligible collisions. */
export const DEFAULT_TOPIC_SLUG_HASH_LENGTH = 10;

export type TopicNameRejectionReason =
  | "not_a_string"
  | "empty"
  | "too_long"
  | "invalid_unicode";

export interface NormalizedTopicName {
  /** Cleaned display text, original casing preserved. */
  displayName: string;
  /** Case-insensitive canonical identity within one workspace. */
  identity: string;
  /** Deterministic, globally readable-per-workspace identity for upserts. */
  slug: string;
}

export type TopicNameNormalization =
  | { ok: true; value: NormalizedTopicName }
  | { ok: false; reason: TopicNameRejectionReason };

const CONTROL_AND_FORMAT = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
const WHITESPACE = /\s+/gu;
const UNPAIRED_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const NON_ASCII_SLUG = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

/**
 * Normalizes one legacy value. Never throws: a malformed value is reported so
 * the operator can inspect the preserved legacy row rather than losing it.
 */
export function normalizeTopicName(raw: unknown): TopicNameNormalization {
  if (typeof raw !== "string") {
    return { ok: false, reason: "not_a_string" };
  }

  let cleaned: string;
  try {
    cleaned = raw.normalize("NFC");
  } catch {
    return { ok: false, reason: "invalid_unicode" };
  }

  cleaned = cleaned
    .replace(CONTROL_AND_FORMAT, " ")
    .replace(WHITESPACE, " ")
    .trim();

  if (cleaned.length === 0) {
    return { ok: false, reason: "empty" };
  }

  if (UNPAIRED_SURROGATE.test(cleaned)) {
    return { ok: false, reason: "invalid_unicode" };
  }

  if ([...cleaned].length > MAX_TOPIC_NAME_LENGTH) {
    return { ok: false, reason: "too_long" };
  }

  const identity = cleaned.toLowerCase();
  return {
    ok: true,
    value: {
      displayName: cleaned,
      identity,
      slug: buildTopicSlug(identity)
    }
  };
}

/**
 * Stable FNV-1a 64-bit hash rendered as lowercase hex. This is intentionally a
 * pure function (no Node crypto import) so it can run in any workspace package.
 */
export function stableTopicHash(input: string, length = DEFAULT_TOPIC_SLUG_HASH_LENGTH): string {
  if (!Number.isInteger(length) || length < 1 || length > 16) {
    throw new RangeError("length must be an integer between 1 and 16");
  }

  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = (1n << 64n) - 1n;

  for (const character of input) {
    hash ^= BigInt(character.codePointAt(0)!);
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, "0").slice(0, length);
}

/** The readable part of a slug: ASCII-folded, dash-separated, bounded. */
export function slugifyTopicName(displayName: string): string {
  const base = displayName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(NON_ASCII_SLUG, "-")
    .replace(EDGE_DASHES, "")
    .slice(0, MAX_TOPIC_SLUG_BASE_LENGTH)
    .replace(EDGE_DASHES, "");

  return base.length > 0 ? base : "topic";
}

/**
 * Deterministic slug for a canonical identity:
 * `<ascii-base>-<40-bit stable hash>`.
 *
 * Every distinct identity therefore has a distinct candidate even when the
 * readable base is identical, and the same identity always has the same
 * candidate.
 */
export function buildTopicSlug(identity: string): string {
  return `${slugifyTopicName(identity)}-${stableTopicHash(identity)}`;
}

/**
 * Successive slug candidates for the (vanishingly unlikely) case where the
 * database already holds the candidate for a different identity.
 */
export function topicSlugCandidate(identity: string, attempt: number): string {
  const slug = buildTopicSlug(identity);
  return attempt === 0 ? slug : `${slug}-${attempt + 1}`;
}

/** Bounded, log-safe preview of an untrusted legacy value. */
export function previewLegacyValue(value: unknown, maxLength = 80): string {
  if (typeof value !== "string") {
    return `<${value === null ? "null" : typeof value}>`;
  }
  const singleLine = value.replace(WHITESPACE, " ");
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength)}…` : singleLine;
}
