import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { visibleResearchOutputWhere } from "@paper-viewer/core/visibility";
import {
  isInspectorType,
  type InspectorField,
  type InspectorRelationGroup,
  type InspectorResult
} from "@/lib/experience-types";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * Contextual inspector — one canonical read surface for every selectable
 * research entity.
 *
 * Authorization is resolved from the route Workspace and every query carries a
 * Workspace predicate. Personal reports/findings use the shared D-02 predicate;
 * personal agent runs are readable only by the researcher who launched them.
 * The response is a normalized view, not a second domain model.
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

  const search = new URL(request.url).searchParams;
  const type = search.get("type");
  const id = (search.get("id") ?? "").trim();
  if (!isInspectorType(type) || id.length === 0 || id.length > 200) {
    return Response.json({ error: "Invalid inspector target" }, { status: 400 });
  }

  const viewerId = context.user.id;
  let result: InspectorResult | null = null;
  switch (type) {
    case "PAPER":
      result = await inspectPaper(workspaceId, id, viewerId);
      break;
    case "TASK":
      result = await inspectTask(workspaceId, id, viewerId);
      break;
    case "PROJECT":
      result = await inspectProject(workspaceId, id);
      break;
    case "REPORT":
      result = await inspectReport(workspaceId, id, viewerId);
      break;
    case "FINDING":
      result = await inspectFinding(workspaceId, id, viewerId);
      break;
    case "WEBSITE":
      result = await inspectWebsite(workspaceId, id);
      break;
    case "AGENT_RUN":
      result = await inspectAgentRun(workspaceId, id, viewerId);
      break;
  }

  if (!result) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (
    result.type === "PAPER" ||
    result.type === "TASK" ||
    result.type === "REPORT" ||
    result.type === "FINDING" ||
    result.type === "WEBSITE"
  ) {
    const pathNode = await prisma.journeyPathNode.findFirst({
      where: {
        workspaceId,
        entityType: result.type,
        entityId: result.id,
        path: { archivedAt: null }
      },
      orderBy: { updatedAt: "desc" },
      select: { path: { select: { journeyId: true, name: true } } }
    });
    if (pathNode) {
      result = {
        ...result,
        relations: [
          ...result.relations,
          {
            key: "journey",
            total: 1,
            items: [
              {
                type: "TOPIC",
                id: `${pathNode.path.journeyId}:${result.id}`,
                title: pathNode.path.name,
                meta: "Journey",
                href: `/w/${encodeURIComponent(workspaceId)}/journey?journeyId=${encodeURIComponent(pathNode.path.journeyId)}&entityType=${result.type}&entityId=${encodeURIComponent(result.id)}`
              }
            ]
          }
        ]
      };
    }
  }
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

function textField(key: string, value: string | null | undefined): InspectorField {
  return { key, value: value ?? null };
}

function dateField(key: string, value: Date | null | undefined): InspectorField {
  return { key, value: value ? value.toISOString() : null, format: "date" };
}

function numberField(key: string, value: number | null | undefined): InspectorField {
  return { key, value: typeof value === "number" ? value : null, format: "number" };
}

function timeField(key: string, seconds: number | null | undefined): InspectorField {
  return { key, value: seconds && seconds > 0 ? seconds : 0, format: "duration" };
}

