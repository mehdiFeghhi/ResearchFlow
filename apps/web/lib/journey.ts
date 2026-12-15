import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { prisma } from "@paper-viewer/db";
import {
  JOURNEY_DESCRIPTION_MAX,
  JOURNEY_LAYOUT_MAX_RADIUS,
  JOURNEY_NAME_MAX,
  JOURNEY_NODE_PAGE_DEFAULT,
  JOURNEY_NODE_PAGE_MAX,
  JOURNEY_PATH_NAME_MAX,
  canEditJourneyLayout,
  canEditJourneyPath,
  canManageJourney,
  nextJourneyColorKey,
  normalizeJourneyName,
  normalizeJourneyPathName,
  type JourneyColorKeyValue,
  type JourneyEntityTypeValue,
  type JourneyNodeStatusValue
} from "@paper-viewer/core/journey";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import type {
  JourneyEntityType,
  JourneyNodeStatus,
  Prisma,
  PrismaClient
} from "@prisma/client";
import { recordActivity } from "./background/activities";
import { libraryResourceReadScopeWhere } from "./library-access";
import { buildResearchOutputVisibilityWhere } from "./research-outputs";

export { JOURNEY_NODE_PAGE_DEFAULT, JOURNEY_NODE_PAGE_MAX };

/**
 * WF-1 — Workspace-scoped Research Journey service.
 *
 * The Journey is a thin trajectory layer over canonical entities. Every read
 * re-authorizes each referenced entity through the existing Library, task,
 * topic, or D-02 visibility predicate before the node is returned, counted, or
 * grouped into a shared node. Inaccessible nodes are omitted entirely.
 *
 * Only a path owner may mutate their path. Workspace OWNER/ADMIN gain no
 * automatic authority over another researcher's trajectory.
 */

type JourneyDb = PrismaClient | Prisma.TransactionClient;

export type JourneyActor = {
  id: string;
  email: string;
  name: string | null;
};

export type JourneyViewer = {
  id: string;
  role: WorkspaceRole;
};

type JourneyPathRow = {
  id: string;
  workspaceId: string;
  journeyId: string;
  ownerId: string | null;
  ownerNameSnapshot: string;
  name: string;
  colorKey: JourneyColorKeyValue;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type JourneyPathNodeRow = {
  id: string;
  workspaceId: string;
  pathId: string;
  entityType: JourneyEntityType;
  entityId: string;
  status: JourneyNodeStatus;
  position: number;
  createdAt: Date;
  updatedAt: Date;
};

export type JourneyPaperTarget = {
  entityType: "PAPER";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  paperId: string;
  resourceId: string | null;
  authors: string | null;
  source: string | null;
  doi: string | null;
};

export type JourneyTaskTarget = {
  entityType: "TASK";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  status: string;
  priority: string;
  dueAt: string | null;
  assigneeName: string | null;
};

export type JourneyTopicTarget = {
  entityType: "TOPIC";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  description: string | null;
};

export type JourneyReportTarget = {
  entityType: "REPORT";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  status: string;
  visibility: string;
  authorName: string;
  paperTitle: string | null;
};

export type JourneyFindingTarget = {
  entityType: "FINDING";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  status: string;
  provenance: string;
  visibility: string;
  authorName: string;
  paperTitle: string | null;
};

export type JourneyWebsiteTarget = {
  entityType: "WEBSITE";
  entityId: string;
  title: string;
  href: string;
  archived: boolean;
  domain: string;
  resourceType: string;
  extractionStatus: string;
  accessStatus: string;
  version: number;
};

export type JourneyTargetDto =
  | JourneyPaperTarget
  | JourneyTaskTarget
  | JourneyTopicTarget
  | JourneyReportTarget
  | JourneyFindingTarget
  | JourneyWebsiteTarget;

export type JourneyParticipantDto = {
  pathId: string;
  pathName: string;
  ownerId: string | null;
  ownerName: string;
  colorKey: JourneyColorKeyValue;
  nodeStatus: JourneyNodeStatusValue;
};

export type JourneyNodeDto = {
  id: string;
  pathId: string;
  entityType: JourneyEntityTypeValue;
  entityId: string;
  status: JourneyNodeStatusValue;
  position: number;
  createdAt: string;
  updatedAt: string;
  target: JourneyTargetDto;
  participants: JourneyParticipantDto[];
};

export type JourneyDto = {
  id: string;
  name: string;
  description: string | null;
  createdBy: { id: string | null; name: string; formerMember: boolean };
  archivedAt: string | null;
  isCreator: boolean;
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
};

export type JourneyLayoutPositionDto = {
  entityType: JourneyEntityTypeValue;
  entityId: string;
  x: number;
  z: number;
  version: number;
  updatedBy: { id: string | null; name: string } | null;
  updatedAt: string;
};

export type JourneyLayoutDto = {
  scope: "shared" | "personal";
  positions: JourneyLayoutPositionDto[];
};

export type JourneyPathDto = {
  id: string;
  journeyId: string;
  name: string;
  colorKey: JourneyColorKeyValue;
  owner: { id: string | null; name: string; formerMember: boolean };
  archivedAt: string | null;
  isOwner: boolean;
  canEdit: boolean;
  nodeCount: number;
  /** True when the path has more stored rows beyond this bounded page. */
  hasMoreNodes: boolean;
  /** Cursor for the next stored page, or null when the page is complete. */
  nextNodeCursor: string | null;
  nodes: JourneyNodeDto[];
  createdAt: string;
  updatedAt: string;
};

export type JourneyPathPageDto = {
  path: JourneyPathDto;
  /** True when an entity-focus request resolved to an authorized node. */
  focusFound: boolean;
};

export type JourneySnapshotDto = {
  workspaceId: string;
  workspaceWritable: boolean;
  viewer: { id: string; role: WorkspaceRole };
  journey: JourneyDto | null;
  journeys: JourneyDto[];
  layout: JourneyLayoutDto;
  paths: JourneyPathDto[];
  generatedAt: string;
};

export type JourneyCandidateDto = {
  entityType: JourneyEntityTypeValue;
  entityId: string;
  title: string;
  subtitle: string | null;
};

export type JourneyErrorCode =
  | "INVALID_INPUT"
  | "PATH_NOT_FOUND"
  | "NODE_NOT_FOUND"
  | "ENTITY_NOT_FOUND"
  | "PATH_ARCHIVED"
  | "JOURNEY_NOT_FOUND"
  | "JOURNEY_ARCHIVED"
  | "LAYOUT_CONFLICT"
  | "FORBIDDEN";

export class JourneyError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: JourneyErrorCode
  ) {
    super(message);
    this.name = "JourneyError";
  }
}

const JOURNEY_ENTITY_TYPES = new Set<JourneyEntityTypeValue>([
  "PAPER",
  "TASK",
  "TOPIC",
  "REPORT",
  "FINDING",
  "WEBSITE"
]);

const JOURNEY_NODE_STATUSES = new Set<JourneyNodeStatusValue>([
  "PLANNED",
  "ACTIVE",
  "COMPLETED",
  "BLOCKED",
  "ABANDONED"
]);

/**
 * Bounded Journey reading. The snapshot is intentionally not an unbounded
 * "load the whole Workspace" contract: each path returns at most this many
 * nodes per request, and clients page with the cursor.
 */
const JOURNEY_TARGET_CHUNK_SIZE = 500;
const JOURNEY_PARTICIPANT_CHUNK_SIZE = 200;

type JourneyNodeCursor = {
  v: 1;
  pathId: string;
  position: number;
  createdAt: string;
  id: string;
};

const JOURNEY_CURSOR_KEY = createHash("sha256")
  .update(`journey-cursor:${process.env.AUTH_SECRET ?? "wf21-journey-cursor-test-secret"}`)
  .digest();

function clampNodeLimit(value: number | undefined): number {
  const limit = value ?? JOURNEY_NODE_PAGE_DEFAULT;
  if (!Number.isFinite(limit)) return JOURNEY_NODE_PAGE_DEFAULT;
  return Math.min(Math.max(Math.trunc(limit), 1), JOURNEY_NODE_PAGE_MAX);
}

/**
 * Cursors are authenticated-encrypted, not just base64 JSON. A page may end on
 * a row whose canonical target is hidden from the viewer; an opaque cursor
 * prevents that row's id, position or timestamp from being decoded by the
 * client while still preserving keyset pagination.
 */
