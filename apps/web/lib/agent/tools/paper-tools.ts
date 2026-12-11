/**
 * M9-B — paper discovery tools.
 *
 * Both tools are read-only and resolve every resource through the existing
 * Library/Paper access predicates. A paper id from another Workspace or a
 * PRIVATE resource owned by someone else is indistinguishable from missing.
 */
import { z } from "zod";
import { getAccessiblePaper, searchAccessiblePapers, type AccessiblePaper } from "./authorization";
import type { AgentToolManifest, ToolExecutionContext } from "./types";

const MAX_ABSTRACT_CHARS = 2_000;

function abstractExcerpt(value: string | null): string | null {
  if (!value) return null;
  const text = value.trim();
  return text.length <= MAX_ABSTRACT_CHARS ? text : `${text.slice(0, MAX_ABSTRACT_CHARS - 1)}…`;
}

function paperView(paper: AccessiblePaper) {
  return {
    paperId: paper.id,
    title: paper.title,
    authors: paper.authors.slice(0, 20),
    abstract: abstractExcerpt(paper.abstract),
    doi: paper.doi,
    arxivId: paper.arxivId,
    source: paper.source,
    publishedAt: paper.publishedAt?.toISOString() ?? null,
    project: paper.projectId ? { id: paper.projectId, name: paper.projectName } : null,
    accessScope: paper.resourceAccessScope,
    state: paper.resourceState,
    topics: paper.topics.slice(0, 10),
    hasPdf: paper.hasPdf,
    extraction: {
      available: paper.extraction.status === "READY" && Boolean(paper.extraction.chunkSetId),
      status: paper.extraction.status,
      pageCount: paper.extraction.pageCount,
      extractor: paper.extraction.extractor,
      documentVersionId: paper.extraction.documentVersionId
    }
  };
}

const searchSchema = z
  .object({
    query: z.string().trim().max(200).optional(),
    projectId: z.string().trim().min(1).max(200).optional(),
    limit: z.number().int().min(1).max(10).optional()
  })
  .strict();

const getSchema = z
  .object({
    paperId: z.string().trim().min(1).max(200)
  })
  .strict();

export const paperTools: Record<string, AgentToolManifest> = {
  "research.search_papers": {
    name: "research.search_papers",
    version: "1.0.0",
    description:
      "Search the researcher's readable Papers by title, author, DOI, arXiv id, source or abstract. Returns bounded metadata and whether extractable evidence is available. Read-only; Workspace and identity are server-injected.",
    inputSchema: searchSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 32_768,
    activityLabel: "Searching papers",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof searchSchema>;
      let projectId: string | null = args.projectId ?? null;
      if (projectId) {
        const project = await contextProject(context, projectId);
        if (!project) {
          return { papers: [], message: "project_not_found" };
        }
      }
      const papers = await searchAccessiblePapers({
        db: context.db,
        workspaceId: context.workspaceId,
        userId: context.userId,
        ...(args.query ? { query: args.query } : {}),
        ...(projectId ? { projectId } : {}),
        limit: args.limit ?? 8
      });
      return {
        query: args.query ?? null,
        projectId,
        count: papers.length,
        papers: papers.map(paperView),
        ...(papers.length === 0 ? { message: "no_papers_found" } : {})
      };
    }
  },

  "research.get_paper": {
    name: "research.get_paper",
    version: "1.0.0",
    description:
      "Read one readable Paper's metadata, topics and extraction availability. Returns a uniform not-found for an inaccessible or foreign paper. Read-only.",
    inputSchema: getSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 24_576,
    activityLabel: "Reading paper metadata",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof getSchema>;
      const paper = await getAccessiblePaper({
        db: context.db,
        workspaceId: context.workspaceId,
        userId: context.userId,
        paperId: args.paperId
      });
      if (!paper) return { found: false, message: "paper_not_found" };
      return { found: true, paper: paperView(paper) };
    }
  }
};

async function contextProject(
  context: ToolExecutionContext,
  projectId: string
): Promise<{ id: string } | null> {
  return context.db.project.findFirst({
    where: { id: projectId, workspaceId: context.workspaceId },
    select: { id: true }
  });
}
