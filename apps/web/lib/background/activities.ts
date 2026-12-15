/** P1-T05 — activity feed helpers. Metadata is sanitized before it is stored. */
import type { Prisma } from "@prisma/client";
import { sanitizeMetadata } from "./sanitize";

export type ActivityDb = {
  activity: {
    create(args: { data: Prisma.ActivityUncheckedCreateInput }): Promise<{ id: string }>;
    findMany(args: {
      where: Prisma.ActivityWhereInput;
      orderBy?: Prisma.ActivityOrderByWithRelationInput[];
      take?: number;
    }): Promise<unknown[]>;
  };
};

export type ActivityType =
  | "PAPER_CREATED" | "PAPER_UPDATED" | "PAPER_DELETED" | "PDF_UPLOADED"
  | "PAPER_PROCESSED" | "AI_ANALYSIS_REQUESTED" | "AI_ANALYSIS_COMPLETED"
  | "RESEARCH_COLLECTION_MODIFIED" | "USER_SETTINGS_CHANGED"
  | "TASK_CREATED" | "TASK_COMPLETED" | "TASK_FAILED" | "TASK_CANCELLED"
  // P1/D-08 workspace collaboration events (security events go to AuditEvent).
  | "WORKSPACE_CREATED" | "MEMBER_INVITED" | "MEMBER_JOINED" | "MEMBER_REMOVED"
  | "OWNERSHIP_TRANSFERRED"
  // P3-T04 — contribution mutations. PERSONAL artifacts never emit; CONTENT_SHARED
  // is declared for T05 (this task does not emit it or add a share endpoint).
  | "ANNOTATION_CREATED" | "ANNOTATION_UPDATED" | "ANNOTATION_DELETED"
  | "COMMENT_CREATED" | "COMMENT_UPDATED" | "COMMENT_DELETED"
  | "CONTENT_SHARED"
  // P4-T05 — human ResearchTask workflow events. Never reused for machine jobs.
  | "RESEARCH_TASK_CREATED" | "RESEARCH_TASK_UPDATED" | "RESEARCH_TASK_STATUS_CHANGED"
  | "RESEARCH_TASK_ASSIGNED" | "RESEARCH_TASK_UNASSIGNED" | "RESEARCH_TASK_ARCHIVED"
  | "RESEARCH_TASK_DEPENDENCY_ADDED" | "RESEARCH_TASK_DEPENDENCY_REMOVED"
  | "RESEARCH_TASK_DELIVERABLE_SUBMITTED" | "RESEARCH_TASK_DELIVERABLE_WITHDRAWN"
  // P5-T03 — discussion on a report/finding/task and explicit publication.
  | "DISCUSSION_CREATED" | "DISCUSSION_UPDATED" | "DISCUSSION_DELETED"
  | "CONTENT_PUBLISHED"
  // P5-T04 — WORKSPACE-visible reading-report/finding contribution events.
  | "READING_REPORT_CREATED" | "READING_REPORT_UPDATED" | "READING_REPORT_ARCHIVED"
  | "RESEARCH_FINDING_CREATED" | "RESEARCH_FINDING_UPDATED" | "RESEARCH_FINDING_ARCHIVED"
  // WF-1 — Journey path/node mutations. Journey metadata is filtered by the
  // Activity API's visibility helper before it is returned.
  | "JOURNEY_PATH_CREATED" | "JOURNEY_PATH_UPDATED" | "JOURNEY_PATH_ARCHIVED"
  | "JOURNEY_PATH_RESTORED" | "JOURNEY_NODE_ADDED" | "JOURNEY_NODE_REMOVED"
  | "JOURNEY_NODE_STATUS_CHANGED" | "JOURNEY_NODE_MOVED"
  | "JOURNEY_CREATED" | "JOURNEY_UPDATED" | "JOURNEY_ARCHIVED"
  | "JOURNEY_NODE_LAYOUT_UPDATED"
  // Project Manager V1 — Project lifecycle, Task association and Project Lead.
  | "PROJECT_CREATED" | "PROJECT_UPDATED" | "PROJECT_ARCHIVED" | "PROJECT_RESTORED"
  | "PROJECT_DELETED"
  | "PROJECT_TASK_ASSOCIATED" | "PROJECT_TASK_MOVED" | "PROJECT_TASK_REMOVED"
  | "PROJECT_LEAD_ASSIGNED" | "PROJECT_LEAD_REASSIGNED" | "PROJECT_LEAD_REMOVED"
  // M8 — research work journal. Metadata is ids/flags only.
  | "ACTIVITY_SESSION_CREATED" | "ACTIVITY_SESSION_UPDATED" | "ACTIVITY_SESSION_DELETED"
  | "ACTIVITY_SESSION_CONFIRMED" | "ACTIVITY_TIMER_STARTED" | "ACTIVITY_TIMER_STOPPED";

