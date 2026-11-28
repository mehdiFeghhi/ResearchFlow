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
  | "CONTENT_SHARED";

export type RecordActivityInput = {
  workspaceId: string;
  actorId: string;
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

export function listActivities(
  db: ActivityDb,
  workspaceId: string,
  filters: { type?: ActivityType; resourceType?: string; resourceId?: string; limit?: number } = {}
): Promise<unknown[]> {
  return db.activity.findMany({
    where: {
      workspaceId,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {})
    },
    orderBy: [{ createdAt: "desc" }],
    take: Math.min(Math.max(filters.limit ?? 50, 1), 200)
  });
}
