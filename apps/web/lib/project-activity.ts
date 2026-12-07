import type { ActivityType } from "./background/activities";
import { recordActivity, type ActivityDb } from "./background/activities";

/**
 * Project Manager V1 — Project Activity events.
 *
 * These reuse the existing Activity table/feed. Metadata is a flat allowlist of
 * ids/field names only: no Project name, description, Task title, Paper title,
 * lead name, email or other content is admitted. Actor attribution uses the
 * existing D-11 name snapshot in `recordActivity`.
 */

export const PROJECT_ACTIVITY_RESOURCE_TYPE = "project";

export const PROJECT_ACTIVITY_TYPES = [
  "PROJECT_CREATED",
  "PROJECT_UPDATED",
  "PROJECT_ARCHIVED",
  "PROJECT_RESTORED",
  "PROJECT_DELETED",
  "PROJECT_TASK_ASSOCIATED",
  "PROJECT_TASK_MOVED",
  "PROJECT_TASK_REMOVED",
  "PROJECT_LEAD_ASSIGNED",
  "PROJECT_LEAD_REASSIGNED",
  "PROJECT_LEAD_REMOVED"
] as const satisfies readonly ActivityType[];

export type ProjectActivityType = (typeof PROJECT_ACTIVITY_TYPES)[number];

const METADATA_KEYS = [
  "fields",
  "taskId",
  "fromProjectId",
  "toProjectId",
  "fromMembershipId",
  "toMembershipId"
] as const;

type MetadataKey = (typeof METADATA_KEYS)[number];
type MetadataValue = string | number | boolean | null;
export type ProjectActivityMetadata = Partial<Record<MetadataKey, MetadataValue>>;

export function buildProjectActivityMetadata(
  input: unknown
): ProjectActivityMetadata | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const result: ProjectActivityMetadata = {};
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

export async function recordProjectActivity(
  db: ActivityDb,
  input: {
    workspaceId: string;
    actor: { id: string; name: string | null };
    type: ProjectActivityType;
    projectId: string;
    metadata?: unknown;
  }
): Promise<string> {
  return recordActivity(db, {
    workspaceId: input.workspaceId,
    actorId: input.actor.id,
    actorName: input.actor.name,
    type: input.type,
    resourceType: PROJECT_ACTIVITY_RESOURCE_TYPE,
    resourceId: input.projectId,
    metadata: buildProjectActivityMetadata(input.metadata)
  });
}
