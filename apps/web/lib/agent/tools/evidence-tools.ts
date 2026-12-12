/**
 * M9-B — document evidence retrieval tools.
 *
 * `search_evidence` reuses the canonical hybrid retrieval pipeline
 * (`retrieveCanonicalV2`): authenticated scope resolution, PostgreSQL
 * eligibility, lexical + dense channels, RRF fusion and canonical
 * revalidation. `read_evidence` reads one current chunk plus a bounded
 * neighbourhood and records every returned chunk in the run's evidence ledger
 * with a stable handle.
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { retrieveCanonicalV2 } from "../../retrieval-v2/service";
import { RETRIEVAL_V2_BLOCK_KINDS, type RetrievalV2Filters } from "../../retrieval-v2/types";
import { canAccessPaperForUser } from "../../paper-access";
import {
  evidenceHandle,
  evidenceInputFromChunk,
  loadChunkNeighbours,
  loadCurrentChunk,
  recordEvidence,
  revalidateEvidenceChunk,
  type CanonicalChunkView,
  type EvidenceInput
} from "./evidence-store";
import type { AgentToolManifest, ToolExecutionContext } from "./types";

const MAX_QUERY = 2_000;

/**
 * M9-B.2 — synthesis questions need a wider evidence window.
 *
 * The evaluation showed that multi-source misses are dominated by top-K
 * truncation: the complementary gold chunk is usually ranked 9–14, not absent.
 * A question that asks for a comparison or synthesis therefore defaults to the
 * configured per-search ceiling (bounded by the schema and the run budget),
 * while a single-topic question keeps the previous default of five.
 */
const SYNTHESIS_MARKERS = [
  "compare",
  "comparison",
  "contrast",
  "versus",
  " vs ",
  "differ",
  "difference",
  "across",
  "both",
  "respectively",
  "مقایسه",
  "تفاوت",
  "در مقابل"
];

export function isSynthesisQuery(query: string): boolean {
  const lower = ` ${query.toLowerCase()} `;
  return SYNTHESIS_MARKERS.some((marker) => lower.includes(marker));
}

function defaultScope(context: ToolExecutionContext): "workspace" | "project" | "paper" {
  if (context.conversation.paperId) return "paper";
  if (context.conversation.projectId) return "project";
  return "workspace";
}

const searchSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_QUERY),
    scope: z.enum(["workspace", "project", "paper"]).optional(),
    scopeId: z.string().trim().min(1).max(200).optional(),
    paperIds: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
    pageFrom: z.number().int().min(1).max(100_000).optional(),
    pageTo: z.number().int().min(1).max(100_000).optional(),
    blockKinds: z.array(z.enum(RETRIEVAL_V2_BLOCK_KINDS)).max(RETRIEVAL_V2_BLOCK_KINDS.length).optional(),
    limit: z.number().int().min(1).max(12).optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.pageFrom === undefined) !== (value.pageTo === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["pageRange"], message: "pageFrom and pageTo must be provided together" });
    } else if (value.pageFrom !== undefined && value.pageTo !== undefined && value.pageTo < value.pageFrom) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["pageTo"], message: "pageTo must be >= pageFrom" });
    }
  });

const readSchema = z
  .object({
    evidenceId: z.string().trim().regex(/^E\d{1,4}$/).optional(),
    chunkId: z.string().trim().min(1).max(200).optional(),
    includeContext: z.boolean().optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.evidenceId && !value.chunkId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["evidenceId"], message: "evidenceId or chunkId is required" });
    }
  });

type SearchArgs = z.infer<typeof searchSchema>;
type ReadArgs = z.infer<typeof readSchema>;

function retrievalInputFromItem(
  item: Awaited<ReturnType<typeof retrieveCanonicalV2>>["items"][number]
): EvidenceInput {
  return {
    paperId: item.paper.id,
    documentId: item.document.id,
    documentVersionId: item.citation.documentVersion.id,
    chunkSetId: item.chunkSetId,
    chunkId: item.chunkId,
    pageNumber: item.pageNumber,
    endPage: item.endPage,
    sectionPath: item.sectionPath,
    charStart: item.charStart,
    charEnd: item.charEnd,
    bbox: item.bbox as Prisma.JsonValue | null,
    excerpt: item.text,
    retrievalMethod: item.retrieval,
    rrfScore: item.rrfScore,
    lexicalRank: item.lexicalRank,
    denseRank: item.denseRank
  };
}

function evidenceView(input: {
  handle: string;
  chunk: CanonicalChunkView;
  excerpt: string;
  retrievalMethod: string;
  rrfScore: number | null;
  lexicalRank: number | null;
  denseRank: number | null;
  relation: "target" | "context" | "search";
}) {
  return {
    evidenceId: input.handle,
    chunkId: input.chunk.chunkId,
    paper: { id: input.chunk.paperId, title: input.chunk.paperTitle },
    pageNumber: input.chunk.pageNumber,
    endPage: input.chunk.endPage,
    sectionPath: input.chunk.sectionPath,
    blockKind: input.chunk.blockKind,
    text: input.excerpt,
    retrieval: input.retrievalMethod,
    rrfScore: input.rrfScore,
    lexicalRank: input.lexicalRank,
    denseRank: input.denseRank,
    relation: input.relation
  };
}

