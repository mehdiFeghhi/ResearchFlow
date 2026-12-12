/**
 * M9-D — idempotent Agent action artifacts and citation integrity.
 *
 * Every automatic mutation is claimed by a unique `AgentArtifact` before the
 * canonical service runs. A retried tool call therefore replays the stored
 * result instead of creating a second note, finding, report, task or time
 * entry. Sensitive actions use the same artifact row when their approval
 * executes.
 *
 * Citations are resolved from the run's evidence ledger. A handle is accepted
 * only when the evidence row belongs to this run and the underlying chunk is
 * still current and readable. The stored snapshot keeps stable canonical
 * identifiers even if the run's ledger is later pruned.
 */
import type { AgentArtifact, AgentEvidence, AgentRun, Prisma, PrismaClient } from "@prisma/client";
import { recordAuditSafe } from "../../audit";
import { AgentError } from "../errors";
import { hashPayload } from "../security";
import { revalidateEvidenceChunk } from "../tools/evidence-store";

type Db = PrismaClient;

const STALE_CLAIM_MS = 10 * 60 * 1000;
const MAX_CITATIONS = 12;

export type AgentCitationSnapshot = {
  handle: string;
  evidenceId: string;
  paper: { id: string; title: string };
  documentId: string;
  documentVersionId: string;
  chunkSetId: string;
  chunkId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  excerpt: string;
};

export type ActionExecution<T> = {
  result: T;
  canonicalType?: string | null;
  canonicalId?: string | null;
  citations?: AgentCitationSnapshot[];
};

export type ArtifactResult<T> = {
  result: T;
  artifactId: string;
  replayed: boolean;
  status: AgentArtifact["status"];
};

export function actionIdempotencyKey(
  runId: string,
  toolName: string,
  args: Record<string, unknown>
): string {
  return `agent-action:${runId}:${toolName}:${hashPayload(args)}`.slice(0, 230);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function replayPayload(artifact: AgentArtifact): { result: unknown; citations?: unknown } {
  const payload = artifact.payload;
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const record = payload as Record<string, unknown>;
    return { result: record.result ?? null, ...(record.citations ? { citations: record.citations } : {}) };
  }
  return { result: null };
}

/**
 * Claim and execute one automatic action.
 *
 * The claim row is created before the domain mutation. Concurrent retries see
 * the claim and return a conflict instead of duplicating the write. A crashed
 * claim becomes reclaimable after `STALE_CLAIM_MS`.
 */
