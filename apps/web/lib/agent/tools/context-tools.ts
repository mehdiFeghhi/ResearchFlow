/**
 * M9-B — Topic / Project / ResearchTask / Library read tools.
 *
 * These reuse the existing read services and role matrix. Project membership is
 * Workspace membership; Project Lead is a responsibility label, not an
 * authorization grant. Private Library resources are visible only to their
 * owner.
 */
import { z } from "zod";
import { listReadableLibraryPaperIds, libraryResourceReadScopeWhere } from "../../library-access";
import { getProjectOverview, listProjects } from "../../projects";
import { getResearchTask, listResearchTasks } from "../../research-tasks";
import {
  getTopic,
  getTopicHierarchy,
  listPapersForTopic,
  listTopicRelations,
  listTopics
} from "../../topic-service";
import type { AgentToolManifest, ToolExecutionContext } from "./types";

const topicIdSchema = z.object({ topicId: z.string().trim().min(1).max(200) }).strict();
const projectIdSchema = z.object({ projectId: z.string().trim().min(1).max(200) }).strict();
const taskIdSchema = z.object({ taskId: z.string().trim().min(1).max(200) }).strict();

const listTopicsSchema = z
  .object({
    includeArchived: z.boolean().optional(),
    parentId: z.string().trim().min(1).max(200).optional(),
    limit: z.number().int().min(1).max(100).optional()
  })
  .strict();

const getTopicSchema = z
  .object({
    topicId: z.string().trim().min(1).max(200),
    includeGraph: z.boolean().optional()
  })
  .strict();

const listProjectsSchema = z
  .object({
    includeArchived: z.boolean().optional(),
    query: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(25).optional()
  })
  .strict();