export function encodeJourneyNodeCursor(cursor: JourneyNodeCursor): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", JOURNEY_CURSOR_KEY, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(cursor), "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString("base64url");
}

export function decodeJourneyNodeCursor(
  raw: string,
  pathId: string
): JourneyNodeCursor {
  let decoded: unknown;
  try {
    const payload = Buffer.from(raw, "base64url");
    if (payload.length <= 28) throw new Error("cursor too short");
    const iv = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", JOURNEY_CURSOR_KEY, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]).toString("utf8");
    decoded = JSON.parse(plaintext);
  } catch {
    throw new JourneyError("Invalid Journey cursor", 400, "INVALID_INPUT");
  }
  if (!decoded || typeof decoded !== "object") {
    throw new JourneyError("Invalid Journey cursor", 400, "INVALID_INPUT");
  }
  const cursor = decoded as Record<string, unknown>;
  if (
    cursor.v !== 1 ||
    cursor.pathId !== pathId ||
    typeof cursor.position !== "number" ||
    !Number.isInteger(cursor.position) ||
    cursor.position < 0 ||
    typeof cursor.createdAt !== "string" ||
    Number.isNaN(new Date(cursor.createdAt).getTime()) ||
    typeof cursor.id !== "string" ||
    cursor.id.length === 0
  ) {
    throw new JourneyError("Invalid Journey cursor", 400, "INVALID_INPUT");
  }
  return {
    v: 1,
    pathId,
    position: cursor.position,
    createdAt: new Date(cursor.createdAt).toISOString(),
    id: cursor.id
  };
}

function nodeCursorWhere(cursor: JourneyNodeCursor): Prisma.JourneyPathNodeWhereInput {
  const createdAt = new Date(cursor.createdAt);
  return {
    OR: [
      { position: { gt: cursor.position } },
      {
        position: cursor.position,
        createdAt: { gt: createdAt }
      },
      {
        position: cursor.position,
        createdAt,
        id: { gt: cursor.id }
      }
    ]
  };
}

function nodeCursorFromRow(
  pathId: string,
  row: Pick<JourneyPathNodeRow, "position" | "createdAt" | "id">
): string {
  return encodeJourneyNodeCursor({
    v: 1,
    pathId,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    id: row.id
  });
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function entityKey(entityType: string, entityId: string): string {
  return `${entityType}:${entityId}`;
}

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function formatAuthors(value: Prisma.JsonValue): string | null {
  if (!Array.isArray(value)) return null;
  const names = value.filter((entry): entry is string => typeof entry === "string");
  if (names.length === 0) return null;
  return names.slice(0, 4).join(", ") + (names.length > 4 ? ` +${names.length - 4}` : "");
}

function normalizeName(value: string): string {
  const name = normalizeJourneyPathName(value);
  if (name.length === 0 || name.length > JOURNEY_PATH_NAME_MAX) {
    throw new JourneyError(
      `Path name must be between 1 and ${JOURNEY_PATH_NAME_MAX} characters`,
      400,
      "INVALID_INPUT"
    );
  }
  return name;
}

function assertEntityType(value: string): JourneyEntityTypeValue {
  if (!JOURNEY_ENTITY_TYPES.has(value as JourneyEntityTypeValue)) {
    throw new JourneyError("Unknown Journey entity type", 400, "INVALID_INPUT");
  }
  return value as JourneyEntityTypeValue;
}

function assertNodeStatus(value: string): JourneyNodeStatusValue {
  if (!JOURNEY_NODE_STATUSES.has(value as JourneyNodeStatusValue)) {
    throw new JourneyError("Unknown Journey node status", 400, "INVALID_INPUT");
  }
  return value as JourneyNodeStatusValue;
}

function validateEntityId(value: string): string {
  const id = value.trim();
  if (id.length === 0 || id.length > 200) {
    throw new JourneyError("Invalid Journey entity id", 400, "INVALID_INPUT");
  }
  return id;
}

async function loadPaperTargets(
  db: JourneyDb,
  workspaceId: string,
  viewerId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;

  const rows = await db.workspacePaper.findMany({
    where: {
      workspaceId,
      paperId: { in: ids },
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(viewerId) }
    },
    select: {
      paperId: true,
      paper: {
        select: { title: true, authors: true, source: true, doi: true }
      },
      libraryResource: { select: { id: true, state: true } }
    }
  });

  for (const row of rows) {
    const resource = row.libraryResource;
    out.set(entityKey("PAPER", row.paperId), {
      entityType: "PAPER",
      entityId: row.paperId,
      title: row.paper.title,
      href: resource ? `/library/${resource.id}` : `/papers/${row.paperId}?from=library`,
      archived: resource?.state === "ARCHIVED",
      paperId: row.paperId,
      resourceId: resource?.id ?? null,
      authors: formatAuthors(row.paper.authors),
      source: row.paper.source,
      doi: row.paper.doi
    });
  }
  return out;
}

