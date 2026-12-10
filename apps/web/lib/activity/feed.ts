import { recordActivity, type ActivityDb } from "@/lib/background/activities";

/**
 * M8 — member-feed events for the research work journal.
 *
 * Only ids and small scalar flags are admitted. Descriptions, times, project
 * names and member names never enter the feed: the canonical ActivitySession is
 * the source of truth and the feed must not leak a private note into a shared
 * surface.
 */
export const ACTIVITY_FEED_RESOURCE_TYPE = "activity-session";

export type ActivityFeedType =
  | "ACTIVITY_TIMER_STARTED"
  | "ACTIVITY_TIMER_STOPPED"
  | "ACTIVITY_SESSION_CREATED"
  | "ACTIVITY_SESSION_UPDATED"
  | "ACTIVITY_SESSION_DELETED"
  | "ACTIVITY_SESSION_CONFIRMED";

const METADATA_KEYS = [
  "sessionId",
  "projectId",
  "taskId",
  "categoryId",
  "source",
  "durationSeconds"
] as const;

type MetadataValue = string | number | boolean | null;

export function buildActivityFeedMetadata(
  input: unknown
): Partial<Record<(typeof METADATA_KEYS)[number], MetadataValue>> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const result: Partial<Record<(typeof METADATA_KEYS)[number], MetadataValue>> = {};
  for (const key of METADATA_KEYS) {
    const value = source[key];
    if (
      typeof value === "string" ||
      typeof value === "boolean" ||
      value === null ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      result[key] = typeof value === "string" ? value.slice(0, 200) : value;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

export async function recordActivityFeed(
  db: ActivityDb,
  input: {
    workspaceId: string;
    actor: { id: string; name: string | null };
    type: ActivityFeedType;
    sessionId: string;
    metadata?: unknown;
  }
): Promise<string | null> {
  const metadata = buildActivityFeedMetadata(input.metadata);
  try {
    return await recordActivity(db, {
      workspaceId: input.workspaceId,
      actorId: input.actor.id,
      actorName: input.actor.name,
      type: input.type,
      resourceType: ACTIVITY_FEED_RESOURCE_TYPE,
      resourceId: input.sessionId,
      ...(metadata ? { metadata } : {})
    });
  } catch {
    // The feed is not the source of truth; a failed feed write must never fail
    // a timer operation or a saved session.
    return null;
  }
}
