import { prisma } from "@paper-viewer/db";
import {
  DEFAULT_RESEARCH_OUTPUT_LIMIT,
  MAX_RESEARCH_OUTPUT_LIMIT,
  canArchiveResearchOutput,
  canEditResearchOutput,
  canPublishResearchOutput,
  canPublishResearchOutputStatus,
  canShareResearchOutput,
  normalizeVisibility,
  type ReadingReportStatusValue,
  type ResearchFindingProvenanceValue,
  type ResearchFindingStatusValue
} from "@paper-viewer/core/research-outputs";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { isJourneyEntityType, type JourneyEntityTypeValue } from "@paper-viewer/core/journey";
import {
  normalizeReportSections as normalizeNodeReportSections,
  type NodeReportSections
} from "@paper-viewer/core/node-reports";
import { visibleResearchOutputWhere } from "@paper-viewer/core/visibility";
import { Prisma, type JourneyEntityType, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { buildAuditEventData } from "./audit";
import { recordActivity } from "./background/activities";
import { libraryResourceReadScopeWhere, listReadableLibraryPaperIds } from "./library-access";

/**
 * P5-T01 — Workspace-scoped service for reading reports, findings and the
 * first-slice share operation.
 *
 * There is deliberately no graph traversal, citation model, discussion thread
 * or KnowledgeRelation API here. `FindingRelation` exists at the database
 * level only; exposing it belongs to the graph phase.
 */

export type ResearchOutputAuthor = {
  id: string | null;
  name: string;
  formerMember: boolean;
};

export type ResearchOutputPaper = { id: string; title: string };

export type ReadingReportDto = {
  id: string;
  title: string;
  body: string;
  status: ReadingReportStatusValue;
  visibility: "PERSONAL" | "WORKSPACE";
  subjectType: JourneyEntityTypeValue | null;
  subjectId: string | null;
  /** Immutable WebsiteSnapshot referenced by a WEBSITE node report. */
  subjectSnapshotId: string | null;
  sections: NodeReportSections | null;
  /** M9-D — validated canonical source pointers, null for human-authored output. */
  citations: Prisma.JsonValue | null;
  sharedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  author: ResearchOutputAuthor;
  paper: ResearchOutputPaper | null;
  findingCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ResearchFindingDto = {
  id: string;
  statement: string;
  detail: string | null;
  status: ResearchFindingStatusValue;
  provenance: ResearchFindingProvenanceValue;
  /** M9-D — evidence | interpretation | hypothesis | unverified. */
  claimKind: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED" | null;
  /** M9-D — validated canonical source pointers, null when not evidence-backed. */
  citations: Prisma.JsonValue | null;
  confidence: number | null;
  visibility: "PERSONAL" | "WORKSPACE";
  sharedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  author: ResearchOutputAuthor;
  paper: ResearchOutputPaper | null;
  report: { id: string; title: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ResearchOutputPage<T> = {
  items: T[];
  nextCursor: string | null;
  limit: number;
};

export type ResearchOutputFilters = {
  status?: string;
  includeArchived: boolean;
  paperId?: string;
  reportId?: string;
  subjectType?: string;
  subjectId?: string;
  cursor?: string;
  limit: number;
};

export type ResearchOutputActor = {
  id: string;
  name: string | null;
  role: WorkspaceRole;
};

export class ResearchOutputError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message);
    this.name = "ResearchOutputError";
  }
}

function reportSelect(viewerId: string) {
  return {
    id: true,
    title: true,
    body: true,
    status: true,
    visibility: true,
    subjectType: true,
    subjectId: true,
    subjectSnapshotId: true,
    sections: true,
    citations: true,
    sharedAt: true,
    publishedAt: true,
    archivedAt: true,
    authorId: true,
    authorNameSnapshot: true,
    createdAt: true,
    updatedAt: true,
    paper: { select: { paperId: true, paper: { select: { title: true } } } },
    // D-02: the visible finding count must exclude another author's PERSONAL
    // findings. Otherwise a WORKSPACE report leaks their existence/count.
    _count: {
      select: { findings: { where: visibleResearchOutputWhere(viewerId) } }
    }
  } satisfies Prisma.ReadingReportSelect;
}

function findingSelect(viewerId: string) {
  return {
    id: true,
    statement: true,
    detail: true,
    status: true,
    provenance: true,
    claimKind: true,
    citations: true,
    confidence: true,
    visibility: true,
    sharedAt: true,
    publishedAt: true,
    archivedAt: true,
    authorId: true,
    authorNameSnapshot: true,
    createdAt: true,
    updatedAt: true,
    paper: { select: { paperId: true, paper: { select: { title: true } } } },
    // The report relation carries visibility/author only so serialization can
    // hide an inaccessible PERSONAL report. Raw fields never reach the client.
    report: {
      select: { id: true, title: true, visibility: true, authorId: true }
    }
  } satisfies Prisma.ResearchFindingSelect;
}

type ReportRow = Prisma.ReadingReportGetPayload<{
  select: ReturnType<typeof reportSelect>;
}>;
type FindingRow = Prisma.ResearchFindingGetPayload<{
  select: ReturnType<typeof findingSelect>;
}>;

function toIso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/**
 * M9-D — revalidate Agent citation snapshots against current Library access.
 * A citation whose paper is no longer readable is removed before display; the
 * canonical output row stays intact for audit.
 */
function filterVisibleCitations(
  citations: Prisma.JsonValue | null,
  readablePaperIds: ReadonlySet<string>
): Prisma.JsonValue | null {
  if (!Array.isArray(citations)) return citations;
  return citations.filter((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    const paper = (entry as { paper?: unknown }).paper;
    if (!paper || typeof paper !== "object" || Array.isArray(paper)) return false;
    const id = (paper as { id?: unknown }).id;
    return typeof id === "string" && readablePaperIds.has(id);
  }) as Prisma.JsonValue;
}

async function readablePaperSet(
  db: PrismaClient,
  workspaceId: string,
  viewerId: string
): Promise<Set<string>> {
  return new Set(await listReadableLibraryPaperIds(viewerId, workspaceId, db));
}

function authorDto(row: {
  authorId: string | null;
  authorNameSnapshot: string;
}): ResearchOutputAuthor {
  return {
    id: row.authorId,
    name: row.authorNameSnapshot,
    formerMember: row.authorId === null
  };
}

function paperDto(
  row: { paperId: string; paper: { title: string } } | null
): ResearchOutputPaper | null {
  return row ? { id: row.paperId, title: row.paper.title } : null;
}

export function serializeReadingReport(row: ReportRow): ReadingReportDto {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    status: row.status as ReadingReportStatusValue,
    visibility: row.visibility,
    subjectType: (row.subjectType as JourneyEntityTypeValue | null) ?? null,
    subjectId: row.subjectId ?? null,
    subjectSnapshotId: row.subjectSnapshotId ?? null,
    sections: (row.sections as NodeReportSections | null) ?? null,
    citations: row.citations,
    sharedAt: toIso(row.sharedAt),
    publishedAt: toIso(row.publishedAt),
    archivedAt: toIso(row.archivedAt),
    author: authorDto(row),
    paper: paperDto(row.paper),
    findingCount: row._count.findings,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

export function serializeResearchFinding(
  row: FindingRow,
  viewerId: string
): ResearchFindingDto {
  const reportVisible =
    row.report !== null &&
    (row.report.visibility === "WORKSPACE" || row.report.authorId === viewerId);
  return {
    id: row.id,
    statement: row.statement,
    detail: row.detail,
    status: row.status as ResearchFindingStatusValue,
    provenance: row.provenance as ResearchFindingProvenanceValue,
    claimKind: row.claimKind,
    citations: row.citations,
    confidence: row.confidence,
    visibility: row.visibility,
    sharedAt: toIso(row.sharedAt),
    publishedAt: toIso(row.publishedAt),
    archivedAt: toIso(row.archivedAt),
    author: authorDto(row),
    paper: paperDto(row.paper),
    report:
      reportVisible && row.report
        ? { id: row.report.id, title: row.report.title }
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

const cursorSchema = z.object({
  v: z.literal(1),
  updatedAt: z.string().datetime(),
  id: z.string().min(1)
});

type OutputCursor = z.infer<typeof cursorSchema>;

function encodeCursor(cursor: OutputCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(raw: string): OutputCursor {
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new ResearchOutputError("Invalid cursor", 400, "INVALID_INPUT");
  }
  const parsed = cursorSchema.safeParse(decoded);
  if (!parsed.success || encodeCursor(parsed.data) !== raw) {
    throw new ResearchOutputError("Invalid cursor", 400, "INVALID_INPUT");
  }
  return parsed.data;
}

function cursorWhere(cursor: string | undefined): Prisma.ReadingReportWhereInput &
  Prisma.ResearchFindingWhereInput {
  if (!cursor) return {};
  const payload = decodeCursor(cursor);
  const updatedAt = new Date(payload.updatedAt);
  return {
    OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: payload.id } }]
  };
}

function parseLimit(url: URL): number {
  const raw = url.searchParams.get("limit");
  if (raw === null || raw.trim() === "") return DEFAULT_RESEARCH_OUTPUT_LIMIT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new ResearchOutputError("Validation failed", 400, "INVALID_INPUT");
  }
  return Math.min(value, MAX_RESEARCH_OUTPUT_LIMIT);
}

const reportQuerySchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  includeArchived: z.enum(["true", "false", "1", "0"]).optional(),
  paperId: z.string().min(1).max(200).optional(),
  subjectType: z.string().min(1).max(40).optional(),
  subjectId: z.string().min(1).max(200).optional(),
  cursor: z.string().min(1).optional()
});

const findingQuerySchema = reportQuerySchema.extend({
  reportId: z.string().min(1).max(200).optional()
});

export function parseReadingReportQuery(url: URL): ResearchOutputFilters {
  const parsed = reportQuerySchema.safeParse({
    status: url.searchParams.get("status") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") ?? undefined,
    paperId: url.searchParams.get("paperId") ?? undefined,
    subjectType: url.searchParams.get("subjectType") ?? undefined,
    subjectId: url.searchParams.get("subjectId") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined
  });
  if (!parsed.success) {
    throw new ResearchOutputError("Validation failed", 400, "INVALID_INPUT");
  }
  return {
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.paperId ? { paperId: parsed.data.paperId } : {}),
    ...(parsed.data.subjectType ? { subjectType: parsed.data.subjectType } : {}),
    ...(parsed.data.subjectId ? { subjectId: parsed.data.subjectId } : {}),
    includeArchived:
      parsed.data.includeArchived === "true" || parsed.data.includeArchived === "1",
    ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    limit: parseLimit(url)
  };
}

export function parseResearchFindingQuery(url: URL): ResearchOutputFilters {
  const parsed = findingQuerySchema.safeParse({
    status: url.searchParams.get("status") ?? undefined,
    includeArchived: url.searchParams.get("includeArchived") ?? undefined,
    paperId: url.searchParams.get("paperId") ?? undefined,
    reportId: url.searchParams.get("reportId") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined
  });
  if (!parsed.success) {
    throw new ResearchOutputError("Validation failed", 400, "INVALID_INPUT");
  }
  return {
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.paperId ? { paperId: parsed.data.paperId } : {}),
    ...(parsed.data.reportId ? { reportId: parsed.data.reportId } : {}),
    includeArchived:
      parsed.data.includeArchived === "true" || parsed.data.includeArchived === "1",
    ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    limit: parseLimit(url)
  };
}

