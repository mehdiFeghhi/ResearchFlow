/**
 * M9-D — canonical, authorization-checked research action tools.
 *
 * Low-risk tools execute through the canonical domain services under the
 * policy table. Sensitive tools are never executed by the Tool Gateway: the
 * gateway stages an `AgentApproval`, and `actions/approvals.ts` revalidates and
 * invokes the same handler only after the user approves the exact payload.
 */
import { z } from "zod";
import {
  canTransitionResearchTaskAsActor,
  canEditResearchTask,
  canTransitionResearchTask
} from "@paper-viewer/core/research-tasks";
import { canAssignTasks } from "@paper-viewer/core/permissions";
import type { ResearchTaskStatusValue } from "@paper-viewer/core/research-tasks";
import {
  createResearchTask,
  findResearchTaskForWrite,
  transitionResearchTask,
  updateResearchTask,
  assignResearchTask
} from "../../research-tasks";
import {
  createReadingReport,
  createResearchFinding,
  getReadingReport,
  getResearchFinding,
  publishReadingReport,
  publishResearchFinding,
  ResearchOutputError,
  updateReadingReport,
  updateResearchFinding
} from "../../research-outputs";
import { createDiscussion, DiscussionError } from "../../discussions";
import { recordAgentWork } from "../../activity/service";
import { ActivityError } from "../../activity/types";
import { AgentError } from "../errors";
import {
  assertCitationIntegrity,
  executeArtifactAction,
  resolveEvidenceCitations,
  serializeCitationSnapshots,
  type AgentCitationSnapshot
} from "../actions/artifacts";
import type { AgentToolManifest, ToolExecutionContext } from "./types";

const evidenceHandlesSchema = z
  .array(z.string().trim().regex(/^E[0-9]{1,4}$/))
  .max(12)
  .optional();

const claimKindSchema = z.enum(["EVIDENCE", "INTERPRETATION", "HYPOTHESIS", "UNVERIFIED"]);

function agentErrorFrom(error: unknown): AgentError {
  if (error instanceof AgentError) return error;
  if (error instanceof ResearchOutputError) {
    return new AgentError(
      error.status === 403
        ? "FORBIDDEN"
        : error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : "INVALID_ARGUMENT",
      error.message
    );
  }
  if (error instanceof DiscussionError) {
    return new AgentError(
      error.status === 403
        ? "FORBIDDEN"
        : error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : "INVALID_ARGUMENT",
      error.message
    );
  }
  if (error instanceof ActivityError) {
    return new AgentError(
      error.status === 403
        ? "FORBIDDEN"
        : error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : "INVALID_ARGUMENT",
      error.message
    );
  }
  if (error && typeof error === "object") {
    const status = (error as { status?: unknown }).status;
    const message = (error as { message?: unknown }).message;
    if (typeof status === "number" && typeof message === "string") {
      return new AgentError(
        status === 403
          ? "FORBIDDEN"
          : status === 404
            ? "NOT_FOUND"
            : status === 409
              ? "CONFLICT"
              : status === 400 || status === 422
                ? "INVALID_ARGUMENT"
                : "UNAVAILABLE",
        message.slice(0, 300)
      );
    }
  }
  return new AgentError("UNAVAILABLE", "The action could not be completed");
}

async function withDomainErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw agentErrorFrom(error);
  }
}

function artifactResult<T extends Record<string, unknown>>(input: {
  result: T;
  artifactId: string;
  replayed: boolean;
}): Record<string, unknown> {
  return { executed: true, artifactId: input.artifactId, replayed: input.replayed, ...input.result };
}

async function assertAgentOwnedDraft(
  context: ToolExecutionContext,
  canonicalType: string,
  canonicalId: string
): Promise<void> {
  const artifact = await context.db.agentArtifact.findFirst({
    where: {
      canonicalType,
      canonicalId,
      run: {
        runAsUserId: context.userId,
        workspaceId: context.workspaceId
      }
    },
    select: { id: true }
  });
  if (!artifact) {
    throw new AgentError("FORBIDDEN", "The Agent may only update drafts it created for you");
  }
}

function mergeCitations(
  existing: unknown,
  added: readonly AgentCitationSnapshot[]
): AgentCitationSnapshot[] {
  const rows = Array.isArray(existing) ? (existing as AgentCitationSnapshot[]) : [];
  const byChunk = new Map(rows.map((row) => [row.chunkId, row] as const));
  for (const citation of added) byChunk.set(citation.chunkId, citation);
  return [...byChunk.values()].slice(0, 12);
}