async function inspectPaper(
  workspaceId: string,
  paperId: string,
  viewerId: string
): Promise<InspectorResult | null> {
  const row = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: {
      paperId: true,
      createdAt: true,
      updatedAt: true,
      libraryResource: { select: { accessScope: true, ownerId: true } },
      paper: {
        select: {
          title: true,
          abstract: true,
          authors: true,
          source: true,
          doi: true,
          publishedAt: true
        }
      }
    }
  });
  if (!row) return null;
  if (row.libraryResource?.accessScope === "PRIVATE" && row.libraryResource.ownerId !== viewerId) {
    return null;
  }

  const [topicLinks, file, findings, reports, deliverables, sessions] = await Promise.all([
    prisma.workspacePaperTopic.findMany({
      where: { workspaceId, paperId },
      select: { topic: { select: { id: true, name: true } } },
      take: 8
    }),
    prisma.paperFile.findFirst({
      where: { paperId, ownerWorkspaceId: workspaceId },
      select: { status: true },
      orderBy: { createdAt: "desc" }
    }),
    prisma.researchFinding.findMany({
      where: {
        workspaceId,
        paperId,
        archivedAt: null,
        ...visibleResearchOutputWhere(viewerId)
      },
      select: { id: true, statement: true, status: true },
      orderBy: { updatedAt: "desc" },
      take: 5
    }),
    prisma.readingReport.findMany({
      where: {
        workspaceId,
        paperId,
        archivedAt: null,
        ...visibleResearchOutputWhere(viewerId)
      },
      select: { id: true, title: true, status: true },
      orderBy: { updatedAt: "desc" },
      take: 5
    }),
    prisma.taskDeliverable.findMany({
      where: { workspaceId, paperId, status: "ACTIVE" },
      select: { task: { select: { id: true, title: true, status: true } } },
      take: 5
    }),
    prisma.activitySessionContext.findMany({
      where: {
        workspaceId,
        contextType: "PAPER",
        contextId: paperId,
        session: { deletedAt: null }
      },
      select: { session: { select: { accumulatedSeconds: true } } },
      take: 100
    })
  ]);

  const authors = Array.isArray(row.paper.authors)
    ? row.paper.authors.filter((value): value is string => typeof value === "string")
    : [];
  const topics = topicLinks.map((link) => link.topic);
  const seconds = sessions.reduce((sum, item) => sum + item.session.accumulatedSeconds, 0);

  return {
    type: "PAPER",
    id: paperId,
    eyebrow: "PAPER",
    title: row.paper.title,
    subtitle: [authors.slice(0, 3).join(", "), row.paper.publishedAt?.getUTCFullYear()]
      .filter(Boolean)
      .join(" · ") || null,
    description: row.paper.abstract?.slice(0, 1200) ?? null,
    href: `/papers/${encodeURIComponent(paperId)}?from=library`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      textField("authors", authors.length > 0 ? authors.join(", ") : null),
      textField("source", row.paper.source),
      textField("doi", row.paper.doi),
      dateField("published", row.paper.publishedAt),
      { key: "processing", value: file?.status ?? null, format: "paperStatus" },
      textField(
        "topics",
        topics.length > 0 ? topics.map((topic) => topic.name).join(" · ") : null
      ),
      { key: "access", value: row.libraryResource?.accessScope ?? null, format: "visibility" },
      dateField("added", row.createdAt),
      timeField("timeTracked", seconds)
    ],
    relations: [
      {
        key: "topics",
        total: topics.length,
        items: topics.map((topic) => ({
          type: "TOPIC",
          id: topic.id,
          title: topic.name,
          href: `/topics?topic=${encodeURIComponent(topic.id)}`
        }))
      },
      {
        key: "tasks",
        total: deliverables.length,
        items: deliverables.map((item) => ({
          type: "TASK",
          id: item.task.id,
          title: item.task.title,
          meta: item.task.status,
          href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(item.task.id)}`
        }))
      },
      {
        key: "findings",
        total: findings.length,
        items: findings.map((finding) => ({
          type: "FINDING",
          id: finding.id,
          title: finding.statement,
          meta: finding.status,
          href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
        }))
      },
      {
        key: "reports",
        total: reports.length,
        items: reports.map((report) => ({
          type: "REPORT",
          id: report.id,
          title: report.title,
          meta: report.status,
          href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
        }))
      }
    ]
  };
}

async function inspectTask(
  workspaceId: string,
  taskId: string,
  _viewerId: string
): Promise<InspectorResult | null> {
  const row = await prisma.researchTask.findUnique({
    where: { workspaceId_id: { workspaceId, id: taskId } },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      priority: true,
      dueAt: true,
      completedAt: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true,
      project: { select: { id: true, name: true, archived: true } },
      createdByNameSnapshot: true,
      assignments: {
        where: { removedAt: null },
        select: { assigneeNameSnapshot: true },
        take: 1
      },
      deliverables: {
        where: { status: "ACTIVE" },
        select: {
          id: true,
          kind: true,
          paper: { select: { paper: { select: { title: true } } } },
          topic: { select: { name: true } },
          task: { select: { id: true, title: true } }
        },
        take: 6
      },
      dependencies: {
        select: { dependsOnTask: { select: { id: true, title: true, status: true } } },
        take: 6
      },
      dependents: {
        select: { task: { select: { id: true, title: true, status: true } } },
        take: 6
      },
      _count: { select: { deliverables: true, dependencies: true, dependents: true } }
    }
  });
  if (!row) return null;

  const sessionTotal = await prisma.activitySession.aggregate({
    where: { workspaceId, taskId, deletedAt: null },
    _sum: { accumulatedSeconds: true }
  });

  const deliverableItems = row.deliverables.map((item) => ({
    type: "TASK" as const,
    id: item.task.id,
    title:
      item.paper?.paper.title ??
      item.topic?.name ??
      (item.kind === "TEXT" ? "Text deliverable" : item.kind.toLowerCase()),
    meta: item.kind,
    href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(item.task.id)}`
  }));

  return {
    type: "TASK",
    id: taskId,
    eyebrow: "TASK",
    title: row.title,
    subtitle: row.project ? row.project.name : null,
    description: row.description,
    href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(taskId)}`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      { key: "status", value: row.status, format: "taskStatus" },
      { key: "priority", value: row.priority, format: "taskPriority" },
      textField("assignee", row.assignments[0]?.assigneeNameSnapshot ?? null),
      textField("createdBy", row.createdByNameSnapshot),
      dateField("due", row.dueAt),
      dateField("completed", row.completedAt),
      numberField("deliverables", row._count.deliverables),
      numberField("dependencies", row._count.dependencies),
      numberField("dependents", row._count.dependents),
      timeField("timeTracked", sessionTotal._sum.accumulatedSeconds),
      dateField("created", row.createdAt)
    ],
    relations: [
      ...(row.project
        ? [
            {
              key: "project",
              total: 1,
              items: [
                {
                  type: "PROJECT" as const,
                  id: row.project.id,
                  title: row.project.name,
                  meta: row.project.archived ? "ARCHIVED" : undefined,
                  href: `/w/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(row.project.id)}`
                }
              ]
            }
          ]
        : []),
      { key: "deliverables", total: row._count.deliverables, items: deliverableItems },
      {
        key: "blockedBy",
        total: row._count.dependencies,
        items: row.dependencies.map((item) => ({
          type: "TASK" as const,
          id: item.dependsOnTask.id,
          title: item.dependsOnTask.title,
          meta: item.dependsOnTask.status,
          href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(item.dependsOnTask.id)}`
        }))
      },
      {
        key: "blocks",
        total: row._count.dependents,
        items: row.dependents.map((item) => ({
          type: "TASK" as const,
          id: item.task.id,
          title: item.task.title,
          meta: item.task.status,
          href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(item.task.id)}`
        }))
      }
    ].filter((group) => group.items.length > 0) as InspectorRelationGroup[]
  };
}

async function inspectProject(
  workspaceId: string,
  projectId: string
): Promise<InspectorResult | null> {
  const row = await prisma.project.findUnique({
    where: { workspaceId_id: { workspaceId, id: projectId } },
    select: {
      id: true,
      name: true,
      description: true,
      archived: true,
      createdAt: true,
      updatedAt: true,
      leadNameSnapshot: true,
      createdBy: { select: { name: true, email: true } },
      _count: {
        select: {
          workspacePapers: true,
          tasks: true,
          activitySessions: true,
          libraryResourceRefs: true
        }
      }
    }
  });
  if (!row) return null;

  const [tasks, papers, completedTasks] = await Promise.all([
    prisma.researchTask.findMany({
      where: { workspaceId, projectId, archivedAt: null },
      select: { id: true, title: true, status: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 6
    }),
    prisma.workspacePaper.findMany({
      where: { workspaceId, projectId },
      select: { paperId: true, paper: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: 6
    }),
    prisma.researchTask.count({ where: { workspaceId, projectId, status: "DONE" } })
  ]);

  return {
    type: "PROJECT",
    id: projectId,
    eyebrow: "PROJECT",
    title: row.name,
    subtitle: row.archived ? "ARCHIVED" : null,
    description: row.description,
    href: `/w/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      textField("lead", row.leadNameSnapshot ?? row.createdBy?.name ?? row.createdBy?.email ?? null),
      numberField("tasks", row._count.tasks),
      numberField("completedTasks", completedTasks),
      numberField("papers", row._count.workspacePapers),
      numberField("resources", row._count.libraryResourceRefs),
      numberField("sessions", row._count.activitySessions),
      dateField("created", row.createdAt)
    ],
    relations: [
      {
        key: "tasks",
        total: row._count.tasks,
        items: tasks.map((task) => ({
          type: "TASK" as const,
          id: task.id,
          title: task.title,
          meta: task.status,
          href: `/w/${encodeURIComponent(workspaceId)}/work/tasks?task=${encodeURIComponent(task.id)}`
        }))
      },
      {
        key: "papers",
        total: row._count.workspacePapers,
        items: papers.map((paper) => ({
          type: "PAPER" as const,
          id: paper.paperId,
          title: paper.paper.title,
          href: `/papers/${encodeURIComponent(paper.paperId)}?from=library`
        }))
      }
    ].filter((group) => group.items.length > 0)
  };
}