/**
 * Shared canonical ResearchOutput read predicate.
 *
 * Applies both D-02 visibility and the anchored-Paper Library rule. Journey
 * snapshots and candidate lists must use this same predicate so a report or
 * finding cannot become visible merely because a Journey path points at it.
 */
export function buildResearchOutputVisibilityWhere(
  viewerId: string
): Prisma.ReadingReportWhereInput & Prisma.ResearchFindingWhereInput {
  return {
    AND: [
      visibleResearchOutputWhere(viewerId),
      {
        OR: [
          { paperId: null },
          {
            paper: {
              libraryResource: { is: libraryResourceReadScopeWhere(viewerId) }
            }
          }
        ]
      }
    ]
  } as Prisma.ReadingReportWhereInput & Prisma.ResearchFindingWhereInput;
}

function visibleWhere(
  workspaceId: string,
  viewerId: string,
  filters: Pick<ResearchOutputFilters, "includeArchived" | "paperId" | "subjectType" | "subjectId">
): Prisma.ReadingReportWhereInput & Prisma.ResearchFindingWhereInput {
  return {
    workspaceId,
    AND: [
      buildResearchOutputVisibilityWhere(viewerId),
      ...(filters.includeArchived ? [] : [{ archivedAt: null }]),
      ...(filters.paperId ? [{ paperId: filters.paperId }] : []),
      ...(filters.subjectType && filters.subjectId
        ? [{ subjectType: filters.subjectType, subjectId: filters.subjectId }]
        : [])
    ]
  } as Prisma.ReadingReportWhereInput & Prisma.ResearchFindingWhereInput;
}

export async function listReadingReports(
  params: {
    workspaceId: string;
    viewerId: string;
    filters: ResearchOutputFilters;
  },
  db: PrismaClient = prisma
): Promise<ResearchOutputPage<ReadingReportDto>> {
  const rows = await db.readingReport.findMany({
    where: {
      ...visibleWhere(params.workspaceId, params.viewerId, params.filters),
      ...(params.filters.status ? { status: params.filters.status as ReadingReportStatusValue } : {}),
      ...cursorWhere(params.filters.cursor)
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: params.filters.limit + 1,
    select: reportSelect(params.viewerId)
  });
  const hasMore = rows.length > params.filters.limit;
  const pageRows = hasMore ? rows.slice(0, params.filters.limit) : rows;
  const readable = await readablePaperSet(db, params.workspaceId, params.viewerId);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) =>
      serializeReadingReport({
        ...row,
        citations: filterVisibleCitations(row.citations, readable)
      })
    ),
    nextCursor:
      hasMore && last
        ? encodeCursor({ v: 1, updatedAt: last.updatedAt.toISOString(), id: last.id })
        : null,
    limit: params.filters.limit
  };
}

export async function listResearchFindings(
  params: {
    workspaceId: string;
    viewerId: string;
    filters: ResearchOutputFilters;
  },
  db: PrismaClient = prisma
): Promise<ResearchOutputPage<ResearchFindingDto>> {
  // D-02: a report filter is itself a protected read. An inaccessible PERSONAL
  // report returns an empty page, indistinguishable from an unknown id, so a
  // visible finding cannot be used as an existence oracle for a private report.
  if (params.filters.reportId) {
    const report = await db.readingReport.findFirst({
      where: {
        id: params.filters.reportId,
        workspaceId: params.workspaceId,
        ...visibleResearchOutputWhere(params.viewerId)
      },
      select: { id: true }
    });
    if (!report) {
      return { items: [], nextCursor: null, limit: params.filters.limit };
    }
  }

  const rows = await db.researchFinding.findMany({
    where: {
      ...visibleWhere(params.workspaceId, params.viewerId, params.filters),
      ...(params.filters.status
        ? { status: params.filters.status as ResearchFindingStatusValue }
        : {}),
      ...(params.filters.reportId ? { reportId: params.filters.reportId } : {}),
      ...cursorWhere(params.filters.cursor)
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: params.filters.limit + 1,
    select: findingSelect(params.viewerId)
  });
  const hasMore = rows.length > params.filters.limit;
  const pageRows = hasMore ? rows.slice(0, params.filters.limit) : rows;
  const readable = await readablePaperSet(db, params.workspaceId, params.viewerId);
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) =>
      serializeResearchFinding(
        { ...row, citations: filterVisibleCitations(row.citations, readable) },
        params.viewerId
      )
    ),
    nextCursor:
      hasMore && last
        ? encodeCursor({ v: 1, updatedAt: last.updatedAt.toISOString(), id: last.id })
        : null,
    limit: params.filters.limit
  };
}

export async function getReadingReport(
  params: { workspaceId: string; viewerId: string; reportId: string; includeArchived?: boolean },
  db: PrismaClient = prisma
): Promise<ReadingReportDto> {
  const row = await db.readingReport.findFirst({
    where: {
      id: params.reportId,
      workspaceId: params.workspaceId,
      AND: [
        visibleResearchOutputWhere(params.viewerId),
        {
          OR: [
            { paperId: null },
            {
              paper: {
                libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
              }
            }
          ]
        },
        ...(params.includeArchived ? [] : [{ archivedAt: null }])
      ]
    },
    select: reportSelect(params.viewerId)
  });
  if (!row) {
    throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  }
  const readable = row.citations
    ? await readablePaperSet(db, params.workspaceId, params.viewerId)
    : null;
  return serializeReadingReport({
    ...row,
    citations: readable ? filterVisibleCitations(row.citations, readable) : row.citations
  });
}