async function loadTaskTargets(
  db: JourneyDb,
  workspaceId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;

  const rows = await db.researchTask.findMany({
    where: { workspaceId, id: { in: ids } },
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      dueAt: true,
      archivedAt: true,
      assignments: {
        where: { removedAt: null, assigneeMembershipId: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { assigneeNameSnapshot: true }
      }
    }
  });

  for (const row of rows) {
    out.set(entityKey("TASK", row.id), {
      entityType: "TASK",
      entityId: row.id,
      title: row.title,
      href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(row.id)}`,
      archived: row.archivedAt !== null,
      status: row.status,
      priority: row.priority,
      dueAt: toIso(row.dueAt),
      assigneeName: row.assignments[0]?.assigneeNameSnapshot ?? null
    });
  }
  return out;
}

async function loadTopicTargets(
  db: JourneyDb,
  workspaceId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;

  const rows = await db.topic.findMany({
    where: { workspaceId, id: { in: ids } },
    select: { id: true, name: true, description: true, archivedAt: true }
  });

  for (const row of rows) {
    out.set(entityKey("TOPIC", row.id), {
      entityType: "TOPIC",
      entityId: row.id,
      title: row.name,
      href: "/topics",
      archived: row.archivedAt !== null,
      description: row.description
    });
  }
  return out;
}

async function loadReportTargets(
  db: JourneyDb,
  workspaceId: string,
  viewerId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;

  const rows = await db.readingReport.findMany({
    where: {
      workspaceId,
      id: { in: ids },
      ...buildResearchOutputVisibilityWhere(viewerId)
    },
    select: {
      id: true,
      title: true,
      status: true,
      visibility: true,
      authorNameSnapshot: true,
      archivedAt: true,
      paper: { select: { paper: { select: { title: true } } } }
    }
  });

  for (const row of rows) {
    out.set(entityKey("REPORT", row.id), {
      entityType: "REPORT",
      entityId: row.id,
      title: row.title,
      href: "/reports",
      archived: row.archivedAt !== null,
      status: row.status,
      visibility: row.visibility,
      authorName: row.authorNameSnapshot,
      paperTitle: row.paper?.paper.title ?? null
    });
  }
  return out;
}

async function loadFindingTargets(
  db: JourneyDb,
  workspaceId: string,
  viewerId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;

  const rows = await db.researchFinding.findMany({
    where: {
      workspaceId,
      id: { in: ids },
      ...buildResearchOutputVisibilityWhere(viewerId)
    },
    select: {
      id: true,
      statement: true,
      status: true,
      provenance: true,
      visibility: true,
      authorNameSnapshot: true,
      archivedAt: true,
      paper: { select: { paper: { select: { title: true } } } }
    }
  });

  for (const row of rows) {
    out.set(entityKey("FINDING", row.id), {
      entityType: "FINDING",
      entityId: row.id,
      title: row.statement,
      href: "/reports",
      archived: row.archivedAt !== null,
      status: row.status,
      provenance: row.provenance,
      visibility: row.visibility,
      authorName: row.authorNameSnapshot,
      paperTitle: row.paper?.paper.title ?? null
    });
  }
  return out;
}

async function loadWebsiteTargets(
  db: JourneyDb,
  workspaceId: string,
  ids: string[]
): Promise<Map<string, JourneyTargetDto>> {
  const out = new Map<string, JourneyTargetDto>();
  if (ids.length === 0) return out;
  const rows = await db.websiteResource.findMany({
    where: { workspaceId, id: { in: ids } },
    select: {
      id: true,
      title: true,
      domain: true,
      resourceType: true,
      extractionStatus: true,
      accessStatus: true,
      currentVersion: true
    }
  });
  for (const row of rows) {
    out.set(entityKey("WEBSITE", row.id), {
      entityType: "WEBSITE",
      entityId: row.id,
      title: row.title,
      href: `/w/${encodeURIComponent(workspaceId)}/websites/${encodeURIComponent(row.id)}`,
      archived: false,
      domain: row.domain,
      resourceType: row.resourceType,
      extractionStatus: row.extractionStatus,
      accessStatus: row.accessStatus,
      version: row.currentVersion
    });
  }
  return out;
}

/**
 * Load only the canonical targets the viewer may read. Missing, foreign, and
 * inaccessible ids are all absent from the returned map.
 *
 * Large pages are split into bounded ID chunks before querying. PostgreSQL's
 * parser has a finite stack, and a single 9k+ parameter relational query can
 * fail with `54001 stack depth limit exceeded`. Chunking keeps the contract
 * bounded independently of page size.
 */
async function loadVisibleTargets(
  db: JourneyDb,
  workspaceId: string,
  viewerId: string,
  references: Array<{ entityType: JourneyEntityType; entityId: string }>
): Promise<Map<string, JourneyTargetDto>> {
  const byType = (type: JourneyEntityTypeValue) => [
    ...new Set(
      references
        .filter((ref) => ref.entityType === type)
        .map((ref) => ref.entityId)
    )
  ];

  const loadChunked = async (
    ids: string[],
    load: (chunk: string[]) => Promise<Map<string, JourneyTargetDto>>
  ): Promise<Map<string, JourneyTargetDto>> => {
    const out = new Map<string, JourneyTargetDto>();
    for (const chunk of chunkItems(ids, JOURNEY_TARGET_CHUNK_SIZE)) {
      const map = await load(chunk);
      for (const [key, value] of map) out.set(key, value);
    }
    return out;
  };

  const [papers, tasks, topics, reports, findings, websites] = await Promise.all([
    loadChunked(byType("PAPER"), (ids) =>
      loadPaperTargets(db, workspaceId, viewerId, ids)
    ),
    loadChunked(byType("TASK"), (ids) => loadTaskTargets(db, workspaceId, ids)),
    loadChunked(byType("TOPIC"), (ids) => loadTopicTargets(db, workspaceId, ids)),
    loadChunked(byType("REPORT"), (ids) =>
      loadReportTargets(db, workspaceId, viewerId, ids)
    ),
    loadChunked(byType("FINDING"), (ids) =>
      loadFindingTargets(db, workspaceId, viewerId, ids)
    ),
    loadChunked(byType("WEBSITE"), (ids) => loadWebsiteTargets(db, workspaceId, ids))
  ]);

  const out = new Map<string, JourneyTargetDto>();
  for (const map of [papers, tasks, topics, reports, findings, websites]) {
    for (const [key, value] of map) out.set(key, value);
  }
  return out;
}

async function loadVisiblePaths(
  db: JourneyDb,
  workspaceId: string,
  viewerId: string,
  includeArchived: boolean,
  journeyId?: string
): Promise<JourneyPathRow[]> {
  const rows = await db.journeyPath.findMany({
    where: {
      workspaceId,
      ...(journeyId ? { journeyId } : {}),
      ...(includeArchived
        ? { OR: [{ archivedAt: null }, { ownerId: viewerId }] }
        : { archivedAt: null })
    },
    orderBy: [{ archivedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      workspaceId: true,
      journeyId: true,
      ownerId: true,
      ownerNameSnapshot: true,
      name: true,
      colorKey: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true
    }
  });
  return rows as JourneyPathRow[];
}

type JourneyNodePage = {
  pageRows: JourneyPathNodeRow[];
  hasMore: boolean;
  nextNodeCursor: string | null;
};

function nodeInclusiveWhere(row: Pick<JourneyPathNodeRow, "position" | "createdAt" | "id">): Prisma.JourneyPathNodeWhereInput {
  return {
    OR: [
      { position: row.position, createdAt: row.createdAt, id: row.id },
      { position: { gt: row.position } },
      { position: row.position, createdAt: { gt: row.createdAt } },
      { position: row.position, createdAt: row.createdAt, id: { gt: row.id } }
    ]
  };
}

async function loadNodePage(
  db: JourneyDb,
  workspaceId: string,
  pathId: string,
  limit: number,
  options: {
    cursor?: JourneyNodeCursor;
    inclusiveStart?: Pick<JourneyPathNodeRow, "position" | "createdAt" | "id">;
  } = {}
): Promise<JourneyNodePage> {
  const where: Prisma.JourneyPathNodeWhereInput = {
    workspaceId,
    pathId,
    ...(options.inclusiveStart
      ? nodeInclusiveWhere(options.inclusiveStart)
      : options.cursor
        ? nodeCursorWhere(options.cursor)
        : {})
  };
  const rows = await db.journeyPathNode.findMany({
    where,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    select: {
      id: true,
      workspaceId: true,
      pathId: true,
      entityType: true,
      entityId: true,
      status: true,
      position: true,
      createdAt: true,
      updatedAt: true
    }
  });
  const hasMore = rows.length > limit;
  const pageRows = (hasMore ? rows.slice(0, limit) : rows) as JourneyPathNodeRow[];
  const last = pageRows.at(-1);
  return {
    pageRows,
    hasMore,
    nextNodeCursor: hasMore && last ? nodeCursorFromRow(pathId, last) : null
  };
}

async function loadParticipantsForPage(
  db: JourneyDb,
  workspaceId: string,
  references: Array<{ entityType: JourneyEntityType; entityId: string }>,
  paths: JourneyPathRow[]
): Promise<Map<string, JourneyParticipantDto[]>> {
  const out = new Map<string, JourneyParticipantDto[]>();
  const uniqueRefs = new Map<string, { entityType: JourneyEntityType; entityId: string }>();
  for (const ref of references) {
    uniqueRefs.set(entityKey(ref.entityType, ref.entityId), ref);
  }
  if (uniqueRefs.size === 0) return out;

  const pathById = new Map(paths.map((path) => [path.id, path]));
  const pathOrder = new Map(paths.map((path, index) => [path.id, index]));

  for (const chunk of chunkItems([...uniqueRefs.values()], JOURNEY_PARTICIPANT_CHUNK_SIZE)) {
    const rows = await db.journeyPathNode.findMany({
      where: {
        workspaceId,
        OR: chunk.map((ref) => ({
          entityType: ref.entityType,
          entityId: ref.entityId
        }))
      },
      select: {
        pathId: true,
        entityType: true,
        entityId: true,
        status: true
      }
    });
    for (const row of rows) {
      const path = pathById.get(row.pathId);
      if (!path) continue; // hidden or foreign path
      const key = entityKey(row.entityType, row.entityId);
      const list = out.get(key) ?? [];
      list.push({
        pathId: path.id,
        pathName: path.name,
        ownerId: path.ownerId,
        ownerName: path.ownerNameSnapshot,
        colorKey: path.colorKey,
        nodeStatus: row.status as JourneyNodeStatusValue
      });
      out.set(key, list);
    }
  }

  for (const list of out.values()) {
    list.sort((a, b) => {
      const orderA = pathOrder.get(a.pathId) ?? Number.MAX_SAFE_INTEGER;
      const orderB = pathOrder.get(b.pathId) ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB || a.pathId.localeCompare(b.pathId);
    });
  }
  return out;
}

function buildNodeDto(
  row: JourneyPathNodeRow,
  target: JourneyTargetDto,
  participants: JourneyParticipantDto[]
): JourneyNodeDto {
  return {
    id: row.id,
    pathId: row.pathId,
    entityType: row.entityType as JourneyEntityTypeValue,
    entityId: row.entityId,
    status: row.status as JourneyNodeStatusValue,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    target,
    participants
  };
}

type JourneyActivityRecord = {
  resourceType?: unknown;
  resourceId?: unknown;
  metadata?: unknown;
};

function activityMetadata(row: JourneyActivityRecord): Record<string, unknown> | null {
  if (!row.metadata || typeof row.metadata !== "object" || Array.isArray(row.metadata)) {
    return null;
  }
  return row.metadata as Record<string, unknown>;
}

function activityString(
  metadata: Record<string, unknown> | null,
  key: string
): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function activityEntityType(
  metadata: Record<string, unknown> | null
): JourneyEntityType | null {
  const value = metadata?.entityType;
  return typeof value === "string" && JOURNEY_ENTITY_TYPES.has(value as JourneyEntityTypeValue)
    ? (value as JourneyEntityType)
    : null;
}

/**
 * Visibility filter for Journey Activity rows.
 *
 * Activity metadata is retained for owner history and future audit, but a
 * Workspace member must not learn about a canonical resource or archived path
 * they cannot see. This applies the same canonical authorization used by the
 * Journey snapshot, after batching the referenced paths and nodes.
 */
export async function filterVisibleJourneyActivities<T>(
  input: { workspaceId: string; viewerId: string; activities: T[] },
  db: JourneyDb = prisma
): Promise<T[]> {
  if (input.activities.length === 0) {
    return input.activities;
  }

  const rows = input.activities as JourneyActivityRecord[];
  const nodeIds = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    if (row.resourceType === "journey_path_node" && typeof row.resourceId === "string") {
      nodeIds.add(row.resourceId);
    }
  }
  const nodes =
    nodeIds.size === 0
      ? []
      : await db.journeyPathNode.findMany({
          where: { workspaceId: input.workspaceId, id: { in: [...nodeIds] } },
          select: { id: true, pathId: true, entityType: true, entityId: true }
        });
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  const pathIds = new Set<string>();
  const fallbackRefs = new Map<string, { entityType: JourneyEntityType; entityId: string }>();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const metadata = activityMetadata(row);
    const metadataPathId = activityString(metadata, "pathId");
    if (metadataPathId) pathIds.add(metadataPathId);

    if (row.resourceType !== "journey_path_node" || typeof row.resourceId !== "string") {
      if (row.resourceType === "journey_path" && typeof row.resourceId === "string") {
        pathIds.add(row.resourceId);
      }
      continue;
    }

    const node = nodeById.get(row.resourceId);
    if (node) {
      pathIds.add(node.pathId);
      continue;
    }

    // A removed node no longer exists. Its event carries the canonical
    // reference needed to decide whether the event itself may be shown.
    const entityType = activityEntityType(metadata);
    const entityId = activityString(metadata, "entityId");
    if (entityType && entityId) {
      fallbackRefs.set(row.resourceId, { entityType, entityId });
    }
  }

  const paths =
    pathIds.size === 0
      ? []
      : await db.journeyPath.findMany({
          where: { workspaceId: input.workspaceId, id: { in: [...pathIds] } },
          select: { id: true, ownerId: true, archivedAt: true }
        });
  const pathById = new Map(paths.map((path) => [path.id, path]));
  const isVisiblePath = (pathId: string | null): boolean => {
    if (!pathId) return false;
    const path = pathById.get(pathId);
    return Boolean(path && (path.archivedAt === null || path.ownerId === input.viewerId));
  };

  const refs = [
    ...nodes.map((node) => ({ entityType: node.entityType, entityId: node.entityId })),
    ...fallbackRefs.values()
  ];
  const visibleTargets = await loadVisibleTargets(
    db,
    input.workspaceId,
    input.viewerId,
    refs
  );

  return rows.filter((row) => {
    if (!row || typeof row !== "object") return true;
    if (row.resourceType === "journey_path") {
      return typeof row.resourceId === "string" && isVisiblePath(row.resourceId);
    }
    if (row.resourceType === "journey_path_node" && typeof row.resourceId !== "string") {
      return false;
    }
    if (row.resourceType !== "journey_path_node" || typeof row.resourceId !== "string") {
      return true;
    }

    const node = nodeById.get(row.resourceId);
    const metadata = activityMetadata(row);
    const entityType = node?.entityType ?? activityEntityType(metadata);
    const entityId = node?.entityId ?? activityString(metadata, "entityId");
    const pathId = node?.pathId ?? activityString(metadata, "pathId");
    if (!entityType || !entityId || !pathId || !isVisiblePath(pathId)) {
      return false;
    }
    return visibleTargets.has(entityKey(entityType, entityId));
  }) as T[];
}


export type JourneyLayoutScope = "shared" | "personal";

type JourneyRow = {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  createdById: string | null;
  createdByNameSnapshot: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type JourneyLayoutRow = {
  id: string;
  entityType: JourneyEntityType;
  entityId: string;
  x: number;
  z: number;
  version: number;
  updatedById: string | null;
  updatedByNameSnapshot: string | null;
  updatedAt: Date;
};

function layoutOwnerKey(viewerId: string, scope: JourneyLayoutScope): string {
  return scope === "personal" ? `user:${viewerId}` : "shared";
}

function layoutOwnerId(viewerId: string, scope: JourneyLayoutScope): string | null {
  return scope === "personal" ? viewerId : null;
}

function journeyRowDto(
  row: JourneyRow,
  viewer: JourneyViewer,
  workspaceWritable: boolean
): JourneyDto {
  const isCreator = row.createdById === viewer.id;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdBy: {
      id: row.createdById,
      name: row.createdByNameSnapshot,
      formerMember: row.createdById === null
    },
    archivedAt: toIso(row.archivedAt),
    isCreator,
    canManage: canManageJourney(viewer.role, isCreator, workspaceWritable),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

async function loadJourneyRows(db: JourneyDb, workspaceId: string): Promise<JourneyRow[]> {
  return (await db.journey.findMany({
    where: { workspaceId },
    orderBy: [{ archivedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      workspaceId: true,
      name: true,
      description: true,
      createdById: true,
      createdByNameSnapshot: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true
    }
  })) as JourneyRow[];
}

async function loadJourneyLayout(
  db: JourneyDb,
  workspaceId: string,
  journeyId: string,
  viewerId: string,
  scope: JourneyLayoutScope
): Promise<JourneyLayoutDto> {
  const rows = (await db.journeyNodeLayout.findMany({
    where: {
      workspaceId,
      journeyId,
      ownerKey: layoutOwnerKey(viewerId, scope)
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      entityType: true,
      entityId: true,
      x: true,
      z: true,
      version: true,
      updatedById: true,
      updatedByNameSnapshot: true,
      updatedAt: true
    }
  })) as JourneyLayoutRow[];
  return {
    scope,
    positions: rows.map((row) => ({
      entityType: row.entityType as JourneyEntityTypeValue,
      entityId: row.entityId,
      x: row.x,
      z: row.z,
      version: row.version,
      updatedBy:
        row.updatedById || row.updatedByNameSnapshot
          ? { id: row.updatedById, name: row.updatedByNameSnapshot ?? "" }
          : null,
      updatedAt: row.updatedAt.toISOString()
    }))
  };
}

function normalizeJourneyDescription(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const text = value.trim();
  if (text.length > JOURNEY_DESCRIPTION_MAX) {
    throw new JourneyError(
      `Journey description must be at most ${JOURNEY_DESCRIPTION_MAX} characters`,
      400,
      "INVALID_INPUT"
    );
  }
  return text.length === 0 ? null : text;
}

function normalizeJourneyTitle(value: string): string {
  const name = normalizeJourneyName(value);
  if (name.length === 0 || name.length > JOURNEY_NAME_MAX) {
    throw new JourneyError(
      `Journey name must be between 1 and ${JOURNEY_NAME_MAX} characters`,
      400,
      "INVALID_INPUT"
    );
  }
  return name;
}

async function ensureDefaultJourney(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  actor: JourneyActor
): Promise<JourneyRow> {
  const existing = await tx.journey.findFirst({
    where: { workspaceId, archivedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  if (existing) return existing as JourneyRow;
  const created = await tx.journey.create({
    data: {
      workspaceId,
      name: "Research Journey",
      description: "Collaborative research journey over canonical Workspace resources.",
      createdById: actor.id,
      createdByNameSnapshot: actorName(actor)
    }
  });
  return created as JourneyRow;
}

export async function listJourneys(input: {
  workspaceId: string;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
}, db: JourneyDb = prisma): Promise<JourneyDto[]> {
  const rows = await loadJourneyRows(db, input.workspaceId);
  return rows.map((row) => journeyRowDto(row, input.viewer, input.workspaceWritable));
}

export async function createJourney(input: {
  workspaceId: string;
  actor: JourneyActor;
  name: string;
  description?: string | null;
}, db: PrismaClient = prisma): Promise<JourneyDto> {
  const name = normalizeJourneyTitle(input.name);
  const description = normalizeJourneyDescription(input.description);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`workspace-journeys:${input.workspaceId}`}))::text AS "lock"`;
    const created = await tx.journey.create({
      data: {
        workspaceId: input.workspaceId,
        name,
        description,
        createdById: input.actor.id,
        createdByNameSnapshot: actorName(input.actor)
      }
    });
    await recordActivity(tx, {
      workspaceId: input.workspaceId,
      actorId: input.actor.id,
      actorName: actorName(input.actor),
      type: "JOURNEY_CREATED",
      resourceType: "journey",
      resourceId: created.id,
      metadata: { name: created.name }
    });
    return journeyRowDto(
      created as JourneyRow,
      { id: input.actor.id, role: "member" },
      true
    );
  });
}