export const evidenceTools: Record<string, AgentToolManifest> = {
  "research.search_evidence": {
    name: "research.search_evidence",
    version: "1.0.0",
    description:
      "Search extracted document evidence in authorized Papers using ResearchFlow hybrid retrieval. Returns canonical chunks with stable evidence handles (E1, E2, …) that can be cited as [E1]. Read-only.",
    inputSchema: searchSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 25_000,
    maxResultBytes: 48_000,
    activityLabel: "Retrieving document evidence",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as SearchArgs;
      // The conversation context is server-controlled. When the conversation is
      // already scoped to a Paper or Project, that scope is authoritative: the
      // model may not widen it to the whole Workspace and may not substitute a
      // title or other guess for the scope id. A model-supplied id is only
      // honored for a workspace-level conversation.
      const pinnedScope: "paper" | "project" | null = context.conversation.paperId
        ? "paper"
        : context.conversation.projectId
          ? "project"
          : null;
      const scope = pinnedScope ?? args.scope ?? defaultScope(context);
      let scopeId: string | null = pinnedScope
        ? (pinnedScope === "paper" ? context.conversation.paperId : context.conversation.projectId)
        : (args.scopeId ?? null);
      if (scope === "workspace") {
        if (scopeId) return { evidence: [], message: "workspace_scope_takes_no_scope_id" };
      } else {
        scopeId =
          scopeId ??
          (scope === "paper" ? context.conversation.paperId : context.conversation.projectId) ??
          null;
        if (!scopeId) return { evidence: [], message: "scope_id_required" };
      }

      const used = await context.db.agentEvidence.count({ where: { runId: context.run.id } });
      const remaining = context.research.maxEvidence - used;
      if (remaining <= 0) {
        return { evidence: [], message: "evidence_budget_exhausted", evidenceBudgetRemaining: 0 };
      }
      const retrievalOps = await context.db.agentToolCall.count({
        where: {
          runId: context.run.id,
          toolName: "research.search_evidence",
          status: { in: ["RUNNING", "SUCCEEDED"] }
        }
      });
      if (retrievalOps > context.research.maxRetrievalOps) {
        return {
          evidence: [],
          message: "retrieval_budget_exhausted",
          note: "The retrieval-operation budget for this run is exhausted; answer from the evidence already retrieved.",
          evidenceBudgetRemaining: remaining
        };
      }
      const defaultLimit = isSynthesisQuery(args.query)
        ? context.research.maxEvidencePerSearch
        : Math.min(5, context.research.maxEvidencePerSearch);
      const limit = Math.min(
        args.limit ?? defaultLimit,
        context.research.maxEvidencePerSearch,
        remaining
      );
      if (limit <= 0) {
        return { evidence: [], message: "evidence_budget_exhausted", evidenceBudgetRemaining: 0 };
      }

      const filters: RetrievalV2Filters = {};
      // The server-pinned paper/project scope is authoritative. A model-supplied
      // paperIds filter (frequently a title rather than an id) must not narrow,
      // widen or redirect that scope, so it is ignored while pinned.
      if (!pinnedScope && args.paperIds) filters.paperIds = args.paperIds;
      if (args.pageFrom !== undefined && args.pageTo !== undefined) {
        filters.pageRange = { from: args.pageFrom, to: args.pageTo };
      }
      if (args.blockKinds) filters.blockKinds = args.blockKinds;
      const hasFilters = Object.keys(filters).length > 0;

      let result;
      try {
        result = await retrieveCanonicalV2(
          {
            workspaceId: context.workspaceId,
            viewerId: context.userId,
            scope,
            scopeId,
            query: args.query,
            limit,
            ...(hasFilters ? { filters } : {})
          },
          context.db
        );
      } catch (error) {
        const code =
          typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code)
            : "RETRIEVAL_UNAVAILABLE";
        return {
          evidence: [],
          message: "retrieval_unavailable",
          code,
          evidenceBudgetRemaining: remaining
        };
      }

      const evidence = [];
      for (const item of result.items) {
        const row = await recordEvidence({
          db: context.db,
          runId: context.run.id,
          item: retrievalInputFromItem(item),
          excerptChars: context.research.excerptChars
        });
        evidence.push(
          evidenceView({
            handle: evidenceHandle(row.ordinal),
            chunk: {
              chunkId: item.chunkId,
              paperId: item.paper.id,
              paperTitle: item.paper.title,
              documentId: item.document.id,
              documentVersionId: item.citation.documentVersion.id,
              documentVersion: item.citation.documentVersion.version,
              chunkSetId: item.chunkSetId,
              extractionRunId: item.citation.extraction.runId,
              pageNumber: item.pageNumber,
              endPage: item.endPage,
              sectionPath: item.sectionPath,
              blockKind: item.blockKind,
              text: item.text,
              charStart: item.charStart,
              charEnd: item.charEnd,
              bbox: item.bbox as Prisma.JsonValue | null,
              ord: 0
            },
            excerpt: row.excerpt,
            retrievalMethod: item.retrieval,
            rrfScore: item.rrfScore,
            lexicalRank: item.lexicalRank,
            denseRank: item.denseRank,
            relation: "search"
          })
        );
      }

      const newUsed = used + evidence.length;
      return {
        query: args.query,
        scope: result.scope,
        mode: result.retrieval.mode,
        degraded: result.retrieval.degraded,
        coverage: result.retrieval.coverage,
        counts: result.retrieval.counts,
        evidence,
        evidenceBudgetRemaining: Math.max(0, context.research.maxEvidence - newUsed),
        ...(evidence.length === 0
          ? {
              message: "no_relevant_evidence",
              note: "No authorized current chunk matched this query. Say that the evidence was not found instead of inventing a source."
            }
          : {})
      };
    }
  },

  "research.read_evidence": {
    name: "research.read_evidence",
    version: "1.0.0",
    description:
      "Read one previously retrieved evidence item (by handle, e.g. E1) or a canonical chunk id, optionally with bounded surrounding context. Revalidates access and currentness. Read-only.",
    inputSchema: readSchema as unknown as z.ZodType<Record<string, unknown>>,
    sideEffect: "READ",
    timeoutMs: 15_000,
    maxResultBytes: 48_000,
    activityLabel: "Reading a source passage",
    async execute(context: ToolExecutionContext, raw) {
      const args = raw as ReadArgs;
      let target: CanonicalChunkView | null = null;
      let targetRow:
        | Awaited<ReturnType<typeof recordEvidence>>
        | null = null;

      if (args.evidenceId) {
        const ordinal = Number(args.evidenceId.slice(1));
        const row = await context.db.agentEvidence.findUnique({
          where: { runId_ordinal: { runId: context.run.id, ordinal } }
        });
        if (!row) return { found: false, message: "evidence_not_found" };
        target = await revalidateEvidenceChunk({
          db: context.db,
          workspaceId: context.workspaceId,
          userId: context.userId,
          evidence: row
        });
        if (!target) return { found: false, message: "evidence_no_longer_accessible" };
        targetRow = row;
      } else if (args.chunkId) {
        target = await loadCurrentChunk({
          db: context.db,
          workspaceId: context.workspaceId,
          chunkId: args.chunkId
        });
        if (!target) return { found: false, message: "chunk_not_found" };
        const readable = await canAccessPaperForUser(
          context.userId,
          context.workspaceId,
          target.paperId,
          context.db
        );
        if (!readable) return { found: false, message: "chunk_not_found" };
        targetRow = await recordEvidence({
          db: context.db,
          runId: context.run.id,
          item: evidenceInputFromChunk(target, { method: "read" }),
          excerptChars: context.research.excerptChars
        });
      }

      if (!target || !targetRow) return { found: false, message: "evidence_not_found" };

      const result = {
        found: true,
        target: evidenceView({
          handle: evidenceHandle(targetRow.ordinal),
          chunk: target,
          excerpt: targetRow.excerpt,
          retrievalMethod: targetRow.retrievalMethod,
          rrfScore: targetRow.rrfScore,
          lexicalRank: targetRow.lexicalRank,
          denseRank: targetRow.denseRank,
          relation: "target"
        }),
        context: [] as ReturnType<typeof evidenceView>[]
      };

      if (args.includeContext !== false) {
        const used = await context.db.agentEvidence.count({ where: { runId: context.run.id } });
        const remaining = context.research.maxEvidence - used;
        if (remaining > 0) {
          const neighbours = await loadChunkNeighbours({
            db: context.db,
            workspaceId: context.workspaceId,
            chunkSetId: target.chunkSetId,
            ord: target.ord,
            radius: Math.min(2, context.research.maxContextChunks)
          });
          for (const neighbour of neighbours) {
            if (context.db && result.context.length >= remaining) break;
            if (neighbour.chunkId === target.chunkId) continue;
            const row = await recordEvidence({
              db: context.db,
              runId: context.run.id,
              item: evidenceInputFromChunk(neighbour, { method: "context" }),
              excerptChars: context.research.excerptChars
            });
            result.context.push(
              evidenceView({
                handle: evidenceHandle(row.ordinal),
                chunk: neighbour,
                excerpt: row.excerpt,
                retrievalMethod: row.retrievalMethod,
                rrfScore: row.rrfScore,
                lexicalRank: row.lexicalRank,
                denseRank: row.denseRank,
                relation: "context"
              })
            );
          }
        }
      }

      return result;
    }
  }
};