export async function getResearchFinding(
  params: { workspaceId: string; viewerId: string; findingId: string; includeArchived?: boolean },
  db: PrismaClient = prisma
): Promise<ResearchFindingDto> {
  const row = await db.researchFinding.findFirst({
    where: {
      id: params.findingId,
      workspaceId: params.workspaceId,
      AND: [
        visibleResearchOutputWhere(params.viewerId),
        {
          OR: [
            { paperId: null },
            {
              paper: {
                libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
              }
            }
          ]
        },
        ...(params.includeArchived ? [] : [{ archivedAt: null }])
      ]
    },
    select: findingSelect(params.viewerId)
  });
  if (!row) {
    throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  }
  const readable = row.citations
    ? await readablePaperSet(db, params.workspaceId, params.viewerId)
    : null;
  return serializeResearchFinding(
    {
      ...row,
      citations: readable ? filterVisibleCitations(row.citations, readable) : row.citations
    },
    params.viewerId
  );
}

async function assertPaperInWorkspace(
  db: PrismaClient | Prisma.TransactionClient,
  workspaceId: string,
  paperId: string | null | undefined,
  actorId: string
): Promise<void> {
  if (paperId === undefined || paperId === null) return;
  const paper = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId, paperId },
      libraryResource: { is: libraryResourceReadScopeWhere(actorId) }
    },
    select: { paperId: true }
  });
  if (!paper) {
    throw new ResearchOutputError("Paper not found", 404, "REPORT_PAPER_NOT_FOUND");
  }
}

async function assertReportInWorkspace(
  db: PrismaClient | Prisma.TransactionClient,
  workspaceId: string,
  reportId: string | null | undefined,
  viewerId: string
): Promise<void> {
  if (reportId === undefined || reportId === null) return;
  const report = await db.readingReport.findFirst({
    where: {
      id: reportId,
      workspaceId,
      archivedAt: null,
      ...visibleResearchOutputWhere(viewerId)
    },
    select: { id: true }
  });
  if (!report) {
    throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  }
}


async function assertReportSubjectAccessible(
  db: PrismaClient | Prisma.TransactionClient,
  workspaceId: string,
  viewerId: string,
  subjectType: JourneyEntityTypeValue,
  subjectId: string
): Promise<void> {
  if (subjectType === "PAPER") {
    await assertPaperInWorkspace(db, workspaceId, subjectId, viewerId);
    return;
  }
  if (subjectType === "TASK") {
    const row = await db.researchTask.findFirst({
      where: { workspaceId, id: subjectId },
      select: { id: true }
    });
    if (!row) throw new ResearchOutputError("Canonical resource not found", 404, "SUBJECT_NOT_FOUND");
    return;
  }
  if (subjectType === "TOPIC") {
    const row = await db.topic.findFirst({
      where: { workspaceId, id: subjectId },
      select: { id: true }
    });
    if (!row) throw new ResearchOutputError("Canonical resource not found", 404, "SUBJECT_NOT_FOUND");
    return;
  }
  if (subjectType === "FINDING") {
    const row = await db.researchFinding.findFirst({
      where: {
        workspaceId,
        id: subjectId,
        ...buildResearchOutputVisibilityWhere(viewerId)
      },
      select: { id: true }
    });
    if (!row) throw new ResearchOutputError("Canonical resource not found", 404, "SUBJECT_NOT_FOUND");
    return;
  }
  if (subjectType === "WEBSITE") {
    const row = await db.websiteResource.findFirst({
      where: { workspaceId, id: subjectId },
      select: { id: true }
    });
    if (!row) throw new ResearchOutputError("Canonical resource not found", 404, "SUBJECT_NOT_FOUND");
    return;
  }
  const row = await db.readingReport.findFirst({
    where: {
      workspaceId,
      id: subjectId,
      ...buildResearchOutputVisibilityWhere(viewerId)
    },
    select: { id: true }
  });
  if (!row) throw new ResearchOutputError("Canonical resource not found", 404, "SUBJECT_NOT_FOUND");
}

export const nodeReportSubjectAccessible = assertReportSubjectAccessible;

function parseReportSections(value: unknown): NodeReportSections {
  try {
    return normalizeNodeReportSections(value);
  } catch (error) {
    throw new ResearchOutputError(
      error instanceof Error ? error.message : "Invalid report sections",
      400,
      "INVALID_INPUT"
    );
  }
}

export type CreateReadingReportInput = {
  workspaceId: string;
  actor: ResearchOutputActor;
  title: string;
  body?: string | undefined;
  paperId?: string | null | undefined;
  subjectType?: JourneyEntityTypeValue | null | undefined;
  subjectId?: string | null | undefined;
  subjectSnapshotId?: string | null | undefined;
  sections?: Record<string, unknown> | null | undefined;
  visibility?: "PERSONAL" | "WORKSPACE" | undefined;
  /** M9-D — validated canonical citations (Agent-created output only). */
  citations?: Prisma.InputJsonValue | undefined;
};