export async function updateJourney(input: {
  workspaceId: string;
  actor: JourneyActor;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
  journeyId: string;
  name?: string;
  description?: string | null;
  archived?: boolean;
}, db: PrismaClient = prisma): Promise<JourneyDto> {
  return db.$transaction(async (tx) => {
    const row = await tx.journey.findFirst({
      where: { id: input.journeyId, workspaceId: input.workspaceId }
    });
    if (!row) {
      throw new JourneyError("Journey not found", 404, "JOURNEY_NOT_FOUND");
    }
    if (
      !canManageJourney(
        input.viewer.role,
        row.createdById === input.actor.id,
        input.workspaceWritable
      )
    ) {
      throw new JourneyError("You cannot manage this Journey", 403, "FORBIDDEN");
    }
    const data: Prisma.JourneyUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = normalizeJourneyTitle(input.name);
    if (input.description !== undefined) data.description = normalizeJourneyDescription(input.description);
    if (input.archived !== undefined) {
      data.archivedAt = input.archived ? (row.archivedAt ?? new Date()) : null;
    }
    if (Object.keys(data).length === 0) {
      return journeyRowDto(
        row as JourneyRow,
        input.viewer,
        input.workspaceWritable
      );
    }
    const updated = await tx.journey.update({ where: { id: row.id }, data });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: input.archived ? "JOURNEY_ARCHIVED" : "JOURNEY_UPDATED",
      resourceType: "journey",
      resourceId: updated.id,
      metadata: { name: updated.name }
    });
    return journeyRowDto(
      updated as JourneyRow,
      input.viewer,
      input.workspaceWritable
    );
  });
}