async function inspectReport(
  workspaceId: string,
  reportId: string,
  viewerId: string
): Promise<InspectorResult | null> {
  const row = await prisma.readingReport.findFirst({
    where: {
      id: reportId,
      workspaceId,
      ...visibleResearchOutputWhere(viewerId)
    },
    select: {
      id: true,
      title: true,
      body: true,
      status: true,
      visibility: true,
      authorNameSnapshot: true,
      publishedAt: true,
      updatedAt: true,
      createdAt: true,
      paper: { select: { paperId: true, paper: { select: { title: true } } } },
      findings: {
        where: { archivedAt: null, ...visibleResearchOutputWhere(viewerId) },
        select: { id: true, statement: true, status: true },
        take: 5
      },
      _count: { select: { findings: true } }
    }
  });
  if (!row) return null;

  return {
    type: "REPORT",
    id: reportId,
    eyebrow: "REPORT",
    title: row.title,
    subtitle: row.paper?.paper.title ?? null,
    description: row.body.slice(0, 1600) || null,
    href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      { key: "status", value: row.status, format: "outputStatus" },
      textField("author", row.authorNameSnapshot),
      { key: "visibility", value: row.visibility, format: "visibility" },
      numberField("findings", row._count.findings),
      dateField("published", row.publishedAt),
      dateField("created", row.createdAt)
    ],
    relations: [
      ...(row.paper
        ? [
            {
              key: "paper",
              total: 1,
              items: [
                {
                  type: "PAPER" as const,
                  id: row.paper.paperId,
                  title: row.paper.paper.title,
                  href: `/papers/${encodeURIComponent(row.paper.paperId)}?from=library`
                }
              ]
            }
          ]
        : []),
      {
        key: "findings",
        total: row._count.findings,
        items: row.findings.map((finding) => ({
          type: "FINDING" as const,
          id: finding.id,
          title: finding.statement,
          meta: finding.status,
          href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
        }))
      }
    ].filter((group) => group.items.length > 0) as InspectorRelationGroup[]
  };
}