export async function createReadingReport(
  input: CreateReadingReportInput,
  db: PrismaClient = prisma
): Promise<ReadingReportDto> {
  const title = input.title.trim();
  if (title === "") {
    throw new ResearchOutputError("Title is required", 400, "INVALID_INPUT");
  }
  let subjectType: JourneyEntityTypeValue | null = input.subjectType ?? null;
  let subjectId: string | null = input.subjectId?.trim() || null;
  let paperId: string | null = input.paperId ?? null;
  if ((subjectType && !subjectId) || (!subjectType && subjectId)) {
    throw new ResearchOutputError(
      "Both subjectType and subjectId are required",
      400,
      "INVALID_INPUT"
    );
  }
  if (subjectType) {
    if (!isJourneyEntityType(subjectType)) {
      throw new ResearchOutputError("Unknown report subject type", 400, "INVALID_INPUT");
    }
    if (subjectType === "REPORT") {
      throw new ResearchOutputError(
        "A report node is edited directly; create a new report for another resource type",
        400,
        "INVALID_INPUT"
      );
    }
    await assertReportSubjectAccessible(
      db,
      input.workspaceId,
      input.actor.id,
      subjectType,
      subjectId!
    );
    if (subjectType === "PAPER") {
      if (paperId && paperId !== subjectId) {
        throw new ResearchOutputError("Paper anchor does not match subject", 400, "INVALID_INPUT");
      }
      paperId = subjectId;
    }
  } else if (paperId) {
    subjectType = "PAPER";
    subjectId = paperId;
  }
  await assertPaperInWorkspace(db, input.workspaceId, paperId, input.actor.id);
  let subjectSnapshotId: string | null = null;
  if (subjectType === "WEBSITE" && subjectId) {
    if (input.subjectSnapshotId) {
      const snapshot = await db.websiteSnapshot.findFirst({
        where: { id: input.subjectSnapshotId, websiteId: subjectId, workspaceId: input.workspaceId },
        select: { id: true }
      });
      if (!snapshot) {
        throw new ResearchOutputError(
          "Snapshot does not belong to this website",
          400,
          "INVALID_INPUT"
        );
      }
      subjectSnapshotId = snapshot.id;
    } else {
      // Bind new website reports to the latest readable snapshot at creation
      // time. Later refreshes never rewrite this immutable production reference.
      const resource = await db.websiteResource.findFirst({
        where: { id: subjectId, workspaceId: input.workspaceId },
        select: { currentVersion: true }
      });
      const snapshot =
        (resource
          ? await db.websiteSnapshot.findFirst({
              where: {
                websiteId: subjectId,
                workspaceId: input.workspaceId,
                version: resource.currentVersion,
                extractionStatus: "READY"
              },
              select: { id: true }
            })
          : null) ??
        (await db.websiteSnapshot.findFirst({
          where: { websiteId: subjectId, workspaceId: input.workspaceId, extractionStatus: "READY" },
          orderBy: { version: "desc" },
          select: { id: true }
        }));
      subjectSnapshotId = snapshot?.id ?? null;
    }
  }
  const sections =
    input.sections === undefined || input.sections === null
      ? undefined
      : parseReportSections(input.sections);
  const visibility = normalizeVisibility(input.visibility);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.readingReport.create({
      data: {
        workspaceId: input.workspaceId,
        title,
        body: input.body?.trim() ?? "",
        ...(paperId ? { paperId } : {}),
        ...(subjectType ? { subjectType: subjectType as JourneyEntityType } : {}),
        ...(subjectId ? { subjectId } : {}),
        ...(subjectSnapshotId ? { subjectSnapshotId } : {}),
        ...(sections !== undefined ? { sections: sections as Prisma.InputJsonValue } : {}),
        ...(input.citations !== undefined ? { citations: input.citations } : {}),
        visibility,
        authorId: input.actor.id,
        authorNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
      },
      select: reportSelect(input.actor.id)
    });
    if (visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "READING_REPORT_CREATED",
        resourceType: "reading_report",
        resourceId: created.id,
        metadata: { reportId: created.id }
      });
    }
    return created;
  });
  return serializeReadingReport(row);
}

export type CreateResearchFindingInput = {
  workspaceId: string;
  actor: ResearchOutputActor;
  statement: string;
  detail?: string | null | undefined;
  paperId?: string | null | undefined;
  reportId?: string | null | undefined;
  provenance?: ResearchFindingProvenanceValue | undefined;
  claimKind?: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED" | undefined;
  citations?: Prisma.InputJsonValue | undefined;
  confidence?: number | null | undefined;
  visibility?: "PERSONAL" | "WORKSPACE" | undefined;
};

export async function createResearchFinding(
  input: CreateResearchFindingInput,
  db: PrismaClient = prisma
): Promise<ResearchFindingDto> {
  const statement = input.statement.trim();
  if (statement === "") {
    throw new ResearchOutputError("Statement is required", 400, "INVALID_INPUT");
  }
  await assertPaperInWorkspace(db, input.workspaceId, input.paperId, input.actor.id);
  await assertReportInWorkspace(db, input.workspaceId, input.reportId, input.actor.id);
  const visibility = normalizeVisibility(input.visibility);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.researchFinding.create({
      data: {
        workspaceId: input.workspaceId,
        statement,
        detail: input.detail?.trim() || null,
        ...(input.paperId ? { paperId: input.paperId } : {}),
        ...(input.reportId ? { reportId: input.reportId } : {}),
        ...(input.provenance ? { provenance: input.provenance } : {}),
        ...(input.claimKind ? { claimKind: input.claimKind } : {}),
        ...(input.citations !== undefined ? { citations: input.citations } : {}),
        ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
        visibility,
        authorId: input.actor.id,
        authorNameSnapshot: (input.actor.name?.trim() || input.actor.id).slice(0, 200)
      },
      select: findingSelect(input.actor.id)
    });
    if (visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "RESEARCH_FINDING_CREATED",
        resourceType: "research_finding",
        resourceId: created.id,
        metadata: { findingId: created.id }
      });
    }
    return created;
  });
  return serializeResearchFinding(row, input.actor.id);
}