export async function saveJourneyLayout(input: {
  workspaceId: string;
  actor: JourneyActor;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
  journeyId: string;
  scope: JourneyLayoutScope;
  positions: Array<{
    entityType: string;
    entityId: string;
    x: number;
    z: number;
    expectedVersion?: number | null | undefined;
  }>;
}, db: PrismaClient = prisma): Promise<JourneyLayoutDto> {
  if (!canEditJourneyLayout(input.viewer.role, input.workspaceWritable)) {
    throw new JourneyError("Workspace is not writable", 403, "FORBIDDEN");
  }
  if (input.positions.length === 0 || input.positions.length > 500) {
    throw new JourneyError("Invalid layout payload", 400, "INVALID_INPUT");
  }
  return db.$transaction(async (tx) => {
    const journey = await tx.journey.findFirst({
      where: { id: input.journeyId, workspaceId: input.workspaceId },
      select: { id: true, archivedAt: true }
    });
    if (!journey) {
      throw new JourneyError("Journey not found", 404, "JOURNEY_NOT_FOUND");
    }
    if (journey.archivedAt !== null) {
      throw new JourneyError("Journey is archived", 409, "JOURNEY_ARCHIVED");
    }
    const ownerKey = layoutOwnerKey(input.actor.id, input.scope);
    const ownerId = layoutOwnerId(input.actor.id, input.scope);
    for (const position of input.positions) {
      const entityType = assertEntityType(position.entityType);
      const entityId = validateEntityId(position.entityId);
      if (
        !Number.isFinite(position.x) ||
        !Number.isFinite(position.z) ||
        Math.abs(position.x) > JOURNEY_LAYOUT_MAX_RADIUS ||
        Math.abs(position.z) > JOURNEY_LAYOUT_MAX_RADIUS
      ) {
        throw new JourneyError("Node position is out of bounds", 400, "INVALID_INPUT");
      }
      await authorizeEntity(tx, {
        workspaceId: input.workspaceId,
        viewerId: input.actor.id,
        entityType,
        entityId
      });
      const existing = await tx.journeyNodeLayout.findUnique({
        where: {
          journeyId_ownerKey_entityType_entityId: {
            journeyId: journey.id,
            ownerKey,
            entityType: entityType as JourneyEntityType,
            entityId
          }
        }
      });
      if (
        position.expectedVersion !== undefined &&
        position.expectedVersion !== null &&
        position.expectedVersion !== 0 &&
        existing &&
        existing.version !== position.expectedVersion
      ) {
        throw new JourneyError(
          "Layout changed by another collaborator. Refresh and try again.",
          409,
          "LAYOUT_CONFLICT"
        );
      }
      if (
        position.expectedVersion !== undefined &&
        position.expectedVersion !== null &&
        position.expectedVersion === 0 &&
        existing
      ) {
        throw new JourneyError(
          "Layout changed by another collaborator. Refresh and try again.",
          409,
          "LAYOUT_CONFLICT"
        );
      }
      await tx.journeyNodeLayout.upsert({
        where: {
          journeyId_ownerKey_entityType_entityId: {
            journeyId: journey.id,
            ownerKey,
            entityType: entityType as JourneyEntityType,
            entityId
          }
        },
        create: {
          workspaceId: input.workspaceId,
          journeyId: journey.id,
          ownerKey,
          ownerId,
          entityType: entityType as JourneyEntityType,
          entityId,
          x: Number(position.x.toFixed(3)),
          z: Number(position.z.toFixed(3)),
          version: 1,
          updatedById: input.actor.id,
          updatedByNameSnapshot: actorName(input.actor)
        },
        update: {
          x: Number(position.x.toFixed(3)),
          z: Number(position.z.toFixed(3)),
          version: { increment: 1 },
          updatedById: input.actor.id,
          updatedByNameSnapshot: actorName(input.actor)
        }
      });
    }
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_LAYOUT_UPDATED",
      resourceType: "journey",
      resourceId: journey.id,
      metadata: {
        scope: input.scope,
        positions: input.positions.length
      }
    });
    return loadJourneyLayout(
      tx,
      input.workspaceId,
      journey.id,
      input.actor.id,
      input.scope
    );
  });
}

export async function resetJourneyLayout(input: {
  workspaceId: string;
  actor: JourneyActor;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
  journeyId: string;
  scope: JourneyLayoutScope;
  entityType?: string;
  entityId?: string;
}, db: PrismaClient = prisma): Promise<JourneyLayoutDto> {
  if (!canEditJourneyLayout(input.viewer.role, input.workspaceWritable)) {
    throw new JourneyError("Workspace is not writable", 403, "FORBIDDEN");
  }
  return db.$transaction(async (tx) => {
    const journey = await tx.journey.findFirst({
      where: { id: input.journeyId, workspaceId: input.workspaceId },
      select: { id: true }
    });
    if (!journey) {
      throw new JourneyError("Journey not found", 404, "JOURNEY_NOT_FOUND");
    }
    await tx.journeyNodeLayout.deleteMany({
      where: {
        workspaceId: input.workspaceId,
        journeyId: journey.id,
        ownerKey: layoutOwnerKey(input.actor.id, input.scope),
        ...(input.entityType && input.entityId
          ? {
              entityType: assertEntityType(input.entityType) as JourneyEntityType,
              entityId: validateEntityId(input.entityId)
            }
          : {})
      }
    });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_LAYOUT_UPDATED",
      resourceType: "journey",
      resourceId: journey.id,
      metadata: { scope: input.scope, reset: true }
    });
    return loadJourneyLayout(
      tx,
      input.workspaceId,
      journey.id,
      input.actor.id,
      input.scope
    );
  });
}