const listTasksSchema = z
  .object({
    projectId: z.string().trim().min(1).max(200).optional(),
    status: z.enum(["TODO", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"]).optional(),
    limit: z.number().int().min(1).max(25).optional()
  })
  .strict();

const listLibrarySchema = z
  .object({
    query: z.string().trim().max(200).optional(),
    category: z.enum(["PAPER", "BOOK", "TECHNICAL_REPORT", "DATASET", "DOCUMENTATION", "OTHER"]).optional(),
    state: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
    limit: z.number().int().min(1).max(25).optional()
  })
  .strict();

function topicSummary(topic: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  depth: number;
  parentId: string | null;
  archivedAt: Date | null;
}) {
  return {
    topicId: topic.id,
    name: topic.name,
    slug: topic.slug,
    description: topic.description,
    depth: topic.depth,
    parentId: topic.parentId,
    archived: topic.archivedAt !== null
  };
}

function taskSummary(task: {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueAt: string | null;
  project: { id: string; name: string } | null;
  assignee: { id: string | null; name: string } | null;
  deliverableTotal: number;
  overdue: boolean;
  archivedAt: string | null;
}) {
  return {
    taskId: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    dueAt: task.dueAt,
    project: task.project,
    assignee: task.assignee,
    deliverableTotal: task.deliverableTotal,
    overdue: task.overdue,
    archived: task.archivedAt !== null
  };
}

export const contextTools: Record<string, AgentToolManifest> = {
  "research.list_topics": {
    name: "research.list_topics",
    version: "1.0.0",
    description:
      "List authorized Workspace Topics with names, descriptions, depth and hierarchy parent. Read-only; archived topics are hidden unless requested.",
    inputSchema: listTopicsSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 32_768,
    activityLabel: "Exploring topics",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof listTopicsSchema>;
      const topics = await listTopics(context.db, {
        workspaceId: context.workspaceId,
        ...(args.includeArchived !== undefined ? { includeArchived: args.includeArchived } : {}),
        ...(args.parentId ? { parentId: args.parentId } : {})
      });
      const bounded = topics.slice(0, args.limit ?? 100);
      return {
        count: bounded.length,
        truncated: topics.length > bounded.length,
        topics: bounded.map(topicSummary)
      };
    }
  },

  "research.get_topic": {
    name: "research.get_topic",
    version: "1.0.0",
    description:
      "Read one Workspace Topic: description, hierarchy (parent/ancestors/children), semantic relations and a bounded list of related readable Papers. Read-only.",
    inputSchema: getTopicSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 40_000,
    activityLabel: "Reading topic context",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof getTopicSchema>;
      const topic = await getTopic(context.db, {
        workspaceId: context.workspaceId,
        topicId: args.topicId
      }).catch(() => null);
      if (!topic) return { found: false, message: "topic_not_found" };
      const hierarchy = await getTopicHierarchy(context.db, {
        workspaceId: context.workspaceId,
        topicId: args.topicId
      }).catch(() => null);
      const relations = await listTopicRelations(context.db, {
        workspaceId: context.workspaceId,
        topicId: args.topicId,
        direction: "both",
        limit: 50
      });
      const readable = new Set(await listReadableLibraryPaperIds(context.userId, context.workspaceId, context.db));
      const papers = (await listPapersForTopic(context.db, {
        workspaceId: context.workspaceId,
        topicId: args.topicId
      }))
        .filter((paper) => readable.has(paper.paperId))
        .slice(0, 20);

      return {
        found: true,
        topic: topicSummary(topic),
        hierarchy: hierarchy
          ? {
              parent: hierarchy.parent ? topicSummary(hierarchy.parent) : null,
              ancestors: hierarchy.ancestors.map(topicSummary),
              children: hierarchy.children.map(topicSummary)
            }
          : null,
        relations: args.includeGraph === false
          ? []
          : relations.slice(0, 30).map((relation) => ({
              relationId: relation.id,
              type: relation.type,
              sourceTopicId: relation.sourceTopicId,
              targetTopicId: relation.targetTopicId
            })),
        papers: papers.map((paper) => ({
          paperId: paper.paperId,
          title: paper.title,
          source: paper.source,
          tags: paper.tags.slice(0, 10)
        })),
        paperCount: papers.length
      };
    }
  },

  "research.list_projects": {
    name: "research.list_projects",
    version: "1.0.0",
    description:
      "List authorized Workspace Projects with name, description and task counts. Any active Workspace member may read Projects. Read-only.",
    inputSchema: listProjectsSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 32_768,
    activityLabel: "Inspecting projects",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof listProjectsSchema>;
      const all = await listProjects(context.db, {
        workspaceId: context.workspaceId,
        viewerId: context.userId,
        role: context.userRole,
        includeArchived: args.includeArchived ?? false
      });
      const query = args.query?.toLowerCase();
      const filtered = query
        ? all.filter(
            (project) =>
              project.name.toLowerCase().includes(query) ||
              (project.description ?? "").toLowerCase().includes(query)
          )
        : all;
      const limit = args.limit ?? 25;
      const bounded = filtered.slice(0, limit);
      return {
        count: bounded.length,
        truncated: filtered.length > bounded.length,
        projects: bounded.map((project) => ({
          projectId: project.id,
          name: project.name,
          description: project.description,
          archived: project.archived,
          lead: project.lead,
          paperCount: project.paperCount,
          taskCounts: project.taskCounts
        }))
      };
    }
  },

  "research.get_project_context": {
    name: "research.get_project_context",
    version: "1.0.0",
    description:
      "Read one authorized Project: description, lead, task counts and a bounded list of its ResearchTasks. Project Lead is metadata, not an extra permission. Read-only.",
    inputSchema: projectIdSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 40_000,
    activityLabel: "Reading project context",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof projectIdSchema>;
      let project;
      try {
        project = await getProjectOverview(context.db, {
          workspaceId: context.workspaceId,
          projectId: args.projectId,
          viewerId: context.userId,
          role: context.userRole,
          writable: false
        });
      } catch {
        return { found: false, message: "project_not_found" };
      }
      const tasks = await listResearchTasks(
        {
          workspaceId: context.workspaceId,
          projectId: args.projectId,
          includeArchived: false,
          limit: 15,
          viewerId: context.userId
        },
        context.db
      );
      return {
        found: true,
        project: {
          projectId: project.id,
          name: project.name,
          description: project.description,
          archived: project.archived,
          lead: project.lead,
          paperCount: project.paperCount,
          taskCounts: project.taskCounts,
          createdAt: project.createdAt
        },
        tasks: tasks.items.map(taskSummary),
        taskTotal: tasks.items.length
      };
    }
  },

  "research.list_research_tasks": {
    name: "research.list_research_tasks",
    version: "1.0.0",
    description:
      "List authorized ResearchTasks, optionally restricted to a Project or status. Every active Workspace member may read tasks. Read-only.",
    inputSchema: listTasksSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 40_000,
    activityLabel: "Inspecting research tasks",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof listTasksSchema>;
      const page = await listResearchTasks(
        {
          workspaceId: context.workspaceId,
          includeArchived: false,
          limit: args.limit ?? 20,
          viewerId: context.userId,
          ...(args.projectId ? { projectId: args.projectId } : {}),
          ...(args.status ? { status: args.status } : {})
        },
        context.db
      );
      return {
        count: page.items.length,
        nextCursor: page.nextCursor,
        tasks: page.items.map(taskSummary)
      };
    }
  },

  "research.get_task_context": {
    name: "research.get_task_context",
    version: "1.0.0",
    description:
      "Read one authorized ResearchTask: status, priority, assignee, dependencies and deliverables. Read-only.",
    inputSchema: taskIdSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 40_000,
    activityLabel: "Reading task context",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof taskIdSchema>;
      let task;
      try {
        task = await getResearchTask(
          { workspaceId: context.workspaceId, taskId: args.taskId, includeArchived: true },
          context.db
        );
      } catch {
        return { found: false, message: "task_not_found" };
      }
      return {
        found: true,
        task: {
          ...taskSummary(task),
          description: task.description,
          createdBy: task.createdBy,
          blockedBy: task.blockedBy.slice(0, 10),
          blocks: task.blocks.slice(0, 10),
          deliverables: task.deliverables.slice(0, 20).map((deliverable) => ({
            deliverableId: deliverable.id,
            kind: deliverable.kind,
            status: deliverable.status,
            paper: deliverable.paper,
            topic: deliverable.topic,
            text: deliverable.text,
            submittedBy: deliverable.submittedBy,
            submittedAt: deliverable.submittedAt
          })),
          deliverableTotal: task.deliverableTotal,
          completedAt: task.completedAt,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt
        }
      };
    }
  },

  "research.list_library": {
    name: "research.list_library",
    version: "1.0.0",
    description:
      "List authorized Library resources (papers and their catalog metadata, access scope and state). PRIVATE resources are visible only to their owner. Read-only.",
    inputSchema: listLibrarySchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 10_000,
    maxResultBytes: 32_768,
    activityLabel: "Inspecting the library",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as z.infer<typeof listLibrarySchema>;
      const rows = await context.db.libraryResource.findMany({
        where: {
          workspaceId: context.workspaceId,
          ...(args.state ? { state: args.state } : { state: "ACTIVE" }),
          ...(args.category ? { category: args.category } : {}),
          ...(args.query ? { title: { contains: args.query, mode: "insensitive" } } : {}),
          AND: [libraryResourceReadScopeWhere(context.userId)]
        },
        select: {
          id: true,
          paperId: true,
          title: true,
          description: true,
          category: true,
          accessScope: true,
          state: true,
          ownerNameSnapshot: true,
          updatedAt: true
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: args.limit ?? 20
      });
      return {
        count: rows.length,
        resources: rows.map((row) => ({
          resourceId: row.id,
          paperId: row.paperId,
          title: row.title,
          description: row.description ? row.description.slice(0, 500) : null,
          category: row.category,
          accessScope: row.accessScope,
          state: row.state,
          ownerName: row.ownerNameSnapshot,
          updatedAt: row.updatedAt.toISOString()
        }))
      };
    }
  }
};
