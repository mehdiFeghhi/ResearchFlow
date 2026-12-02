import { prisma } from "@paper-viewer/db";
import type { Prisma, PrismaClient } from "@prisma/client";
import { libraryResourceReadScopeWhere } from "./library-access";

/**
 * P2/T2-2 — workspace-scoped Project service.
 *
 * Project access is workspace membership (ADR-005); there is no ProjectMember.
 * Every lookup is keyed by the authoritative route workspace id, so a foreign
 * project id is indistinguishable from a missing one (404, never an existence
 * oracle). The composite database FK is the structural tenancy guarantee; the
 * explicit checks below produce stable API errors before it is hit.
 *
 * Filing is one nullable `WorkspacePaper.projectId` (ADR-004, null = library
 * root). A project with papers cannot be hard-deleted: archive keeps the data,
 * and deletion is restricted so no filing disappears silently.
 */

export const PROJECT_NAME_MAX = 1_000;
export const PROJECT_DESCRIPTION_MAX = 2_000;
export const PROJECT_SORT_ORDER_MAX = 1_000_000;

export type ProjectErrorCode =
  | "INVALID_INPUT"
  | "PROJECT_NOT_FOUND"
  | "PROJECT_ARCHIVED"
  | "PROJECT_NOT_EMPTY"
  | "PAPER_NOT_FOUND";

export class ProjectError extends Error {
  readonly code: ProjectErrorCode;
  readonly status: number;

  constructor(code: ProjectErrorCode, message: string, status: number) {
    super(message);
    this.name = "ProjectError";
    this.code = code;
    this.status = status;
  }
}

export interface ProjectDto {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  paperCount: number;
}

export interface ProjectSummaryDto {
  id: string;
  name: string;
  archived: boolean;
  sortOrder: number;
}

export type ProjectPaperRef = { id: string; title: string };

function toProjectDto(
  project: {
    id: string;
    workspaceId: string;
    name: string;
    description: string | null;
    archived: boolean;
    sortOrder: number;
    createdById: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  paperCount = 0
): ProjectDto {
  return { ...project, paperCount };
}

function normalizeName(value: string): string {
  const name = value.trim();
  if (name.length === 0 || name.length > PROJECT_NAME_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project name must be between 1 and ${PROJECT_NAME_MAX} characters.`,
      400
    );
  }
  return name;
}

function normalizeDescription(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const description = value.trim();
  if (description.length > PROJECT_DESCRIPTION_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project description must be at most ${PROJECT_DESCRIPTION_MAX} characters.`,
      400
    );
  }
  return description.length === 0 ? null : description;
}

function normalizeSortOrder(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > PROJECT_SORT_ORDER_MAX) {
    throw new ProjectError(
      "INVALID_INPUT",
      `Project sort order must be an integer between 0 and ${PROJECT_SORT_ORDER_MAX}.`,
      400
    );
  }
  return value;
}

export async function listProjects(
  db: PrismaClient,
  params: { workspaceId: string; viewerId: string; includeArchived?: boolean }
): Promise<ProjectDto[]> {
  const rows = await db.project.findMany({
    where: {
      workspaceId: params.workspaceId,
      ...(params.includeArchived ? {} : { archived: false })
    },
    include: {
      workspacePapers: {
        where: {
          state: "visible",
          libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
        },
        select: { id: true }
      }
    },
    orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { name: "asc" }, { id: "asc" }]
  });
  return rows.map((row) => toProjectDto(row, row.workspacePapers.length));
}

export async function getProject(
  db: PrismaClient,
  params: { workspaceId: string; projectId: string; viewerId: string }
): Promise<ProjectDto> {
  const row = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    include: {
      workspacePapers: {
        where: {
          state: "visible",
          libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
        },
        select: { id: true }
      }
    }
  });
  if (!row) {
    throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
  }
  return toProjectDto(row, row.workspacePapers.length);
}

export async function createProject(
  db: PrismaClient,
  params: {
    workspaceId: string;
    actorId: string;
    name: string;
    description?: string | null;
    sortOrder?: number;
  }
): Promise<ProjectDto> {
  const name = normalizeName(params.name);
  const description = normalizeDescription(params.description);
  const sortOrder = normalizeSortOrder(params.sortOrder) ?? 0;
  const row = await db.project.create({
    data: {
      workspaceId: params.workspaceId,
      createdById: params.actorId,
      name,
      description,
      sortOrder
    }
  });
  return toProjectDto(row);
}

export async function updateProject(
  db: PrismaClient,
  params: {
    workspaceId: string;
    projectId: string;
    name?: string;
    description?: string | null;
    archived?: boolean;
    sortOrder?: number;
    viewerId: string;
  }
): Promise<ProjectDto> {
  const data: Prisma.ProjectUpdateManyMutationInput = {};
  if (params.name !== undefined) data.name = normalizeName(params.name);
  if (params.description !== undefined) data.description = normalizeDescription(params.description);
  if (params.archived !== undefined) data.archived = params.archived;
  if (params.sortOrder !== undefined) {
    const sortOrder = normalizeSortOrder(params.sortOrder);
    if (sortOrder !== undefined) data.sortOrder = sortOrder;
  }
  if (Object.keys(data).length === 0) {
    throw new ProjectError("INVALID_INPUT", "No project fields to update.", 400);
  }

  const result = await db.project.updateMany({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    data
  });
  if (result.count === 0) {
    throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
  }
  return getProject(db, {
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    viewerId: params.viewerId
  });
}