async function inspectFinding(
  workspaceId: string,
  findingId: string,
  viewerId: string
): Promise<InspectorResult | null> {
  const row = await prisma.researchFinding.findFirst({
    where: {
      id: findingId,
      workspaceId,
      ...visibleResearchOutputWhere(viewerId)
    },
    select: {
      id: true,
      statement: true,
      detail: true,
      status: true,
      provenance: true,
      claimKind: true,
      confidence: true,
      visibility: true,
      authorNameSnapshot: true,
      publishedAt: true,
      updatedAt: true,
      createdAt: true,
      paper: { select: { paperId: true, paper: { select: { title: true } } } },
      report: {
        select: { id: true, title: true, visibility: true, authorId: true }
      },
      relationsFrom: {
        select: {
          kind: true,
          toFinding: {
            select: {
              id: true,
              statement: true,
              status: true,
              visibility: true,
              authorId: true
            }
          }
        },
        take: 8
      }
    }
  });
  if (!row) return null;

  const visibleRelated = row.relationsFrom.filter(
    (relation) =>
      relation.toFinding.visibility === "WORKSPACE" ||
      relation.toFinding.authorId === viewerId
  );

  return {
    type: "FINDING",
    id: findingId,
    eyebrow: "FINDING",
    title: row.statement,
    subtitle: row.report?.title ?? row.paper?.paper.title ?? null,
    description: row.detail,
    href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      { key: "status", value: row.status, format: "outputStatus" },
      { key: "provenance", value: row.provenance, format: "provenance" },
      { key: "claimKind", value: row.claimKind, format: "claimKind" },
      textField("author", row.authorNameSnapshot),
      { key: "visibility", value: row.visibility, format: "visibility" },
      {
        key: "confidence",
        value: typeof row.confidence === "number" ? Math.round(row.confidence * 100) : null,
        format: "percent"
      },
      dateField("published", row.publishedAt),
      dateField("created", row.createdAt)
    ],
    relations: [
      ...(row.paper
        ? [
            {
              key: "paper",
              total: 1,
              items: [
                {
                  type: "PAPER" as const,
                  id: row.paper.paperId,
                  title: row.paper.paper.title,
                  href: `/papers/${encodeURIComponent(row.paper.paperId)}?from=library`
                }
              ]
            }
          ]
        : []),
      ...(row.report
        ? [
            {
              key: "report",
              total: 1,
              items: [
                {
                  type: "REPORT" as const,
                  id: row.report.id,
                  title: row.report.title,
                  href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
                }
              ]
            }
          ]
        : []),
      {
        key: "relatedFindings",
        total: visibleRelated.length,
        items: visibleRelated.map((relation) => ({
          type: "FINDING" as const,
          id: relation.toFinding.id,
          title: relation.toFinding.statement,
          meta: relation.kind,
          href: `/reports?workspaceId=${encodeURIComponent(workspaceId)}`
        }))
      }
    ].filter((group) => group.items.length > 0) as InspectorRelationGroup[]
  };
}