function assertCanEdit(
  role: WorkspaceRole,
  actorId: string,
  row: { authorId: string | null; visibility: "PERSONAL" | "WORKSPACE"; archivedAt: Date | null }
): void {
  if (row.archivedAt !== null) {
    throw new ResearchOutputError("Output is archived", 409, "OUTPUT_ARCHIVED");
  }
  if (!canEditResearchOutput(role, row.authorId === actorId, row.visibility)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
}

export type UpdateReadingReportInput = {
  workspaceId: string;
  reportId: string;
  actor: ResearchOutputActor;
  title?: string | undefined;
  body?: string | undefined;
  paperId?: string | null | undefined;
  sections?: Record<string, unknown> | null | undefined;
  citations?: Prisma.InputJsonValue | null | undefined;
};

export async function updateReadingReport(
  input: UpdateReadingReportInput,
  db: PrismaClient = prisma
): Promise<ReadingReportDto> {
  const existing = await db.readingReport.findFirst({
    where: {
      id: input.reportId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true }
  });
  if (!existing) {
    throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  }
  assertCanEdit(input.actor.role, input.actor.id, existing);
  const data: Prisma.ReadingReportUncheckedUpdateManyInput = {};
  if (input.title !== undefined) {
    const title = input.title.trim();
    if (title === "") {
      throw new ResearchOutputError("Title is required", 400, "INVALID_INPUT");
    }
    data.title = title;
  }
  if (input.body !== undefined) data.body = input.body.trim();
  if (input.paperId !== undefined) {
    await assertPaperInWorkspace(db, input.workspaceId, input.paperId, input.actor.id);
    data.paperId = input.paperId;
    if (input.paperId) {
      await assertReportSubjectAccessible(
        db,
        input.workspaceId,
        input.actor.id,
        "PAPER",
        input.paperId
      );
      data.subjectType = "PAPER";
      data.subjectId = input.paperId;
    }
  }
  if (input.sections !== undefined) {
    if (input.sections === null) {
      data.sections = Prisma.DbNull;
    } else {
      data.sections = parseReportSections(input.sections) as Prisma.InputJsonValue;
    }
  }
  if (input.citations !== undefined) {
    data.citations = input.citations === null ? Prisma.DbNull : input.citations;
  }
  if (Object.keys(data).length === 0) {
    throw new ResearchOutputError("No changes supplied", 400, "INVALID_INPUT");
  }
  const updated = await db.$transaction(async (tx) => {
    const result = await tx.readingReport.updateMany({
      where: { id: input.reportId, workspaceId: input.workspaceId, archivedAt: null },
      data
    });
    if (result.count !== 1) return false;
    if (existing.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "READING_REPORT_UPDATED",
        resourceType: "reading_report",
        resourceId: input.reportId,
        metadata: { reportId: input.reportId }
      });
    }
    return true;
  });
  if (!updated) {
    throw new ResearchOutputError("Report changed concurrently", 409, "OUTPUT_CONFLICT");
  }
  return getReadingReport(
    {
      workspaceId: input.workspaceId,
      viewerId: input.actor.id,
      reportId: input.reportId,
      includeArchived: true
    },
    db
  );
}

export type UpdateResearchFindingInput = {
  workspaceId: string;
  findingId: string;
  actor: ResearchOutputActor;
  statement?: string | undefined;
  detail?: string | null | undefined;
  paperId?: string | null | undefined;
  reportId?: string | null | undefined;
  claimKind?: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED" | undefined;
  citations?: Prisma.InputJsonValue | null | undefined;
  confidence?: number | null | undefined;
};

export async function updateResearchFinding(
  input: UpdateResearchFindingInput,
  db: PrismaClient = prisma
): Promise<ResearchFindingDto> {
  const existing = await db.researchFinding.findFirst({
    where: {
      id: input.findingId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true }
  });
  if (!existing) {
    throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  }
  assertCanEdit(input.actor.role, input.actor.id, existing);
  const data: Prisma.ResearchFindingUncheckedUpdateManyInput = {};
  if (input.statement !== undefined) {
    const statement = input.statement.trim();
    if (statement === "") {
      throw new ResearchOutputError("Statement is required", 400, "INVALID_INPUT");
    }
    data.statement = statement;
  }
  if (input.detail !== undefined) data.detail = input.detail?.trim() || null;
  if (input.paperId !== undefined) {
    await assertPaperInWorkspace(db, input.workspaceId, input.paperId, input.actor.id);
    data.paperId = input.paperId;
  }
  if (input.reportId !== undefined) {
    await assertReportInWorkspace(db, input.workspaceId, input.reportId, input.actor.id);
    data.reportId = input.reportId;
  }
  if (input.confidence !== undefined) data.confidence = input.confidence;
  if (input.claimKind !== undefined) data.claimKind = input.claimKind;
  if (input.citations !== undefined) {
    data.citations = input.citations === null ? Prisma.DbNull : input.citations;
  }
  if (Object.keys(data).length === 0) {
    throw new ResearchOutputError("No changes supplied", 400, "INVALID_INPUT");
  }
  const updated = await db.$transaction(async (tx) => {
    const result = await tx.researchFinding.updateMany({
      where: { id: input.findingId, workspaceId: input.workspaceId, archivedAt: null },
      data
    });
    if (result.count !== 1) return false;
    if (existing.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "RESEARCH_FINDING_UPDATED",
        resourceType: "research_finding",
        resourceId: input.findingId,
        metadata: { findingId: input.findingId }
      });
    }
    return true;
  });
  if (!updated) {
    throw new ResearchOutputError("Finding changed concurrently", 409, "OUTPUT_CONFLICT");
  }
  return getResearchFinding(
    {
      workspaceId: input.workspaceId,
      viewerId: input.actor.id,
      findingId: input.findingId,
      includeArchived: true
    },
    db
  );
}