export async function deleteProject(
  db: PrismaClient,
  params: { workspaceId: string; projectId: string }
): Promise<void> {
  const project = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    select: { id: true, _count: { select: { workspacePapers: true } } }
  });
  if (!project) {
    throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
  }
  if (project._count.workspacePapers > 0) {
    throw new ProjectError(
      "PROJECT_NOT_EMPTY",
      "Project still contains papers. Archive it or unfile its papers first.",
      409
    );
  }

  try {
    const result = await db.project.deleteMany({
      where: { id: params.projectId, workspaceId: params.workspaceId }
    });
    if (result.count === 0) {
      throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
    }
  } catch (error) {
    // A concurrent filing between the count and the delete is still rejected by
    // the RESTRICT FK; map it to the same stable retryable error.
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "P2003"
    ) {
      throw new ProjectError(
        "PROJECT_NOT_EMPTY",
        "Project still contains papers. Archive it or unfile its papers first.",
        409
      );
    }
    throw error;
  }
}

/**
 * File a library paper into a project, or unfile it with `projectId = null`.
 *
 * The paper must already be a visible `WorkspacePaper` in the authoritative
 * workspace. The project must also belong to that workspace; a foreign id is
 * reported as not found. Filing into an archived project is rejected, while
 * unfiling is always allowed.
 */
export async function filePaperInProject(
  db: PrismaClient,
  params: { workspaceId: string; paperId: string; projectId: string | null; viewerId: string }
): Promise<{ paperId: string; projectId: string | null }> {
  const row = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId },
      libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
    },
    select: { paperId: true, state: true }
  });
  if (!row || row.state !== "visible") {
    throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
  }

  if (params.projectId !== null) {
    const project = await db.project.findFirst({
      where: { id: params.projectId, workspaceId: params.workspaceId },
      select: { id: true, archived: true }
    });
    if (!project) {
      throw new ProjectError("PROJECT_NOT_FOUND", "Project not found", 404);
    }
    if (project.archived) {
      throw new ProjectError("PROJECT_ARCHIVED", "Cannot file a paper into an archived project", 409);
    }
  }

  const updated = await db.workspacePaper.updateMany({
    where: { workspaceId: params.workspaceId, paperId: params.paperId },
    data: { projectId: params.projectId }
  });
  if (updated.count === 0) {
    throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
  }
  return { paperId: params.paperId, projectId: params.projectId };
}

export async function getPaperProject(
  db: PrismaClient,
  params: { workspaceId: string; paperId: string; viewerId: string }
): Promise<{
  paperId: string;
  projectId: string | null;
  project: ProjectSummaryDto | null;
}> {
  const row = await db.workspacePaper.findUnique({
    where: {
      workspaceId_paperId: { workspaceId: params.workspaceId, paperId: params.paperId },
      libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
    },
    select: {
      paperId: true,
      state: true,
      project: {
        select: { id: true, name: true, archived: true, sortOrder: true }
      }
    }
  });
  if (!row || row.state !== "visible") {
    throw new ProjectError("PAPER_NOT_FOUND", "Paper not found", 404);
  }
  return {
    paperId: row.paperId,
    projectId: row.project?.id ?? null,
    project: row.project
  };
}

/**
 * Resolve the papers visible through a project for retrieval/API callers.
 *
 * Returns null when the project is missing or belongs to another workspace.
 * Only `state = "visible"` `WorkspacePaper` rows in the authoritative workspace
 * are returned, so project scope can never widen paper visibility or fall back
 * to workspace-wide retrieval.
 */
export async function getProjectPaperRefs(
  db: PrismaClient,
  params: { workspaceId: string; projectId: string; viewerId: string; limit: number }
): Promise<{ project: ProjectSummaryDto; papers: ProjectPaperRef[] } | null> {
  const project = await db.project.findFirst({
    where: { id: params.projectId, workspaceId: params.workspaceId },
    select: { id: true, name: true, archived: true, sortOrder: true }
  });
  if (!project) return null;

  const rows = await db.workspacePaper.findMany({
    where: {
      workspaceId: params.workspaceId,
      projectId: params.projectId,
      state: "visible",
      libraryResource: { is: libraryResourceReadScopeWhere(params.viewerId) }
    },
    select: { paperId: true, paper: { select: { title: true } } },
    orderBy: [{ createdAt: "desc" }, { paperId: "asc" }],
    take: params.limit
  });

  return {
    project,
    papers: rows.map((row) => ({ id: row.paperId, title: row.paper.title }))
  };
}