async function inspectWebsite(workspaceId: string, websiteId: string): Promise<InspectorResult | null> {
  const row = await prisma.websiteResource.findFirst({
    where: { id: websiteId, workspaceId },
    select: {
      id: true,
      title: true,
      description: true,
      domain: true,
      normalizedUrl: true,
      resourceType: true,
      extractionStatus: true,
      accessStatus: true,
      currentVersion: true,
      author: true,
      publishedAt: true,
      language: true,
      lastFetchedAt: true,
      createdByNameSnapshot: true,
      updatedAt: true,
      _count: { select: { snapshots: true, annotations: true } }
    }
  });
  if (!row) return null;
  return {
    type: "WEBSITE",
    id: row.id,
    eyebrow: "WEBSITE",
    title: row.title,
    subtitle: `${row.domain} · ${row.resourceType}`,
    description: row.description,
    href: `/w/${encodeURIComponent(workspaceId)}/websites/${encodeURIComponent(row.id)}`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      textField("source", row.domain),
      textField("authors", row.author),
      dateField("published", row.publishedAt),
      textField("language", row.language),
      textField("access", row.accessStatus),
      textField("version", String(row.currentVersion)),
      dateField("fetched", row.lastFetchedAt),
      textField("createdBy", row.createdByNameSnapshot),
      numberField("snapshots", row._count.snapshots),
      numberField("annotations", row._count.annotations)
    ],
    relations: []
  };
}

async function inspectAgentRun(
  workspaceId: string,
  runId: string,
  viewerId: string
): Promise<InspectorResult | null> {
  const row = await prisma.agentRun.findFirst({
    where: { id: runId, workspaceId, runAsUserId: viewerId },
    select: {
      id: true,
      status: true,
      attempt: true,
      startedAt: true,
      finishedAt: true,
      createdAt: true,
      updatedAt: true,
      errorCode: true,
      errorMessage: true,
      agent: { select: { name: true } },
      _count: { select: { steps: true, toolCalls: true, approvals: true, evidence: true } },
      steps: {
        select: { id: true, seq: true, kind: true, status: true, title: true, latencyMs: true },
        orderBy: { seq: "desc" },
        take: 5
      },
      approvals: {
        select: { id: true, status: true, expiresAt: true },
        orderBy: { createdAt: "desc" },
        take: 5
      }
    }
  });
  if (!row) return null;

  return {
    type: "AGENT_RUN",
    id: runId,
    eyebrow: "AGENT_RUN",
    title: row.agent.name,
    subtitle: row.status,
    description: row.errorMessage,
    href: `/w/${encodeURIComponent(workspaceId)}/agent`,
    updatedAt: row.updatedAt.toISOString(),
    fields: [
      { key: "runStatus", value: row.status, format: "agentRunStatus" },
      numberField("attempt", row.attempt),
      dateField("started", row.startedAt),
      dateField("finished", row.finishedAt),
      numberField("steps", row._count.steps),
      numberField("toolCalls", row._count.toolCalls),
      numberField("approvals", row._count.approvals),
      numberField("evidence", row._count.evidence),
      textField("error", row.errorCode)
    ],
    relations: [
      {
        key: "steps",
        total: row._count.steps,
        items: row.steps.map((step) => ({
          type: "AGENT_RUN" as const,
          id: runId,
          title: step.title ?? `${step.kind} step ${step.seq}`,
          meta: step.status,
          href: `/w/${encodeURIComponent(workspaceId)}/agent`
        }))
      },
      {
        key: "approvals",
        total: row._count.approvals,
        items: row.approvals.map((approval) => ({
          type: "AGENT_RUN" as const,
          id: runId,
          title: approval.status,
          meta: approval.expiresAt.toISOString(),
          href: `/w/${encodeURIComponent(workspaceId)}/agent`
        }))
      }
    ].filter((group) => group.items.length > 0)
  };
}

export const GET = withApiCorrelation(GETHandler);
