import type { ActivityType } from "./background/activities";
import { recordActivity, type ActivityDb } from "./background/activities";

/**
 * P4-T05 — human ResearchTask activity events.
 *
 * These events reuse the existing Activity table/feed and never the machine
 * `TASK_*` vocabulary. Metadata is a flat allowlist of ids, statuses and tiny
 * structural flags: no title, description, deliverable text, annotation quote,
 * body, path, URL or credential is admitted.
 */

export const RESEARCH_TASK_ACTIVITY_RESOURCE_TYPE = "research_task";

export const RESEARCH_TASK_ACTIVITY_TYPES = [
  "RESEARCH_TASK_CREATED",
  "RESEARCH_TASK_UPDATED",
  "RESEARCH_TASK_STATUS_CHANGED",
  "RESEARCH_TASK_ASSIGNED",
  "RESEARCH_TASK_UNASSIGNED",
  "RESEARCH_TASK_ARCHIVED",
  "RESEARCH_TASK_DEPENDENCY_ADDED",
  "RESEARCH_TASK_DEPENDENCY_REMOVED",
  "RESEARCH_TASK_DELIVERABLE_SUBMITTED",
  "RESEARCH_TASK_DELIVERABLE_WITHDRAWN"
] as const satisfies readonly ActivityType[];

export type ResearchTaskActivityType = (typeof RESEARCH_TASK_ACTIVITY_TYPES)[number];

const METADATA_KEYS = [
  "status",
  "fromStatus",
  "toStatus",
  "assigneeId",
  "previousAssigneeId",
  "reassigned",
  "dependencyId",
  "dependsOnTaskId",
  "deliverableId",
  "kind",
  "paperId",
  "annotationId",
  "topicId",
  "reason",
  "fields"
] as const;

type MetadataKey = (typeof METADATA_KEYS)[number];
type MetadataValue = string | number | boolean | null;
export type ResearchTaskActivityMetadata = Partial<Record<MetadataKey, MetadataValue>>;

export function buildResearchTaskActivityMetadata(
  input: unknown
): ResearchTaskActivityMetadata | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const result: ResearchTaskActivityMetadata = {};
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

export async function recordResearchTaskActivity(
  db: ActivityDb,
  input: {
    workspaceId: string;
    actor: { id: string; name: string | null };
    type: ResearchTaskActivityType;
    taskId: string;
    metadata?: unknown;
  }
): Promise<string> {
  return recordActivity(db, {
    workspaceId: input.workspaceId,
    actorId: input.actor.id,
    actorName: input.actor.name,
    type: input.type,
    resourceType: RESEARCH_TASK_ACTIVITY_RESOURCE_TYPE,
    resourceId: input.taskId,
    metadata: buildResearchTaskActivityMetadata(input.metadata)
  });
}