export async function listJourneySnapshot(input: {
  workspaceId: string;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
  includeArchived?: boolean;
  nodeLimit?: number;
  journeyId?: string;
  layoutScope?: JourneyLayoutScope;
}, db: JourneyDb = prisma): Promise<JourneySnapshotDto> {
  const includeArchived = input.includeArchived === true;
  const nodeLimit = clampNodeLimit(input.nodeLimit);
  const scope: JourneyLayoutScope = input.layoutScope === "personal" ? "personal" : "shared";
  const journeyRows = await loadJourneyRows(db, input.workspaceId);
  const journeyDtos = journeyRows.map((row) =>
    journeyRowDto(row, input.viewer, input.workspaceWritable)
  );

  let activeRow: JourneyRow | null = null;
  if (input.journeyId) {
    activeRow = journeyRows.find((row) => row.id === input.journeyId) ?? null;
    if (!activeRow) {
      throw new JourneyError("Journey not found", 404, "JOURNEY_NOT_FOUND");
    }
  } else {
    activeRow =
      journeyRows.find((row) => row.archivedAt === null) ?? journeyRows[0] ?? null;
  }

  if (!activeRow) {
    return {
      workspaceId: input.workspaceId,
      workspaceWritable: input.workspaceWritable,
      viewer: input.viewer,
      journey: null,
      journeys: journeyDtos,
      layout: { scope, positions: [] },
      paths: [],
      generatedAt: new Date().toISOString()
    };
  }

  const [layout, paths] = await Promise.all([
    loadJourneyLayout(db, input.workspaceId, activeRow.id, input.viewer.id, scope),
    loadVisiblePaths(db, input.workspaceId, input.viewer.id, includeArchived, activeRow.id)
  ]);

  const journeyDto = journeyRowDto(activeRow, input.viewer, input.workspaceWritable);

  if (paths.length === 0) {
    return {
      workspaceId: input.workspaceId,
      workspaceWritable: input.workspaceWritable,
      viewer: input.viewer,
      journey: journeyDto,
      journeys: journeyDtos,
      layout,
      paths: [],
      generatedAt: new Date().toISOString()
    };
  }

  const pages = await Promise.all(
    paths.map((path) =>
      loadNodePage(db, input.workspaceId, path.id, nodeLimit)
    )
  );
  const pageRows = pages.flatMap((page) => page.pageRows);
  const targets = await loadVisibleTargets(
    db,
    input.workspaceId,
    input.viewer.id,
    pageRows
  );
  const visibleRows = pageRows.filter((row) =>
    targets.has(entityKey(row.entityType, row.entityId))
  );
  const participantsByKey = await loadParticipantsForPage(
    db,
    input.workspaceId,
    visibleRows,
    paths
  );

  const rowsByPath = new Map<string, JourneyPathNodeRow[]>();
  for (const row of visibleRows) {
    const list = rowsByPath.get(row.pathId) ?? [];
    list.push(row);
    rowsByPath.set(row.pathId, list);
  }

  const pathDtos: JourneyPathDto[] = paths.map((path, index) => {
    const isOwner = path.ownerId === input.viewer.id;
    const page = pages[index]!;
    const nodes = (rowsByPath.get(path.id) ?? []).map((row) => {
      const key = entityKey(row.entityType, row.entityId);
      return buildNodeDto(
        row,
        targets.get(key)!,
        participantsByKey.get(key) ?? []
      );
    });
    return {
      id: path.id,
      journeyId: path.journeyId,
      name: path.name,
      colorKey: path.colorKey as JourneyColorKeyValue,
      owner: {
        id: path.ownerId,
        name: path.ownerNameSnapshot,
        formerMember: path.ownerId === null
      },
      archivedAt: toIso(path.archivedAt),
      isOwner,
      canEdit: canEditJourneyPath(input.viewer.role, isOwner, input.workspaceWritable),
      nodeCount: nodes.length,
      hasMoreNodes: page.hasMore,
      nextNodeCursor: page.nextNodeCursor,
      nodes,
      createdAt: path.createdAt.toISOString(),
      updatedAt: path.updatedAt.toISOString()
    };
  });

  return {
    workspaceId: input.workspaceId,
    workspaceWritable: input.workspaceWritable,
    viewer: input.viewer,
    journey: journeyDto,
    journeys: journeyDtos,
    layout,
    paths: pathDtos,
    generatedAt: new Date().toISOString()
  };
}

/**
 * Read one bounded page of a visible path. This is the pagination continuation
 * used by the client's "load more" control and the deep-link focus path.
 *
 * `focus` resolves a canonical entity to its stored path membership and starts
 * the page at that row. It never widens authorization: the target is checked
 * with the same canonical predicates as the snapshot.
 */
export async function listJourneyPathNodes(input: {
  workspaceId: string;
  viewer: JourneyViewer;
  workspaceWritable: boolean;
  pathId: string;
  cursor?: string;
  limit?: number;
  focus?: { entityType: JourneyEntityTypeValue; entityId: string };
}, db: JourneyDb = prisma): Promise<JourneyPathPageDto> {
  const limit = clampNodeLimit(input.limit);
  const paths = await loadVisiblePaths(db, input.workspaceId, input.viewer.id, true);
  const path = paths.find((candidate) => candidate.id === input.pathId);
  if (!path) {
    throw new JourneyError("Journey path not found", 404, "PATH_NOT_FOUND");
  }

  if (input.cursor && input.focus) {
    throw new JourneyError(
      "Cursor and entity focus cannot be combined",
      400,
      "INVALID_INPUT"
    );
  }

  let inclusiveStart: Pick<JourneyPathNodeRow, "position" | "createdAt" | "id"> | undefined;
  if (input.focus) {
    const focusRow = await db.journeyPathNode.findFirst({
      where: {
        workspaceId: input.workspaceId,
        pathId: path.id,
        entityType: input.focus.entityType as JourneyEntityType,
        entityId: input.focus.entityId
      },
      select: {
        id: true,
        position: true,
        createdAt: true,
        entityType: true,
        entityId: true
      }
    });
    if (!focusRow) {
      throw new JourneyError("Journey node not found", 404, "NODE_NOT_FOUND");
    }
    const focusTargets = await loadVisibleTargets(db, input.workspaceId, input.viewer.id, [
      { entityType: focusRow.entityType, entityId: focusRow.entityId }
    ]);
    if (!focusTargets.has(entityKey(focusRow.entityType, focusRow.entityId))) {
      throw new JourneyError("Journey node not found", 404, "NODE_NOT_FOUND");
    }
    inclusiveStart = focusRow;
  }

  const cursor = input.cursor
    ? decodeJourneyNodeCursor(input.cursor, path.id)
    : undefined;
  const page = await loadNodePage(db, input.workspaceId, path.id, limit, {
    ...(cursor ? { cursor } : {}),
    ...(inclusiveStart ? { inclusiveStart } : {})
  });
  const targets = await loadVisibleTargets(
    db,
    input.workspaceId,
    input.viewer.id,
    page.pageRows
  );
  const visibleRows = page.pageRows.filter((row) =>
    targets.has(entityKey(row.entityType, row.entityId))
  );
  const journeyPaths = paths.filter((candidate) => candidate.journeyId === path.journeyId);
  const participantsByKey = await loadParticipantsForPage(
    db,
    input.workspaceId,
    visibleRows,
    journeyPaths
  );
  const nodes = visibleRows.map((row) => {
    const key = entityKey(row.entityType, row.entityId);
    return buildNodeDto(row, targets.get(key)!, participantsByKey.get(key) ?? []);
  });
  const isOwner = path.ownerId === input.viewer.id;

  return {
    path: {
      id: path.id,
      journeyId: path.journeyId,
      name: path.name,
      colorKey: path.colorKey as JourneyColorKeyValue,
      owner: {
        id: path.ownerId,
        name: path.ownerNameSnapshot,
        formerMember: path.ownerId === null
      },
      archivedAt: toIso(path.archivedAt),
      isOwner,
      canEdit: canEditJourneyPath(
        input.viewer.role,
        isOwner,
        input.workspaceWritable
      ),
      nodeCount: nodes.length,
      hasMoreNodes: page.hasMore,
      nextNodeCursor: page.nextNodeCursor,
      nodes,
      createdAt: path.createdAt.toISOString(),
      updatedAt: path.updatedAt.toISOString()
    },
    focusFound: Boolean(input.focus)
  };
}

