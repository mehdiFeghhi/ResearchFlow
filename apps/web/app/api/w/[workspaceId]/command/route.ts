import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { libraryResourceReadScopeWhere } from "@/lib/library-access";
import type { CommandResponse, CommandResult } from "@/lib/experience-types";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Global Workstation command search.
 *
 * One bounded, authorization-scoped query per canonical entity family. Results
 * are navigation shortcuts into existing canonical routes; this endpoint never
 * creates a second index and never widens visibility. Library papers honour the
 * same access-scope predicate as the Library list.
 */
async function GETHandler(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> }
) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) {
    return Response.json({ error: "Workspace not available" }, { status: 404 });
  }

  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 120);
  if (query.length < 2) {
    return Response.json({ query, results: [] } satisfies CommandResponse);
  }

  const like = { contains: query, mode: "insensitive" as const };
  const viewerId = context.user.id;

  const [papers, projects, tasks, reports, findings, topics] = await Promise.all([
    prisma.workspacePaper.findMany({
      where: {
        workspaceId,
        state: "visible",
        paper: { title: like },
        OR: [
          { libraryResource: null },
          { libraryResource: { is: libraryResourceReadScopePredicate(viewerId) } }
        ]
      },
      select: {
        paperId: true,
        paper: { select: { title: true, source: true, publishedAt: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 6
    }),
    prisma.project.findMany({
      where: { workspaceId, archived: false, name: like },
      select: { id: true, name: true, description: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: 5
    }),
    prisma.researchTask.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        OR: [{ title: like }, { description: like }]
      },
      select: { id: true, title: true, status: true, project: { select: { name: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 6
    }),
    prisma.readingReport.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        title: like,
        OR: [{ visibility: "WORKSPACE" }, { authorId: viewerId }]
      },
      select: { id: true, title: true, status: true },
      orderBy: { updatedAt: "desc" },
      take: 5
    }),
    prisma.researchFinding.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        statement: like,
        OR: [{ visibility: "WORKSPACE" }, { authorId: viewerId }]
      },
      select: { id: true, statement: true, status: true },
      orderBy: { updatedAt: "desc" },
      take: 5
    }),
    prisma.topic.findMany({
      where: { workspaceId, archivedAt: null, name: like },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 5
    })
  ]);

  const results: CommandResult[] = [
    ...papers.map((row) => ({
      type: "PAPER" as const,
      id: row.paperId,
      entityId: row.paperId,
      title: row.paper.title,
      subtitle: [row.paper.source, row.paper.publishedAt?.getUTCFullYear()]
        .filter(Boolean)
        .join(" · "),
      href: `/papers/${encodeURIComponent(row.paperId)}?from=library`
    })),
    ...projects.map((row) => ({
      type: "PROJECT" as const,
      id: row.id,
      title: row.name,
      subtitle: row.description?.slice(0, 100) ?? null,
      href: `/w/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(row.id)}`
    })),
    ...tasks.map((row) => ({
      type: "TASK" as const,
      id: row.id,
      title: row.title,
      subtitle: row.project?.name ?? null,
      href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(row.id)}`
    })),
    ...reports.map((row) => ({
      type: "REPORT" as const,
      id: row.id,
      title: row.title,
      subtitle: null,
      href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
    })),
    ...findings.map((row) => ({
      type: "FINDING" as const,
      id: row.id,
      title: row.statement,
      subtitle: null,
      href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
    })),
    ...topics.map((row) => ({
      type: "TOPIC" as const,
      id: row.id,
      title: row.name,
      subtitle: null,
      href: `/topics?topic=${encodeURIComponent(row.id)}`
    }))
  ];

  return Response.json({ query, results } satisfies CommandResponse, {
    headers: { "cache-control": "no-store" }
  });
}

function libraryResourceReadScopePredicate(viewerId: string) {
  return libraryResourceReadScopeWhere(viewerId);
}

export const GET = withApiCorrelation(GETHandler);