async function publishReportInternal(
  input: { workspaceId: string; reportId: string; actor: ResearchOutputActor },
  db: PrismaClient
) {
  const existing = await db.readingReport.findFirst({
    where: {
      id: input.reportId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true, status: true }
  });
  if (!existing) throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  assertCanEdit(input.actor.role, input.actor.id, existing);
  if (!canPublishResearchOutput(input.actor.role, existing.authorId === input.actor.id, existing.visibility)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.status === "PUBLISHED") {
    return getReadingReport(
      { workspaceId: input.workspaceId, viewerId: input.actor.id, reportId: input.reportId },
      db
    );
  }
  if (!canPublishResearchOutputStatus(existing.status)) {
    throw new ResearchOutputError("Invalid publication state", 422, "OUTPUT_INVALID_STATE");
  }

  // P5-T03: publication stays a DRAFT → PUBLISHED status transition; it never
  // changes D-02 visibility. The audit row is id-only. The shared Activity row
  // is emitted only for WORKSPACE-visible content so personal drafts do not
  // appear in the member feed.
  const workspace = await db.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { name: true }
  });
  if (!workspace) {
    throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  }

  const transitioned = await db.$transaction(async (tx) => {
    const updated = await tx.readingReport.updateMany({
      where: { id: input.reportId, workspaceId: input.workspaceId, status: "DRAFT", archivedAt: null },
      data: { status: "PUBLISHED", publishedAt: new Date() }
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: input.workspaceId,
        workspaceName: workspace.name,
        actor: input.actor,
        action: "CONTENT_PUBLISHED",
        targetType: "reading_report",
        targetId: input.reportId,
        metadata: { reportId: input.reportId },
        subsystem: "AUTHORIZATION"
      })
    });
    if (existing.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "CONTENT_PUBLISHED",
        resourceType: "reading_report",
        resourceId: input.reportId,
        metadata: { reportId: input.reportId }
      });
    }
    return true;
  });
  if (!transitioned) {
    throw new ResearchOutputError("Report changed concurrently", 409, "OUTPUT_CONFLICT");
  }
  return getReadingReport(
    { workspaceId: input.workspaceId, viewerId: input.actor.id, reportId: input.reportId },
    db
  );
}

export async function publishReadingReport(
  input: { workspaceId: string; reportId: string; actor: ResearchOutputActor },
  db: PrismaClient = prisma
): Promise<ReadingReportDto> {
  return publishReportInternal(input, db);
}

export async function publishResearchFinding(
  input: { workspaceId: string; findingId: string; actor: ResearchOutputActor },
  db: PrismaClient = prisma
): Promise<ResearchFindingDto> {
  const existing = await db.researchFinding.findFirst({
    where: {
      id: input.findingId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true, status: true }
  });
  if (!existing) throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  assertCanEdit(input.actor.role, input.actor.id, existing);
  if (!canPublishResearchOutput(input.actor.role, existing.authorId === input.actor.id, existing.visibility)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.status === "PUBLISHED") {
    return getResearchFinding(
      { workspaceId: input.workspaceId, viewerId: input.actor.id, findingId: input.findingId },
      db
    );
  }
  if (!canPublishResearchOutputStatus(existing.status)) {
    throw new ResearchOutputError("Invalid publication state", 422, "OUTPUT_INVALID_STATE");
  }

  const workspace = await db.workspace.findUnique({
    where: { id: input.workspaceId },
    select: { name: true }
  });
  if (!workspace) {
    throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  }

  const transitioned = await db.$transaction(async (tx) => {
    const updated = await tx.researchFinding.updateMany({
      where: { id: input.findingId, workspaceId: input.workspaceId, status: "DRAFT", archivedAt: null },
      data: { status: "PUBLISHED", publishedAt: new Date() }
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: input.workspaceId,
        workspaceName: workspace.name,
        actor: input.actor,
        action: "CONTENT_PUBLISHED",
        targetType: "research_finding",
        targetId: input.findingId,
        metadata: { findingId: input.findingId },
        subsystem: "AUTHORIZATION"
      })
    });
    if (existing.visibility === "WORKSPACE") {
      await recordActivity(tx, {
        workspaceId: input.workspaceId,
        actorId: input.actor.id,
        actorName: input.actor.name,
        type: "CONTENT_PUBLISHED",
        resourceType: "research_finding",
        resourceId: input.findingId,
        metadata: { findingId: input.findingId }
      });
    }
    return true;
  });
  if (!transitioned) {
    throw new ResearchOutputError("Finding changed concurrently", 409, "OUTPUT_CONFLICT");
  }
  return getResearchFinding(
    { workspaceId: input.workspaceId, viewerId: input.actor.id, findingId: input.findingId },
    db
  );
}

export async function archiveReadingReport(
  input: { workspaceId: string; reportId: string; actor: ResearchOutputActor },
  db: PrismaClient = prisma
): Promise<ReadingReportDto> {
  const existing = await db.readingReport.findFirst({
    where: {
      id: input.reportId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true }
  });
  if (!existing) throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  if (!canArchiveResearchOutput(input.actor.role, existing.authorId === input.actor.id, existing.visibility)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.archivedAt === null) {
    await db.$transaction(async (tx) => {
      const result = await tx.readingReport.updateMany({
        where: { id: input.reportId, workspaceId: input.workspaceId, archivedAt: null },
        data: { archivedAt: new Date() }
      });
      if (result.count === 1 && existing.visibility === "WORKSPACE") {
        await recordActivity(tx, {
          workspaceId: input.workspaceId,
          actorId: input.actor.id,
          actorName: input.actor.name,
          type: "READING_REPORT_ARCHIVED",
          resourceType: "reading_report",
          resourceId: input.reportId,
          metadata: { reportId: input.reportId }
        });
      }
    });
  }
  return getReadingReport(
    {
      workspaceId: input.workspaceId,
      viewerId: input.actor.id,
      reportId: input.reportId,
      includeArchived: true
    },
    db
  );
}