export async function listJourneyCandidates(input: {
  workspaceId: string;
  viewerId: string;
  entityType: JourneyEntityTypeValue;
  query?: string;
  limit?: number;
}, db: JourneyDb = prisma): Promise<JourneyCandidateDto[]> {
  const entityType = assertEntityType(input.entityType);
  const query = (input.query ?? "").trim().slice(0, 200);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);

  switch (entityType) {
    case "PAPER": {
      const rows = await db.workspacePaper.findMany({
        where: {
          workspaceId: input.workspaceId,
          state: "visible",
          libraryResource: { is: libraryResourceReadScopeWhere(input.viewerId) },
          ...(query ? { paper: { title: { contains: query, mode: "insensitive" } } } : {})
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        select: {
          paperId: true,
          paper: { select: { title: true, authors: true } }
        }
      });
      return rows.map((row) => ({
        entityType: "PAPER",
        entityId: row.paperId,
        title: row.paper.title,
        subtitle: formatAuthors(row.paper.authors)
      }));
    }
    case "TASK": {
      const rows = await db.researchTask.findMany({
        where: {
          workspaceId: input.workspaceId,
          archivedAt: null,
          ...(query ? { title: { contains: query, mode: "insensitive" } } : {})
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: limit,
        select: { id: true, title: true, status: true }
      });
      return rows.map((row) => ({
        entityType: "TASK",
        entityId: row.id,
        title: row.title,
        subtitle: row.status
      }));
    }
    case "TOPIC": {
      const rows = await db.topic.findMany({
        where: {
          workspaceId: input.workspaceId,
          archivedAt: null,
          ...(query ? { name: { contains: query, mode: "insensitive" } } : {})
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: limit,
        select: { id: true, name: true, description: true }
      });
      return rows.map((row) => ({
        entityType: "TOPIC",
        entityId: row.id,
        title: row.name,
        subtitle: row.description
      }));
    }
    case "REPORT": {
      const rows = await db.readingReport.findMany({
        where: {
          workspaceId: input.workspaceId,
          ...buildResearchOutputVisibilityWhere(input.viewerId),
          archivedAt: null,
          ...(query ? { title: { contains: query, mode: "insensitive" } } : {})
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: limit,
        select: { id: true, title: true, status: true }
      });
      return rows.map((row) => ({
        entityType: "REPORT",
        entityId: row.id,
        title: row.title,
        subtitle: row.status
      }));
    }
    case "FINDING": {
      const rows = await db.researchFinding.findMany({
        where: {
          workspaceId: input.workspaceId,
          ...buildResearchOutputVisibilityWhere(input.viewerId),
          archivedAt: null,
          ...(query ? { statement: { contains: query, mode: "insensitive" } } : {})
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: limit,
        select: { id: true, statement: true, status: true }
      });
      return rows.map((row) => ({
        entityType: "FINDING",
        entityId: row.id,
        title: row.statement,
        subtitle: row.status
      }));
    }
    case "WEBSITE": {
      const rows = await db.websiteResource.findMany({
        where: {
          workspaceId: input.workspaceId,
          ...(query
            ? {
                OR: [
                  { title: { contains: query, mode: "insensitive" } },
                  { domain: { contains: query, mode: "insensitive" } },
                  { normalizedUrl: { contains: query, mode: "insensitive" } }
                ]
              }
            : {})
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: limit,
        select: { id: true, title: true, domain: true, resourceType: true }
      });
      return rows.map((row) => ({
        entityType: "WEBSITE",
        entityId: row.id,
        title: row.title,
        subtitle: `${row.domain} · ${row.resourceType}`
      }));
    }
  }
}

function actorName(actor: JourneyActor): string {
  const name = actor.name?.trim();
  return name && name.length > 0 ? name : actor.email;
}

async function writeActivity(
  db: JourneyDb,
  input: {
    workspaceId: string;
    actor: JourneyActor;
    type:
      | "JOURNEY_PATH_CREATED"
      | "JOURNEY_PATH_UPDATED"
      | "JOURNEY_PATH_ARCHIVED"
      | "JOURNEY_PATH_RESTORED"
      | "JOURNEY_NODE_ADDED"
      | "JOURNEY_NODE_REMOVED"
      | "JOURNEY_NODE_STATUS_CHANGED"
      | "JOURNEY_NODE_MOVED"
      | "JOURNEY_CREATED"
      | "JOURNEY_UPDATED"
      | "JOURNEY_ARCHIVED"
      | "JOURNEY_NODE_LAYOUT_UPDATED";
    resourceType: "journey" | "journey_path" | "journey_path_node";
    resourceId: string;
    metadata?: Prisma.InputJsonValue;
  }
): Promise<void> {
  await recordActivity(db, {
    workspaceId: input.workspaceId,
    actorId: input.actor.id,
    actorName: actorName(input.actor),
    type: input.type,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    ...(input.metadata === undefined ? {} : { metadata: input.metadata })
  });
}

async function lockPath(db: Prisma.TransactionClient, pathId: string): Promise<void> {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`journey-path:${pathId}`}))::text AS "lock"`;
}

async function loadOwnedPath(
  db: Prisma.TransactionClient,
  input: { workspaceId: string; pathId: string; actorId: string; lock?: boolean }
): Promise<JourneyPathRow> {
  // Every path/node mutation takes this lock before reading mutable path state.
  // Archive/restore and child mutations therefore share one serialization
  // point; an early pre-lock `archivedAt` check alone is not sufficient.
  if (input.lock) {
    await lockPath(db, input.pathId);
  }
  const path = await db.journeyPath.findFirst({
    where: { id: input.pathId, workspaceId: input.workspaceId },
    select: {
      id: true,
      workspaceId: true,
      journeyId: true,
      ownerId: true,
      ownerNameSnapshot: true,
      name: true,
      colorKey: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true
    }
  });
  if (!path) {
    throw new JourneyError("Journey path not found", 404, "PATH_NOT_FOUND");
  }
  if (path.ownerId !== input.actorId) {
    throw new JourneyError("You do not own this Journey path", 403, "FORBIDDEN");
  }
  return path as JourneyPathRow;
}

export async function createJourneyPath(input: {
  workspaceId: string;
  actor: JourneyActor;
  name: string;
  journeyId?: string;
}, db: PrismaClient = prisma): Promise<JourneyPathRow> {
  const name = normalizeName(input.name);

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`journey-owner:${input.workspaceId}:${input.actor.id}`}))::text AS "lock"`;
    let journey: JourneyRow;
    if (input.journeyId) {
      const explicit = await tx.journey.findFirst({
        where: { id: input.journeyId, workspaceId: input.workspaceId }
      });
      if (!explicit) {
        throw new JourneyError("Journey not found", 404, "JOURNEY_NOT_FOUND");
      }
      if (explicit.archivedAt !== null) {
        throw new JourneyError("Journey is archived", 409, "JOURNEY_ARCHIVED");
      }
      journey = explicit as JourneyRow;
    } else {
      journey = await ensureDefaultJourney(tx, input.workspaceId, input.actor);
    }
    const existing = await tx.journeyPath.findMany({
      where: { workspaceId: input.workspaceId, journeyId: journey.id },
      select: { colorKey: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    });
    const colorKey = nextJourneyColorKey(existing.map((row) => row.colorKey));

    const path = await tx.journeyPath.create({
      data: {
        workspaceId: input.workspaceId,
        journeyId: journey.id,
        ownerId: input.actor.id,
        ownerNameSnapshot: actorName(input.actor),
        name,
        colorKey
      }
    });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_PATH_CREATED",
      resourceType: "journey_path",
      resourceId: path.id,
      metadata: { name: path.name, colorKey: path.colorKey }
    });
    return path as JourneyPathRow;
  });
}

export async function updateJourneyPath(input: {
  workspaceId: string;
  actor: JourneyActor;
  pathId: string;
  name?: string;
  colorKey?: JourneyColorKeyValue;
  archived?: boolean;
}, db: PrismaClient = prisma): Promise<JourneyPathRow> {
  return db.$transaction(async (tx) => {
    const path = await loadOwnedPath(tx, {
      workspaceId: input.workspaceId,
      pathId: input.pathId,
      actorId: input.actor.id,
      lock: true
    });

    if (path.archivedAt !== null && input.archived !== false) {
      throw new JourneyError("Journey path is archived", 409, "PATH_ARCHIVED");
    }

    const data: Prisma.JourneyPathUpdateInput = {};
    if (input.name !== undefined) data.name = normalizeName(input.name);
    if (input.colorKey !== undefined) data.colorKey = input.colorKey;
    if (input.archived !== undefined) {
      data.archivedAt = input.archived ? (path.archivedAt ?? new Date()) : null;
    }
    if (Object.keys(data).length === 0) {
      return path;
    }

    const updated = await tx.journeyPath.update({
      where: { id: path.id },
      data
    });

    if (input.archived !== undefined) {
      await writeActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: input.archived ? "JOURNEY_PATH_ARCHIVED" : "JOURNEY_PATH_RESTORED",
        resourceType: "journey_path",
        resourceId: updated.id,
        metadata: { name: updated.name }
      });
    } else {
      await writeActivity(tx, {
        workspaceId: input.workspaceId,
        actor: input.actor,
        type: "JOURNEY_PATH_UPDATED",
        resourceType: "journey_path",
        resourceId: updated.id,
        metadata: { name: updated.name, colorKey: updated.colorKey }
      });
    }
    return updated as JourneyPathRow;
  });
}