async function resolveCitations(
  context: ToolExecutionContext,
  handles: readonly string[] | undefined
): Promise<AgentCitationSnapshot[]> {
  if (!handles || handles.length === 0) return [];
  return resolveEvidenceCitations({
    db: context.db,
    runId: context.run.id,
    workspaceId: context.workspaceId,
    userId: context.userId,
    handles
  });
}

export const actionTools: Record<string, AgentToolManifest> = {
  /* ----------------------------- Notes -------------------------------- */
  "research.create_note": {
    name: "research.create_note",
    version: "1.0.0",
    description:
      "Create a DRAFT research note (canonical ReadingReport) in this Workspace. Optionally anchor it to a readable paper or a canonical WebsiteResource (with immutable snapshot binding), and attach evidence handles retrieved in this run. No publication.",
    inputSchema: z
      .object({
        title: z.string().trim().min(1).max(300),
        body: z.string().max(50_000).optional(),
        paperId: z.string().trim().min(1).max(200).optional(),
        websiteId: z.string().trim().min(1).max(200).optional(),
        websiteSnapshotVersion: z.number().int().min(1).max(1_000_000).optional(),
        evidenceIds: evidenceHandlesSchema
      })
      .strict()
      .refine((value) => !(value.paperId && value.websiteId), {
        message: "Use either paperId or websiteId, not both"
      }) as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Creating a research note",
    async execute(context, raw) {
      const args = raw as {
        title: string;
        body?: string;
        paperId?: string;
        websiteId?: string;
        websiteSnapshotVersion?: number;
        evidenceIds?: string[];
      };
      const citations = await resolveCitations(context, args.evidenceIds);
      assertCitationIntegrity({ citations, paperId: args.paperId });
      let subjectSnapshotId: string | undefined;
      if (args.websiteId) {
        const website = await context.db.websiteResource.findFirst({
          where: { id: args.websiteId, workspaceId: context.workspaceId },
          select: { id: true }
        });
        if (!website) throw new AgentError("NOT_FOUND", "Website resource is not available in this Workspace");
        if (args.websiteSnapshotVersion !== undefined) {
          const snapshot = await context.db.websiteSnapshot.findFirst({
            where: { websiteId: args.websiteId, workspaceId: context.workspaceId, version: args.websiteSnapshotVersion },
            select: { id: true }
          });
          if (!snapshot) throw new AgentError("NOT_FOUND", "Requested website snapshot version was not found");
          subjectSnapshotId = snapshot.id;
        }
      }
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.create_note",
          args,
          kind: "research_note",
          execute: async () => {
            const report = await createReadingReport(
              {
                workspaceId: context.workspaceId,
                actor: { id: context.userId, name: null, role: context.userRole },
                title: args.title,
                ...(args.body !== undefined ? { body: args.body } : {}),
                ...(args.paperId ? { paperId: args.paperId } : {}),
                ...(args.websiteId
                  ? {
                      subjectType: "WEBSITE" as const,
                      subjectId: args.websiteId,
                      ...(subjectSnapshotId ? { subjectSnapshotId } : {})
                    }
                  : {}),
                visibility: "WORKSPACE",
                ...(citations.length > 0
                  ? { citations: serializeCitationSnapshots(citations)! }
                  : {})
              },
              context.db
            );
            return {
              result: {
                noteId: report.id,
                title: report.title,
                status: report.status,
                citationCount: citations.length,
                ...(report.subjectType === "WEBSITE"
                  ? {
                      subjectType: report.subjectType,
                      subjectId: report.subjectId,
                      subjectSnapshotId: report.subjectSnapshotId
                    }
                  : {}),
                canonicalType: "reading_report",
                canonicalId: report.id
              },
              canonicalType: "reading_report",
              canonicalId: report.id,
              citations
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.update_note": {
    name: "research.update_note",
    version: "1.0.0",
    description:
      "Update a DRAFT research note that this Agent created for you. Adds validated citations when evidence handles are supplied. Published notes cannot be edited.",
    inputSchema: z
      .object({
        noteId: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(300).optional(),
        body: z.string().max(50_000).optional(),
        evidenceIds: evidenceHandlesSchema
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Updating a research note",
    async execute(context, raw) {
      const args = raw as {
        noteId: string;
        title?: string;
        body?: string;
        evidenceIds?: string[];
      };
      await assertAgentOwnedDraft(context, "reading_report", args.noteId);
      if (args.title === undefined && args.body === undefined && !args.evidenceIds?.length) {
        throw new AgentError("INVALID_ARGUMENT", "No changes were supplied");
      }
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.update_note",
          args,
          kind: "research_note_update",
          execute: async () => {
            const existing = await getReadingReport(
              {
                workspaceId: context.workspaceId,
                viewerId: context.userId,
                reportId: args.noteId
              },
              context.db
            );
            if (existing.status !== "DRAFT") {
              throw new AgentError("CONFLICT", "Only DRAFT notes can be updated");
            }
            const citations = args.evidenceIds?.length
              ? await resolveCitations(context, args.evidenceIds)
              : [];
            const merged = mergeCitations(existing.citations, citations);
            assertCitationIntegrity({ citations: merged, paperId: existing.paper?.id ?? null });
            const report = await updateReadingReport(
              {
                workspaceId: context.workspaceId,
                reportId: args.noteId,
                actor: { id: context.userId, name: null, role: context.userRole },
                ...(args.title !== undefined ? { title: args.title } : {}),
                ...(args.body !== undefined ? { body: args.body } : {}),
                ...(citations.length > 0
                  ? { citations: serializeCitationSnapshots(merged)! }
                  : {})
              },
              context.db
            );
            return {
              result: {
                noteId: report.id,
                title: report.title,
                status: report.status,
                citationCount: merged.length,
                canonicalType: "reading_report",
                canonicalId: report.id
              },
              canonicalType: "reading_report",
              canonicalId: report.id,
              citations: merged
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  /* ---------------------------- Findings ------------------------------ */
  "research.create_finding": {
    name: "research.create_finding",
    version: "1.0.0",
    description:
      "Create a DRAFT finding with AI_ASSISTED provenance. claimKind must be EVIDENCE, INTERPRETATION, HYPOTHESIS or UNVERIFIED; EVIDENCE requires at least one validated evidence handle from this run.",
    inputSchema: z
      .object({
        statement: z.string().trim().min(1).max(2_000),
        detail: z.string().max(20_000).optional(),
        claimKind: claimKindSchema,
        paperId: z.string().trim().min(1).max(200).optional(),
        reportId: z.string().trim().min(1).max(200).optional(),
        evidenceIds: evidenceHandlesSchema,
        confidence: z.number().min(0).max(1).optional()
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Drafting a research finding",
    async execute(context, raw) {
      const args = raw as {
        statement: string;
        detail?: string;
        claimKind: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED";
        paperId?: string;
        reportId?: string;
        evidenceIds?: string[];
        confidence?: number;
      };
      const citations = await resolveCitations(context, args.evidenceIds);
      assertCitationIntegrity({
        claimKind: args.claimKind,
        citations,
        paperId: args.paperId ?? null
      });
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.create_finding",
          args,
          kind: "research_finding",
          execute: async () => {
            const finding = await createResearchFinding(
              {
                workspaceId: context.workspaceId,
                actor: { id: context.userId, name: null, role: context.userRole },
                statement: args.statement,
                ...(args.detail !== undefined ? { detail: args.detail } : {}),
                ...(args.paperId ? { paperId: args.paperId } : {}),
                ...(args.reportId ? { reportId: args.reportId } : {}),
                provenance: "AI_ASSISTED",
                claimKind: args.claimKind,
                ...(citations.length > 0
                  ? { citations: serializeCitationSnapshots(citations)! }
                  : {}),
                ...(args.confidence !== undefined ? { confidence: args.confidence } : {}),
                visibility: "WORKSPACE"
              },
              context.db
            );
            return {
              result: {
                findingId: finding.id,
                statement: finding.statement,
                claimKind: finding.claimKind,
                status: finding.status,
                citationCount: citations.length,
                canonicalType: "research_finding",
                canonicalId: finding.id
              },
              canonicalType: "research_finding",
              canonicalId: finding.id,
              citations
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.update_finding": {
    name: "research.update_finding",
    version: "1.0.0",
    description:
      "Update a DRAFT finding that this Agent created for you. Replaces citations when evidence handles are supplied; an EVIDENCE finding must always keep at least one validated citation.",
    inputSchema: z
      .object({
        findingId: z.string().trim().min(1).max(200),
        statement: z.string().trim().min(1).max(2_000).optional(),
        detail: z.string().max(20_000).nullable().optional(),
        claimKind: claimKindSchema.optional(),
        paperId: z.string().trim().min(1).max(200).nullable().optional(),
        reportId: z.string().trim().min(1).max(200).nullable().optional(),
        evidenceIds: evidenceHandlesSchema,
        confidence: z.number().min(0).max(1).nullable().optional()
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Updating a research finding",
    async execute(context, raw) {
      const args = raw as {
        findingId: string;
        statement?: string;
        detail?: string | null;
        claimKind?: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED";
        paperId?: string | null;
        reportId?: string | null;
        evidenceIds?: string[];
        confidence?: number | null;
      };
      await assertAgentOwnedDraft(context, "research_finding", args.findingId);
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.update_finding",
          args,
          kind: "research_finding_update",
          execute: async () => {
            const existing = await getResearchFinding(
              {
                workspaceId: context.workspaceId,
                viewerId: context.userId,
                findingId: args.findingId
              },
              context.db
            );
            if (existing.status !== "DRAFT") {
              throw new AgentError("CONFLICT", "Only DRAFT findings can be updated");
            }
            const citations = args.evidenceIds?.length
              ? await resolveCitations(context, args.evidenceIds)
              : [];
            const merged = args.evidenceIds?.length
              ? citations
              : Array.isArray(existing.citations)
                ? (existing.citations as unknown as AgentCitationSnapshot[])
                : [];
            const claimKind = args.claimKind ?? existing.claimKind ?? "UNVERIFIED";
            assertCitationIntegrity({
              claimKind,
              citations: merged,
              paperId: args.paperId === undefined ? existing.paper?.id ?? null : args.paperId
            });
            const finding = await updateResearchFinding(
              {
                workspaceId: context.workspaceId,
                findingId: args.findingId,
                actor: { id: context.userId, name: null, role: context.userRole },
                ...(args.statement !== undefined ? { statement: args.statement } : {}),
                ...(args.detail !== undefined ? { detail: args.detail } : {}),
                ...(args.claimKind !== undefined ? { claimKind: args.claimKind } : {}),
                ...(args.paperId !== undefined ? { paperId: args.paperId } : {}),
                ...(args.reportId !== undefined ? { reportId: args.reportId } : {}),
                ...(args.evidenceIds?.length ? { citations: serializeCitationSnapshots(merged)! } : {}),
                ...(args.confidence !== undefined ? { confidence: args.confidence } : {})
              },
              context.db
            );
            return {
              result: {
                findingId: finding.id,
                claimKind: finding.claimKind,
                status: finding.status,
                citationCount: merged.length,
                canonicalType: "research_finding",
                canonicalId: finding.id
              },
              canonicalType: "research_finding",
              canonicalId: finding.id,
              citations: merged
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  /* ----------------------------- Reports ------------------------------ */
  "research.create_report_draft": {
    name: "research.create_report_draft",
    version: "1.0.0",
    description:
      "Create a DRAFT research report (canonical ReadingReport) with optional validated citations. For website research, pass websiteId (and optional websiteSnapshotVersion) to bind the report to that canonical WebsiteResource and immutable snapshot; cite the returned snapshot id/version/hash in the body. Publication requires a separate explicit approval.",
    inputSchema: z
      .object({
        title: z.string().trim().min(1).max(300),
        body: z.string().max(50_000).optional(),
        paperId: z.string().trim().min(1).max(200).optional(),
        websiteId: z.string().trim().min(1).max(200).optional(),
        websiteSnapshotVersion: z.number().int().min(1).max(1_000_000).optional(),
        evidenceIds: evidenceHandlesSchema
      })
      .strict()
      .refine((value) => !(value.paperId && value.websiteId), {
        message: "Use either paperId or websiteId, not both"
      }) as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Drafting a research report",
    async execute(context, raw) {
      const args = raw as {
        title: string;
        body?: string;
        paperId?: string;
        websiteId?: string;
        websiteSnapshotVersion?: number;
        evidenceIds?: string[];
      };
      const citations = await resolveCitations(context, args.evidenceIds);
      assertCitationIntegrity({ citations, paperId: args.paperId });
      let subjectSnapshotId: string | undefined;
      if (args.websiteId) {
        const website = await context.db.websiteResource.findFirst({
          where: { id: args.websiteId, workspaceId: context.workspaceId },
          select: { id: true }
        });
        if (!website) {
          throw new AgentError("NOT_FOUND", "Website resource is not available in this Workspace");
        }
        if (args.websiteSnapshotVersion !== undefined) {
          const snapshot = await context.db.websiteSnapshot.findFirst({
            where: {
              websiteId: args.websiteId,
              workspaceId: context.workspaceId,
              version: args.websiteSnapshotVersion
            },
            select: { id: true }
          });
          if (!snapshot) {
            throw new AgentError("NOT_FOUND", "Requested website snapshot version was not found");
          }
          subjectSnapshotId = snapshot.id;
        }
      }
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.create_report_draft",
          args,
          kind: "research_report",
          execute: async () => {
            const report = await createReadingReport(
              {
                workspaceId: context.workspaceId,
                actor: { id: context.userId, name: null, role: context.userRole },
                title: args.title,
                ...(args.body !== undefined ? { body: args.body } : {}),
                ...(args.paperId ? { paperId: args.paperId } : {}),
                ...(args.websiteId
                  ? {
                      subjectType: "WEBSITE" as const,
                      subjectId: args.websiteId,
                      ...(subjectSnapshotId ? { subjectSnapshotId } : {})
                    }
                  : {}),
                visibility: "WORKSPACE",
                ...(citations.length > 0
                  ? { citations: serializeCitationSnapshots(citations)! }
                  : {})
              },
              context.db
            );
            return {
              result: {
                reportId: report.id,
                title: report.title,
                status: report.status,
                citationCount: citations.length,
                ...(report.subjectType === "WEBSITE"
                  ? {
                      subjectType: report.subjectType,
                      subjectId: report.subjectId,
                      subjectSnapshotId: report.subjectSnapshotId
                    }
                  : {}),
                canonicalType: "reading_report",
                canonicalId: report.id
              },
              canonicalType: "reading_report",
              canonicalId: report.id,
              citations
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.update_report_draft": {
    name: "research.update_report_draft",
    version: "1.0.0",
    description:
      "Update a DRAFT report that this Agent created for you. Use append to add a section body; supplied evidence handles add validated citations.",
    inputSchema: z
      .object({
        reportId: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(300).optional(),
        body: z.string().max(50_000).optional(),
        append: z.string().min(1).max(20_000).optional(),
        evidenceIds: evidenceHandlesSchema
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Updating a research report",
    async execute(context, raw) {
      const args = raw as {
        reportId: string;
        title?: string;
        body?: string;
        append?: string;
        evidenceIds?: string[];
      };
      if (args.body !== undefined && args.append !== undefined) {
        throw new AgentError("INVALID_ARGUMENT", "Use either body or append, not both");
      }
      if (args.title === undefined && args.body === undefined && args.append === undefined && !args.evidenceIds?.length) {
        throw new AgentError("INVALID_ARGUMENT", "No changes were supplied");
      }
      await assertAgentOwnedDraft(context, "reading_report", args.reportId);
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.update_report_draft",
          args,
          kind: "research_report_update",
          execute: async () => {
            const existing = await getReadingReport(
              {
                workspaceId: context.workspaceId,
                viewerId: context.userId,
                reportId: args.reportId
              },
              context.db
            );
            if (existing.status !== "DRAFT") {
              throw new AgentError("CONFLICT", "Only DRAFT reports can be updated");
            }
            const citations = args.evidenceIds?.length
              ? await resolveCitations(context, args.evidenceIds)
              : [];
            const merged = mergeCitations(existing.citations, citations);
            assertCitationIntegrity({ citations: merged, paperId: existing.paper?.id ?? null });
            const body =
              args.append !== undefined
                ? `${existing.body}${existing.body ? "\n\n" : ""}${args.append}`
                : args.body;
            if (body !== undefined && body.length > 50_000) {
              throw new AgentError("INVALID_ARGUMENT", "The report body exceeds 50000 characters");
            }
            const report = await updateReadingReport(
              {
                workspaceId: context.workspaceId,
                reportId: args.reportId,
                actor: { id: context.userId, name: null, role: context.userRole },
                ...(args.title !== undefined ? { title: args.title } : {}),
                ...(body !== undefined ? { body } : {}),
                ...(citations.length > 0
                  ? { citations: serializeCitationSnapshots(merged)! }
                  : {})
              },
              context.db
            );
            return {
              result: {
                reportId: report.id,
                title: report.title,
                status: report.status,
                citationCount: merged.length,
                canonicalType: "reading_report",
                canonicalId: report.id
              },
              canonicalType: "reading_report",
              canonicalId: report.id,
              citations: merged
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  /* ------------------------------ Tasks ------------------------------- */
  "research.add_task_progress_note": {
    name: "research.add_task_progress_note",
    version: "1.0.0",
    description:
      "Add a Workspace-visible progress note to an active research task's discussion thread. This is a comment, not a task status change.",
    inputSchema: z
      .object({
        taskId: z.string().trim().min(1).max(200),
        body: z.string().trim().min(1).max(20_000)
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Recording task progress",
    async execute(context, raw) {
      const args = raw as { taskId: string; body: string };
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.add_task_progress_note",
          args,
          kind: "task_progress_note",
          execute: async () => {
            const discussion = await createDiscussion(
              {
                workspaceId: context.workspaceId,
                actor: { id: context.userId, name: null, role: context.userRole },
                anchorType: "TASK",
                anchorId: args.taskId,
                body: args.body
              },
              context.db
            );
            return {
              result: {
                discussionId: discussion.id,
                taskId: args.taskId,
                canonicalType: "discussion",
                canonicalId: discussion.id
              },
              canonicalType: "discussion",
              canonicalId: discussion.id
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.update_task": {
    name: "research.update_task",
    version: "1.0.0",
    description:
      "Edit the title, description, priority or due date of a task you created or an OWNER/ADMIN manages. Assignment and status are separate actions.",
    inputSchema: z
      .object({
        taskId: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(300).optional(),
        description: z.string().max(20_000).nullable().optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        dueAt: z.string().datetime().nullable().optional()
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Updating a research task",
    async execute(context, raw) {
      const args = raw as {
        taskId: string;
        title?: string;
        description?: string | null;
        priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
        dueAt?: string | null;
      };
      if (
        args.title === undefined &&
        args.description === undefined &&
        args.priority === undefined &&
        args.dueAt === undefined
      ) {
        throw new AgentError("INVALID_ARGUMENT", "No changes were supplied");
      }
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.update_task",
          args,
          kind: "research_task_update",
          execute: async () => {
            const existing = await findResearchTaskForWrite(
              { workspaceId: context.workspaceId, taskId: args.taskId },
              context.db
            );
            if (!existing) throw new AgentError("NOT_FOUND", "Task not found");
            if (existing.archivedAt !== null) {
              throw new AgentError("CONFLICT", "Archived tasks cannot be edited");
            }
            if (!canEditResearchTask(context.userRole, existing.createdById === context.userId)) {
              throw new AgentError("FORBIDDEN", "You may not edit this task");
            }
            const task = await updateResearchTask(
              {
                workspaceId: context.workspaceId,
                taskId: args.taskId,
                actor: { id: context.userId, name: null },
                ...(args.title !== undefined ? { title: args.title } : {}),
                ...(args.description !== undefined ? { description: args.description } : {}),
                ...(args.priority !== undefined ? { priority: args.priority } : {}),
                ...(args.dueAt !== undefined
                  ? { dueAt: args.dueAt === null ? null : new Date(args.dueAt) }
                  : {})
              },
              context.db
            );
            return {
              result: {
                taskId: task.id,
                title: task.title,
                status: task.status,
                canonicalType: "research_task",
                canonicalId: task.id
              },
              canonicalType: "research_task",
              canonicalId: task.id
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.update_task_status": {
    name: "research.update_task_status",
    version: "1.0.0",
    description:
      "Move a task you own or are assigned to between TODO, IN_PROGRESS and BLOCKED. DONE and CANCELLED are approval-gated and are not available here.",
    inputSchema: z
      .object({
        taskId: z.string().trim().min(1).max(200),
        status: z.enum(["TODO", "IN_PROGRESS", "BLOCKED"])
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Updating task status",
    async execute(context, raw) {
      const args = raw as { taskId: string; status: "TODO" | "IN_PROGRESS" | "BLOCKED" };
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.update_task_status",
          args,
          kind: "research_task_status",
          execute: async () => {
            const existing = await findResearchTaskForWrite(
              { workspaceId: context.workspaceId, taskId: args.taskId },
              context.db
            );
            if (!existing) throw new AgentError("NOT_FOUND", "Task not found");
            if (existing.archivedAt !== null) {
              throw new AgentError("CONFLICT", "Archived tasks cannot change status");
            }
            const isAssignee = existing.assignments.some(
              (assignment) => assignment.assigneeId === context.userId
            );
            if (
              !canTransitionResearchTaskAsActor(
                context.userRole,
                existing.createdById === context.userId,
                isAssignee
              )
            ) {
              throw new AgentError("FORBIDDEN", "You may not change this task's status");
            }
            if (
              !canTransitionResearchTask(
                existing.status as ResearchTaskStatusValue,
                args.status
              )
            ) {
              throw new AgentError(
                "CONFLICT",
                `Cannot move a ${existing.status} task to ${args.status}`
              );
            }
            const task = await transitionResearchTask(
              {
                workspaceId: context.workspaceId,
                taskId: args.taskId,
                actor: { id: context.userId, name: null },
                from: existing.status as ResearchTaskStatusValue,
                to: args.status
              },
              context.db
            );
            return {
              result: {
                taskId: task.id,
                status: task.status,
                canonicalType: "research_task",
                canonicalId: task.id
              },
              canonicalType: "research_task",
              canonicalId: task.id
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.create_task": {
    name: "research.create_task",
    version: "1.0.0",
    description:
      "Create a research task in this Workspace, optionally inside a Project. The task is unassigned; assignment requires explicit approval.",
    inputSchema: z
      .object({
        title: z.string().trim().min(1).max(300),
        description: z.string().max(20_000).nullable().optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
        dueAt: z.string().datetime().nullable().optional(),
        projectId: z.string().trim().min(1).max(200).nullable().optional()
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Creating a research task",
    async execute(context, raw) {
      const args = raw as {
        title: string;
        description?: string | null;
        priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
        dueAt?: string | null;
        projectId?: string | null;
      };
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.create_task",
          args,
          kind: "research_task",
          execute: async () => {
            const task = await createResearchTask(
              {
                workspaceId: context.workspaceId,
                actor: { id: context.userId, name: null },
                title: args.title,
                ...(args.description !== undefined ? { description: args.description } : {}),
                ...(args.priority !== undefined ? { priority: args.priority } : {}),
                ...(args.dueAt !== undefined
                  ? { dueAt: args.dueAt === null ? null : new Date(args.dueAt) }
                  : {}),
                ...(args.projectId !== undefined ? { projectId: args.projectId } : {})
              },
              context.db
            );
            return {
              result: {
                taskId: task.id,
                title: task.title,
                status: task.status,
                canonicalType: "research_task",
                canonicalId: task.id
              },
              canonicalType: "research_task",
              canonicalId: task.id
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  "research.record_task_work": {
    name: "research.record_task_work",
    version: "1.0.0",
    description:
      "Record the Agent's actual execution interval against a task assigned to you. Duration comes from the canonical run interval, never from model-provided numbers, and stays PENDING_REVIEW.",
    inputSchema: z
      .object({
        taskId: z.string().trim().min(1).max(200),
        description: z.string().trim().min(1).max(2_000)
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "WRITE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Recording research work time",
    async execute(context, raw) {
      const args = raw as { taskId: string; description: string };
      const outcome = await withDomainErrors(() =>
        executeArtifactAction({
          db: context.db,
          run: context.run,
          workspaceName: context.workspaceName,
          toolName: "research.record_task_work",
          args,
          kind: "agent_work_time",
          execute: async () => {
            const user = await context.db.user.findUnique({
              where: { id: context.userId },
              select: { email: true }
            });
            const startedAt = context.run.startedAt ?? context.run.createdAt;
            const endedAt =
              context.run.finishedAt && context.run.finishedAt > startedAt
                ? context.run.finishedAt
                : new Date();
            const record = await recordAgentWork({
              workspaceId: context.workspaceId,
              actor: { id: context.userId, name: null, email: user?.email ?? "" },
              agentId: context.run.agentId,
              runId: context.run.id,
              taskId: args.taskId,
              description: args.description,
              startedAt,
              endedAt
            });
            return {
              result: {
                sessionId: record.sessionId,
                taskId: args.taskId,
                durationSeconds: record.durationSeconds,
                reviewStatus: record.reviewStatus,
                canonicalType: "activity_session",
                canonicalId: record.sessionId
              },
              canonicalType: "activity_session",
              canonicalId: record.sessionId
            };
          }
        })
      );
      return artifactResult(outcome);
    }
  },

  /* -------------------- Sensitive, approval-required ------------------ */
  "research.propose_report_publication": {
    name: "research.propose_report_publication",
    version: "1.0.0",
    description:
      "Propose publishing a DRAFT report. This only stages an approval; the report is published only after the user explicitly approves the exact payload.",
    inputSchema: z
      .object({ reportId: z.string().trim().min(1).max(200) })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "SENSITIVE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Proposing report publication",
    async execute(context, raw) {
      const args = raw as { reportId: string };
      return withDomainErrors(async () => {
        const report = await publishReadingReport(
          {
            workspaceId: context.workspaceId,
            reportId: args.reportId,
            actor: { id: context.userId, name: null, role: context.userRole }
          },
          context.db
        );
        return {
          reportId: report.id,
          title: report.title,
          status: report.status,
          canonicalType: "reading_report",
          canonicalId: report.id
        };
      });
    }
  },

  "research.propose_finding_publication": {
    name: "research.propose_finding_publication",
    version: "1.0.0",
    description:
      "Propose publishing a DRAFT finding. This only stages an approval; publication happens only after explicit user approval.",
    inputSchema: z
      .object({ findingId: z.string().trim().min(1).max(200) })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "SENSITIVE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Proposing finding publication",
    async execute(context, raw) {
      const args = raw as { findingId: string };
      return withDomainErrors(async () => {
        const finding = await publishResearchFinding(
          {
            workspaceId: context.workspaceId,
            findingId: args.findingId,
            actor: { id: context.userId, name: null, role: context.userRole }
          },
          context.db
        );
        return {
          findingId: finding.id,
          status: finding.status,
          canonicalType: "research_finding",
          canonicalId: finding.id
        };
      });
    }
  },

  "research.propose_task_assignment": {
    name: "research.propose_task_assignment",
    version: "1.0.0",
    description:
      "Propose assigning a task to an active Workspace member by email. OWNER/ADMIN only; staging an approval does not change the assignment.",
    inputSchema: z
      .object({
        taskId: z.string().trim().min(1).max(200),
        assigneeEmail: z.string().trim().email().max(320)
      })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "SENSITIVE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Proposing task assignment",
    async execute(context, raw) {
      const args = raw as { taskId: string; assigneeEmail: string };
      if (!canAssignTasks(context.userRole)) {
        throw new AgentError("FORBIDDEN", "Only OWNER or ADMIN members may assign tasks");
      }
      return withDomainErrors(async () => {
        const existing = await findResearchTaskForWrite(
          { workspaceId: context.workspaceId, taskId: args.taskId },
          context.db
        );
        if (!existing) throw new AgentError("NOT_FOUND", "Task not found");
        if (existing.archivedAt !== null) {
          throw new AgentError("CONFLICT", "Archived tasks cannot be assigned");
        }
        const membership = await context.db.workspaceMembership.findFirst({
          where: {
            workspaceId: context.workspaceId,
            status: "ACTIVE",
            user: { email: { equals: args.assigneeEmail, mode: "insensitive" } }
          },
          select: { userId: true, user: { select: { name: true, email: true } } }
        });
        if (!membership?.userId) {
          throw new AgentError("NOT_FOUND", "No active Workspace member has that email");
        }
        const alreadyAssigned = existing.assignments.some(
          (assignment) => assignment.assigneeId === membership.userId
        );
        if (alreadyAssigned) {
          return {
            taskId: existing.id,
            assignee: membership.user,
            changed: false,
            canonicalType: "research_task",
            canonicalId: existing.id
          };
        }
        const task = await assignResearchTask(
          {
            workspaceId: context.workspaceId,
            taskId: args.taskId,
            assigneeId: membership.userId,
            actor: { id: context.userId, name: null }
          },
          context.db
        );
        return {
          taskId: task.id,
          assignee: membership.user,
          changed: true,
          canonicalType: "research_task",
          canonicalId: task.id
        };
      });
    }
  },

  "research.propose_task_completion": {
    name: "research.propose_task_completion",
    version: "1.0.0",
    description:
      "Propose marking an IN_PROGRESS task DONE. This only stages an approval; the task lifecycle is not changed until the user approves.",
    inputSchema: z
      .object({ taskId: z.string().trim().min(1).max(200) })
      .strict() as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "SENSITIVE",
    timeoutMs: 20_000,
    maxResultBytes: 16_384,
    activityLabel: "Proposing task completion",
    async execute(context, raw) {
      const args = raw as { taskId: string };
      return withDomainErrors(async () => {
        const existing = await findResearchTaskForWrite(
          { workspaceId: context.workspaceId, taskId: args.taskId },
          context.db
        );
        if (!existing) throw new AgentError("NOT_FOUND", "Task not found");
        if (existing.archivedAt !== null) {
          throw new AgentError("CONFLICT", "Archived tasks cannot be completed");
        }
        const isAssignee = existing.assignments.some(
          (assignment) => assignment.assigneeId === context.userId
        );
        if (
          !canTransitionResearchTaskAsActor(
            context.userRole,
            existing.createdById === context.userId,
            isAssignee
          )
        ) {
          throw new AgentError("FORBIDDEN", "You may not complete this task");
        }
        if (existing.status === "DONE") {
          return {
            taskId: existing.id,
            status: "DONE",
            canonicalType: "research_task",
            canonicalId: existing.id
          };
        }
        if (
          !canTransitionResearchTask(
            existing.status as ResearchTaskStatusValue,
            "DONE"
          )
        ) {
          throw new AgentError(
            "CONFLICT",
            `A ${existing.status} task cannot be marked DONE; move it to IN_PROGRESS first`
          );
        }
        const task = await transitionResearchTask(
          {
            workspaceId: context.workspaceId,
            taskId: args.taskId,
            actor: { id: context.userId, name: null },
            from: existing.status as ResearchTaskStatusValue,
            to: "DONE"
          },
          context.db
        );
        return {
          taskId: task.id,
          status: task.status,
          canonicalType: "research_task",
          canonicalId: task.id
        };
      });
    }
  }
};

