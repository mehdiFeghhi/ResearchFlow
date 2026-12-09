/**
 * WF-3A remediation — one explicit task-activity contract shared by the
 * Workspace-scoped task endpoint and the activity UI.
 *
 * The legacy global `/api/activities` endpoint returns flat `actorId` /
 * `actorNameSnapshot` fields. The task-scoped endpoint returns an explicit
 * `actor` object. The normalizer keeps the UI on one shape without trusting
 * either endpoint's raw row.
 */

export type ResearchTaskActivityActor = {
  id: string | null;
  name: string;
  formerMember: boolean;
};

export type ResearchTaskActivityItem = {
  id: string;
  type: string;
  actor: ResearchTaskActivityActor;
  metadata: Record<string, string | number | boolean | null> | null;
  createdAt: string;
};

export type ResearchTaskActivityPage = {
  activities: ResearchTaskActivityItem[];
  nextCursor: string | null;
  limit: number;
};

export type RawResearchTaskActivityRow = {
  id: string;
  type: string;
  actor?: Partial<ResearchTaskActivityActor> | null;
  actorId?: string | null;
  actorNameSnapshot?: string | null;
  metadata?: unknown;
  createdAt: string;
};

function metadataOf(value: unknown): Record<string, string | number | boolean | null> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, string | number | boolean | null>;
}

export function normalizeResearchTaskActivity(
  row: RawResearchTaskActivityRow
): ResearchTaskActivityItem {
  if (row.actor && typeof row.actor === "object") {
    return {
      id: row.id,
      type: row.type,
      actor: {
        id: row.actor.id ?? null,
        name: typeof row.actor.name === "string" ? row.actor.name : "",
        formerMember:
          typeof row.actor.formerMember === "boolean"
            ? row.actor.formerMember
            : row.actor.id === null || row.actor.id === undefined
      },
      metadata: metadataOf(row.metadata),
      createdAt: row.createdAt
    };
  }

  return {
    id: row.id,
    type: row.type,
    actor: {
      id: row.actorId ?? null,
      name: row.actorNameSnapshot?.trim() || row.actorId || "",
      formerMember: row.actorId === null || row.actorId === undefined
    },
    metadata: metadataOf(row.metadata),
    createdAt: row.createdAt
  };
}