async function authorizeEntity(
  db: Prisma.TransactionClient,
  input: {
    workspaceId: string;
    viewerId: string;
    entityType: JourneyEntityTypeValue;
    entityId: string;
  }
): Promise<void> {
  switch (input.entityType) {
    case "PAPER": {
      const row = await db.workspacePaper.findFirst({
        where: {
          workspaceId: input.workspaceId,
          paperId: input.entityId,
          state: "visible",
          libraryResource: { is: libraryResourceReadScopeWhere(input.viewerId) }
        },
        select: { paperId: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
    case "TASK": {
      const row = await db.researchTask.findFirst({
        where: { workspaceId: input.workspaceId, id: input.entityId },
        select: { id: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
    case "TOPIC": {
      const row = await db.topic.findFirst({
        where: { workspaceId: input.workspaceId, id: input.entityId },
        select: { id: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
    case "REPORT": {
      const row = await db.readingReport.findFirst({
        where: {
          workspaceId: input.workspaceId,
          id: input.entityId,
          ...buildResearchOutputVisibilityWhere(input.viewerId)
        },
        select: { id: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
    case "FINDING": {
      const row = await db.researchFinding.findFirst({
        where: {
          workspaceId: input.workspaceId,
          id: input.entityId,
          ...buildResearchOutputVisibilityWhere(input.viewerId)
        },
        select: { id: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
    case "WEBSITE": {
      const row = await db.websiteResource.findFirst({
        where: { workspaceId: input.workspaceId, id: input.entityId },
        select: { id: true }
      });
      if (!row) {
        throw new JourneyError("Canonical resource not found", 404, "ENTITY_NOT_FOUND");
      }
      return;
    }
  }
}

export async function addJourneyNode(input: {
  workspaceId: string;
  actor: JourneyActor;
  pathId: string;
  entityType: string;
  entityId: string;
}, db: PrismaClient = prisma): Promise<{ node: JourneyPathNodeRow; created: boolean }> {
  const entityType = assertEntityType(input.entityType);
  const entityId = validateEntityId(input.entityId);

  return db.$transaction(async (tx) => {
    const path = await loadOwnedPath(tx, {
      workspaceId: input.workspaceId,
      pathId: input.pathId,
      actorId: input.actor.id,
      lock: true
    });
    if (path.archivedAt !== null) {
      throw new JourneyError("Journey path is archived", 409, "PATH_ARCHIVED");
    }

    await authorizeEntity(tx, {
      workspaceId: input.workspaceId,
      viewerId: input.actor.id,
      entityType,
      entityId
    });

    const existing = await tx.journeyPathNode.findFirst({
      where: {
        workspaceId: input.workspaceId,
        pathId: path.id,
        entityType: entityType as JourneyEntityType,
        entityId
      }
    });
    if (existing) {
      return { node: existing as JourneyPathNodeRow, created: false };
    }

    const last = await tx.journeyPathNode.aggregate({
      where: { workspaceId: input.workspaceId, pathId: path.id },
      _max: { position: true }
    });
    const node = await tx.journeyPathNode.create({
      data: {
        workspaceId: input.workspaceId,
        pathId: path.id,
        entityType: entityType as JourneyEntityType,
        entityId,
        position: (last._max.position ?? -1) + 1
      }
    });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_ADDED",
      resourceType: "journey_path_node",
      resourceId: node.id,
      metadata: { pathId: path.id, entityType, entityId }
    });
    return { node: node as JourneyPathNodeRow, created: true };
  });
}

export async function updateJourneyNodeStatus(input: {
  workspaceId: string;
  actor: JourneyActor;
  pathId: string;
  nodeId: string;
  status: string;
}, db: PrismaClient = prisma): Promise<JourneyPathNodeRow> {
  const status = assertNodeStatus(input.status);

  return db.$transaction(async (tx) => {
    const path = await loadOwnedPath(tx, {
      workspaceId: input.workspaceId,
      pathId: input.pathId,
      actorId: input.actor.id,
      lock: true
    });
    if (path.archivedAt !== null) {
      throw new JourneyError("Journey path is archived", 409, "PATH_ARCHIVED");
    }

    const node = await tx.journeyPathNode.findFirst({
      where: { id: input.nodeId, pathId: path.id, workspaceId: input.workspaceId }
    });
    if (!node) {
      throw new JourneyError("Journey node not found", 404, "NODE_NOT_FOUND");
    }
    if (node.status === status) {
      return node as JourneyPathNodeRow;
    }

    const updated = await tx.journeyPathNode.update({
      where: { id: node.id },
      data: { status: status as JourneyNodeStatus }
    });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_STATUS_CHANGED",
      resourceType: "journey_path_node",
      resourceId: updated.id,
      metadata: { pathId: path.id, from: node.status, to: status }
    });
    return updated as JourneyPathNodeRow;
  });
}

export async function moveJourneyNode(input: {
  workspaceId: string;
  actor: JourneyActor;
  pathId: string;
  nodeId: string;
  direction: "up" | "down";
}, db: PrismaClient = prisma): Promise<void> {
  return db.$transaction(async (tx) => {
    const path = await loadOwnedPath(tx, {
      workspaceId: input.workspaceId,
      pathId: input.pathId,
      actorId: input.actor.id,
      lock: true
    });
    if (path.archivedAt !== null) {
      throw new JourneyError("Journey path is archived", 409, "PATH_ARCHIVED");
    }

    const nodes = await tx.journeyPathNode.findMany({
      where: { workspaceId: input.workspaceId, pathId: path.id },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }, { id: "asc" }]
    });
    const index = nodes.findIndex((node) => node.id === input.nodeId);
    if (index === -1) {
      throw new JourneyError("Journey node not found", 404, "NODE_NOT_FOUND");
    }
    const swapIndex = input.direction === "up" ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= nodes.length) {
      return;
    }

    // Normalize positions first so a path with gaps still swaps correctly.
    for (const [order, node] of nodes.entries()) {
      await tx.journeyPathNode.update({
        where: { id: node.id },
        data: { position: order }
      });
    }
    const current = nodes[index]!;
    const neighbor = nodes[swapIndex]!;
    await tx.journeyPathNode.update({ where: { id: current.id }, data: { position: swapIndex } });
    await tx.journeyPathNode.update({ where: { id: neighbor.id }, data: { position: index } });

    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_MOVED",
      resourceType: "journey_path_node",
      resourceId: current.id,
      metadata: { pathId: path.id, direction: input.direction }
    });
  });
}

export async function removeJourneyNode(input: {
  workspaceId: string;
  actor: JourneyActor;
  pathId: string;
  nodeId: string;
}, db: PrismaClient = prisma): Promise<void> {
  return db.$transaction(async (tx) => {
    const path = await loadOwnedPath(tx, {
      workspaceId: input.workspaceId,
      pathId: input.pathId,
      actorId: input.actor.id,
      lock: true
    });
    if (path.archivedAt !== null) {
      throw new JourneyError("Journey path is archived", 409, "PATH_ARCHIVED");
    }

    const node = await tx.journeyPathNode.findFirst({
      where: { id: input.nodeId, pathId: path.id, workspaceId: input.workspaceId }
    });
    if (!node) {
      throw new JourneyError("Journey node not found", 404, "NODE_NOT_FOUND");
    }

    await tx.journeyPathNode.delete({ where: { id: node.id } });
    await writeActivity(tx, {
      workspaceId: input.workspaceId,
      actor: input.actor,
      type: "JOURNEY_NODE_REMOVED",
      resourceType: "journey_path_node",
      resourceId: node.id,
      metadata: {
        pathId: path.id,
        entityType: node.entityType,
        entityId: node.entityId
      }
    });
  });
}

export function journeyErrorResponse(error: unknown): Response {
  if (error instanceof JourneyError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  return Response.json({ error: "Journey request failed" }, { status: 500 });
}