export type RecordActivityInput = {
  workspaceId: string;
  actorId: string;
  /** Immutable display name; D-11 keeps the event after actor deletion. */
  actorName?: string | null;
  type: ActivityType;
  resourceType: string;
  resourceId?: string;
  metadata?: unknown;
};

export async function recordActivity(db: ActivityDb, input: RecordActivityInput): Promise<string> {
  const metadata = sanitizeMetadata(input.metadata);
  const row = await db.activity.create({
    data: {
      workspaceId: input.workspaceId,
      actorId: input.actorId,
      actorNameSnapshot: (input.actorName?.trim() || input.actorId).slice(0, 200),
      type: input.type,
      resourceType: input.resourceType.slice(0, 100),
      resourceId: input.resourceId?.slice(0, 200) ?? null,
      ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {})
    }
  });
  return row.id;
}

/**
 * P3-T04 — contribution metadata allowlist.
 *
 * Activity rows are readable by every workspace member, so only resource ids
 * and small scalar labels may be stored. Body text, quoted passages, file
 * paths and URLs are never accepted here: unlike `sanitizeMetadata`, which
 * only drops credential-style keys, this builder admits an explicit set of
 * keys and nothing else.
 */
const CONTRIBUTION_METADATA_KEYS = [
  "paperId",
  "annotationId",
  "parentId",
  "annotationType",
  "labelCount"
] as const;

export type ContributionMetadataInput = Partial<
  Record<(typeof CONTRIBUTION_METADATA_KEYS)[number], string | number | boolean | null>
>;

export function buildContributionMetadata(input: unknown): ContributionMetadataInput | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const result: ContributionMetadataInput = {};
  for (const key of CONTRIBUTION_METADATA_KEYS) {
    const value = source[key];
    if (
      typeof value === "string" ||
      typeof value === "boolean" ||
      value === null ||
      (typeof value === "number" && Number.isFinite(value))
    ) {
      result[key] = value;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/** Record a contribution event with allowlisted metadata (P3-T04). */
export function recordContributionActivity(
  db: ActivityDb,
  input: Omit<RecordActivityInput, "metadata"> & { metadata?: unknown }
): Promise<string> {
  return recordActivity(db, {
    ...input,
    metadata: buildContributionMetadata(input.metadata)
  });
}

export type ActivityCursor = {
  v: 1;
  createdAt: string;
  id: string;
};

export class ActivityValidationError extends Error {
  readonly status = 400;

  constructor(message = "Invalid cursor") {
    super(message);
    this.name = "ActivityValidationError";
  }
}

export function encodeActivityCursor(cursor: ActivityCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeActivityCursor(raw: string): ActivityCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ActivityValidationError();
  }
  if (
    !decoded ||
    typeof decoded !== "object" ||
    (decoded as { v?: unknown }).v !== 1 ||
    typeof (decoded as { createdAt?: unknown }).createdAt !== "string" ||
    Number.isNaN(new Date((decoded as { createdAt: string }).createdAt).getTime()) ||
    typeof (decoded as { id?: unknown }).id !== "string" ||
    (decoded as { id: string }).id === ""
  ) {
    throw new ActivityValidationError();
  }
  const cursor = decoded as ActivityCursor;
  if (encodeActivityCursor(cursor) !== raw) {
    throw new ActivityValidationError();
  }
  return cursor;
}

function cursorWhere(cursor: string | undefined): Prisma.ActivityWhereInput {
  if (!cursor) return {};
  const payload = decodeActivityCursor(cursor);
  const createdAt = new Date(payload.createdAt);
  return {
    OR: [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: payload.id } }
    ]
  };
}

export async function listActivities(
  db: ActivityDb,
  workspaceId: string,
  filters: {
    type?: ActivityType;
    resourceType?: string;
    resourceId?: string;
    limit?: number;
    cursor?: string;
  } = {}
): Promise<{ activities: unknown[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const rows = await db.activity.findMany({
    where: {
      workspaceId,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...cursorWhere(filters.cursor)
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1
  });
  const page = rows.length > limit ? rows.slice(0, limit) : rows;
  const last = page.at(-1) as { createdAt?: Date; id?: string } | undefined;
  return {
    activities: page,
    nextCursor:
      rows.length > limit && last?.createdAt && last.id
        ? encodeActivityCursor({
            v: 1,
            createdAt:
              last.createdAt instanceof Date
                ? last.createdAt.toISOString()
                : String(last.createdAt),
            id: last.id
          })
        : null
  };
}