export async function archiveResearchFinding(
  input: { workspaceId: string; findingId: string; actor: ResearchOutputActor },
  db: PrismaClient = prisma
): Promise<ResearchFindingDto> {
  const existing = await db.researchFinding.findFirst({
    where: {
      id: input.findingId,
      workspaceId: input.workspaceId,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { authorId: true, visibility: true, archivedAt: true }
  });
  if (!existing) throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  if (!canArchiveResearchOutput(input.actor.role, existing.authorId === input.actor.id, existing.visibility)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.archivedAt === null) {
    await db.$transaction(async (tx) => {
      const result = await tx.researchFinding.updateMany({
        where: { id: input.findingId, workspaceId: input.workspaceId, archivedAt: null },
        data: { archivedAt: new Date() }
      });
      if (result.count === 1 && existing.visibility === "WORKSPACE") {
        await recordActivity(tx, {
          workspaceId: input.workspaceId,
          actorId: input.actor.id,
          actorName: input.actor.name,
          type: "RESEARCH_FINDING_ARCHIVED",
          resourceType: "research_finding",
          resourceId: input.findingId,
          metadata: { findingId: input.findingId }
        });
      }
    });
  }
  return getResearchFinding(
    {
      workspaceId: input.workspaceId,
      viewerId: input.actor.id,
      findingId: input.findingId,
      includeArchived: true
    },
    db
  );
}

/**
 * Author-only share. Non-authors receive 404, matching the annotation share
 * route; OWNER/ADMIN cannot publish someone else's PERSONAL output. The
 * conditional update prevents duplicate Activity/Audit rows on concurrency.
 */
export async function shareReadingReport(
  input: {
    workspaceId: string;
    workspaceName: string;
    reportId: string;
    actor: ResearchOutputActor;
  },
  db: PrismaClient = prisma
): Promise<{ report: ReadingReportDto; shared: boolean }> {
  const existing = await db.readingReport.findFirst({
    where: {
      id: input.reportId,
      workspaceId: input.workspaceId,
      authorId: input.actor.id,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { visibility: true, sharedAt: true, archivedAt: true }
  });
  if (!existing) throw new ResearchOutputError("Report not found", 404, "REPORT_NOT_FOUND");
  if (!canShareResearchOutput(input.actor.role, true)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.archivedAt !== null) {
    throw new ResearchOutputError("Output is archived", 409, "OUTPUT_ARCHIVED");
  }
  if (existing.visibility === "WORKSPACE") {
    return {
      report: await getReadingReport(
        {
          workspaceId: input.workspaceId,
          viewerId: input.actor.id,
          reportId: input.reportId,
          includeArchived: true
        },
        db
      ),
      shared: false
    };
  }

  const shared = await db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.readingReport.updateMany({
      where: {
        id: input.reportId,
        workspaceId: input.workspaceId,
        authorId: input.actor.id,
        visibility: "PERSONAL",
        archivedAt: null
      },
      data: { visibility: "WORKSPACE", sharedAt: now }
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: input.workspaceId,
        workspaceName: input.workspaceName,
        actor: input.actor,
        action: "CONTENT_SHARED",
        targetType: "reading_report",
        targetId: input.reportId,
        metadata: { reportId: input.reportId },
        subsystem: "AUTHORIZATION"
      })
    });
    await recordActivity(tx, {
      workspaceId: input.workspaceId,
      actorId: input.actor.id,
      actorName: input.actor.name,
      type: "CONTENT_SHARED",
      resourceType: "reading_report",
      resourceId: input.reportId,
      metadata: { reportId: input.reportId }
    });
    return true;
  });

  return {
    report: await getReadingReport(
      {
        workspaceId: input.workspaceId,
        viewerId: input.actor.id,
        reportId: input.reportId,
        includeArchived: true
      },
      db
    ),
    shared
  };
}

export async function shareResearchFinding(
  input: {
    workspaceId: string;
    workspaceName: string;
    findingId: string;
    actor: ResearchOutputActor;
  },
  db: PrismaClient = prisma
): Promise<{ finding: ResearchFindingDto; shared: boolean }> {
  const existing = await db.researchFinding.findFirst({
    where: {
      id: input.findingId,
      workspaceId: input.workspaceId,
      authorId: input.actor.id,
      ...visibleResearchOutputWhere(input.actor.id)
    },
    select: { visibility: true, sharedAt: true, archivedAt: true }
  });
  if (!existing) throw new ResearchOutputError("Finding not found", 404, "FINDING_NOT_FOUND");
  if (!canShareResearchOutput(input.actor.role, true)) {
    throw new ResearchOutputError("Forbidden", 403, "FORBIDDEN");
  }
  if (existing.archivedAt !== null) {
    throw new ResearchOutputError("Output is archived", 409, "OUTPUT_ARCHIVED");
  }
  if (existing.visibility === "WORKSPACE") {
    return {
      finding: await getResearchFinding(
        {
          workspaceId: input.workspaceId,
          viewerId: input.actor.id,
          findingId: input.findingId,
          includeArchived: true
        },
        db
      ),
      shared: false
    };
  }

  const shared = await db.$transaction(async (tx) => {
    const now = new Date();
    const updated = await tx.researchFinding.updateMany({
      where: {
        id: input.findingId,
        workspaceId: input.workspaceId,
        authorId: input.actor.id,
        visibility: "PERSONAL",
        archivedAt: null
      },
      data: { visibility: "WORKSPACE", sharedAt: now }
    });
    if (updated.count !== 1) return false;
    await tx.auditEvent.create({
      data: buildAuditEventData({
        workspaceId: input.workspaceId,
        workspaceName: input.workspaceName,
        actor: input.actor,
        action: "CONTENT_SHARED",
        targetType: "research_finding",
        targetId: input.findingId,
        metadata: { findingId: input.findingId },
        subsystem: "AUTHORIZATION"
      })
    });
    await recordActivity(tx, {
      workspaceId: input.workspaceId,
      actorId: input.actor.id,
      actorName: input.actor.name,
      type: "CONTENT_SHARED",
      resourceType: "research_finding",
      resourceId: input.findingId,
      metadata: { findingId: input.findingId }
    });
    return true;
  });

  return {
    finding: await getResearchFinding(
      {
        workspaceId: input.workspaceId,
        viewerId: input.actor.id,
        findingId: input.findingId,
        includeArchived: true
      },
      db
    ),
    shared
  };
}

export function researchOutputErrorResponse(error: unknown): Response {
  if (error instanceof ResearchOutputError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