export async function executeArtifactAction<T>(input: {
  db: Db;
  run: AgentRun;
  workspaceName: string;
  toolName: string;
  args: Record<string, unknown>;
  kind: string;
  execute: () => Promise<ActionExecution<T>>;
}): Promise<ArtifactResult<T>> {
  const key = actionIdempotencyKey(input.run.id, input.toolName, input.args);
  let artifact = await input.db.agentArtifact.findUnique({ where: { idempotencyKey: key } });

  if (artifact) {
    if (artifact.status === "EXECUTED") {
      return {
        result: replayPayload(artifact).result as T,
        artifactId: artifact.id,
        replayed: true,
        status: artifact.status
      };
    }
    if (artifact.status === "PROPOSED") {
      const age = Date.now() - artifact.updatedAt.getTime();
      if (age < STALE_CLAIM_MS) {
        throw new AgentError("CONFLICT", "This action is already in progress");
      }
      const claimed = await input.db.agentArtifact.updateMany({
        where: { id: artifact.id, status: "PROPOSED", updatedAt: artifact.updatedAt },
        data: { updatedAt: new Date() }
      });
      if (claimed.count !== 1) {
        throw new AgentError("CONFLICT", "This action is already in progress");
      }
      artifact = await input.db.agentArtifact.findUniqueOrThrow({ where: { id: artifact.id } });
    } else if (artifact.status === "FAILED") {
      const claimed = await input.db.agentArtifact.updateMany({
        where: { id: artifact.id, status: "FAILED" },
        data: { status: "PROPOSED", errorCode: null, errorMessage: null, updatedAt: new Date() }
      });
      if (claimed.count !== 1) {
        throw new AgentError("CONFLICT", "This action is already in progress");
      }
      artifact = await input.db.agentArtifact.findUniqueOrThrow({ where: { id: artifact.id } });
    } else {
      throw new AgentError("CONFLICT", "This action was already decided and cannot be replayed");
    }
  } else {
    try {
      artifact = await input.db.agentArtifact.create({
        data: {
          runId: input.run.id,
          kind: input.kind,
          status: "PROPOSED",
          idempotencyKey: key
        }
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await input.db.agentArtifact.findUnique({ where: { idempotencyKey: key } });
      if (existing?.status === "EXECUTED") {
        return {
          result: replayPayload(existing).result as T,
          artifactId: existing.id,
          replayed: true,
          status: existing.status
        };
      }
      throw new AgentError("CONFLICT", "This action is already in progress");
    }
  }

  try {
    const execution = await input.execute();
    const payload: Prisma.InputJsonValue = {
      result: (execution.result ?? null) as Prisma.InputJsonValue,
      ...(execution.citations ? { citations: execution.citations as unknown as Prisma.InputJsonValue } : {})
    };
    const updated = await input.db.agentArtifact.update({
      where: { id: artifact.id },
      data: {
        status: "EXECUTED",
        canonicalType: execution.canonicalType ?? null,
        canonicalId: execution.canonicalId ?? null,
        payload
      }
    });
    await recordAuditSafe({
      workspaceId: input.run.workspaceId,
      workspaceName: input.workspaceName,
      actor: { id: input.run.runAsUserId, name: null },
      action: "AGENT_ARTIFACT_CREATED",
      targetType: execution.canonicalType ?? "AgentArtifact",
      targetId: execution.canonicalId ?? updated.id,
      metadata: {
        runId: input.run.id,
        artifactId: updated.id,
        tool: input.toolName,
        kind: input.kind,
        citations: execution.citations?.length ?? 0
      }
    });
    return {
      result: execution.result,
      artifactId: updated.id,
      replayed: false,
      status: updated.status
    };
  } catch (error) {
    const code = error instanceof AgentError ? error.code : "ACTION_FAILED";
    const message = error instanceof Error ? error.message : "Action failed";
    await input.db.agentArtifact
      .update({
        where: { id: artifact.id },
        data: {
          status: "FAILED",
          errorCode: code.slice(0, 80),
          errorMessage: message.slice(0, 500)
        }
      })
      .catch(() => undefined);
    throw error;
  }
}

/**
 * Resolve evidence handles to durable canonical citation snapshots. Every
 * handle must belong to this run and still point at a current, readable chunk.
 */
export async function resolveEvidenceCitations(input: {
  db: Db;
  runId: string;
  workspaceId: string;
  userId: string;
  handles: readonly string[];
}): Promise<AgentCitationSnapshot[]> {
  const handles = [...new Set(input.handles)];
  if (handles.length === 0) return [];
  if (handles.length > MAX_CITATIONS) {
    throw new AgentError("INVALID_ARGUMENT", `At most ${MAX_CITATIONS} citations are allowed`);
  }
  const ordinals = handles.map((handle) => {
    const match = /^E([0-9]{1,4})$/.exec(handle);
    if (!match) throw new AgentError("INVALID_ARGUMENT", "Invalid evidence handle");
    return Number(match[1]);
  });
  const rows = await input.db.agentEvidence.findMany({
    where: { runId: input.runId, ordinal: { in: ordinals } }
  });
  const byOrdinal = new Map(rows.map((row) => [row.ordinal, row] as const));
  const citations: AgentCitationSnapshot[] = [];
  const citedIds: string[] = [];
  for (const handle of handles) {
    const evidence = byOrdinal.get(Number(handle.slice(1))) as AgentEvidence | undefined;
    if (!evidence) {
      throw new AgentError("INVALID_ARGUMENT", `Evidence handle ${handle} is not part of this run`);
    }
    const chunk = await revalidateEvidenceChunk({
      db: input.db,
      workspaceId: input.workspaceId,
      userId: input.userId,
      evidence
    });
    if (!chunk) {
      throw new AgentError("INVALID_ARGUMENT", `Evidence handle ${handle} is no longer valid`);
    }
    citations.push({
      handle,
      evidenceId: evidence.id,
      paper: { id: chunk.paperId, title: chunk.paperTitle },
      documentId: chunk.documentId,
      documentVersionId: chunk.documentVersionId,
      chunkSetId: chunk.chunkSetId,
      chunkId: chunk.chunkId,
      pageNumber: chunk.pageNumber,
      endPage: chunk.endPage,
      sectionPath: chunk.sectionPath,
      excerpt: evidence.excerpt.slice(0, 600)
    });
    citedIds.push(evidence.id);
  }
  if (citedIds.length > 0) {
    await input.db.agentEvidence.updateMany({
      where: { runId: input.runId, id: { in: citedIds } },
      data: { cited: true, validatedAt: new Date() }
    });
  }
  return citations;
}

export function assertCitationIntegrity(input: {
  claimKind?: "EVIDENCE" | "INTERPRETATION" | "HYPOTHESIS" | "UNVERIFIED" | undefined;
  citations: readonly AgentCitationSnapshot[];
  paperId?: string | null | undefined;
}): void {
  if (input.claimKind === "EVIDENCE" && input.citations.length === 0) {
    throw new AgentError(
      "INVALID_ARGUMENT",
      "An evidence-backed finding requires at least one validated evidence handle"
    );
  }
  if (
    input.paperId &&
    input.citations.length > 0 &&
    !input.citations.some((citation) => citation.paper.id === input.paperId)
  ) {
    throw new AgentError(
      "INVALID_ARGUMENT",
      "The primary paper must be one of the cited evidence sources"
    );
  }
}

export function serializeCitationSnapshots(
  citations: readonly AgentCitationSnapshot[]
): Prisma.InputJsonValue | undefined {
  return citations.length > 0 ? (citations as unknown as Prisma.InputJsonValue) : undefined;
}
