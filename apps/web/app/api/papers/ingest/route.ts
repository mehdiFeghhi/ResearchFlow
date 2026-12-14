import { prisma } from "@paper-viewer/db";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import type { CanonicalTopicAssignment } from "@paper-viewer/core/topic-classification";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { bindLogContext } from "@/lib/logging/context";
import { withRequestLogging } from "@/lib/logging/http";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { resolveLlmConfig } from "@/lib/llm-config";
import { getExistingTopics, assignTopics } from "@/lib/topics";
import { syncPaperTopicsInTransaction } from "@/lib/paper-topics";
import { canonicalizeArxivId } from "@/lib/paper-identity";
import { PaperIdentityConflictError, withPaperForWorkspace } from "@/lib/paper-publication";
import { readJsonBody } from "@/lib/http/request-body";

const shortText = z.string().max(1_000);
const longText = z.string().max(20_000);
const paperEntrySchema = z.object({
  title: z.string().min(1).max(1_000),
  authors: z.array(z.string().max(300)).max(100).default([]),
  abstract: longText.optional(),
  arxivId: z.string().max(100).optional(),
  doi: z.string().max(300).optional(),
  url: z.string().url().max(2_000).optional(),
  summary: z.string().min(1).max(20_000),
  problem: longText.optional(),
  method: longText.optional(),
  keyFindings: longText.optional(),
  whyItMatters: longText.optional(),
  keywords: z.array(z.string().max(100)).max(100).default([])
});

/**
 * `overviewSummary` is kept in the schema only for compatibility with older
 * callers' request bodies; the server no longer consumes it. DailyDigest now
 * belongs entirely to the daily pipeline (cron / discover) — see the note in the
 * POST handler below.
 */
const ingestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  overviewSummary: shortText.optional(),
  papers: z.array(paperEntrySchema).min(1).max(50)
});

const log = createLogger({ category: "DOCUMENT_INGESTION", subsystem: "INGESTION" });

function verifyApiKey(request: Request): boolean {
  const env = getEnv();
  const auth = request.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return false;

  const token = auth.slice(7);
  const expected = env.INGEST_API_KEY;
  if (token.length !== expected.length) return false;

  return timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

function extractArxivId(urlOrId: string | undefined): string | null {
  return canonicalizeArxivId(urlOrId ?? null);
}

async function ingestApiHandler(request: Request) {
  const startedAt = Date.now();
  if (!verifyApiKey(request)) {
    log.warn(LOG_EVENTS.AUTHZ_ACCESS_DENIED, {
      message: "Machine ingest request rejected: invalid API key",
      category: "AUTHORIZATION_SECURITY",
      subsystem: "AUTH",
      outcome: "DENIED",
      metadata: { route: "/api/papers/ingest" }
    });
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await readJsonBody(request, { maxBytes: 4 * 1024 * 1024 });
  if (!body.ok) {
    return Response.json({ error: body.error }, { status: body.status });
  }

  const parsed = ingestSchema.safeParse(body.value);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.issues.slice(0, 20) },
      { status: 400 }
    );
  }

  const { date, papers } = parsed.data;

  // P1/D-09: the ingest API key is a deployment-wide machine credential.
  // Its target workspace is bound server-side by INGEST_WORKSPACE_ID; a
  // workspace id from the request body is never trusted. Legacy single-workspace
  // installs without the setting continue to work, but ambiguity fails closed.
  const configuredId = getEnv().INGEST_WORKSPACE_ID;
  const workspace = configuredId
    ? await prisma.workspace.findUnique({
        where: { id: configuredId },
        select: { id: true, status: true, deletedAt: true }
      })
    : await prisma.workspace.findFirst({ select: { id: true, status: true, deletedAt: true } });
  if (!workspace || workspace.deletedAt !== null || workspace.status !== "ACTIVE") {
    return Response.json({ error: "No active workspace configured for ingest" }, { status: 409 });
  }
  if (!configuredId) {
    const count = await prisma.workspace.count();
    if (count > 1) {
      return Response.json({ error: "Configure INGEST_WORKSPACE_ID before multi-workspace ingest" }, { status: 409 });
    }
  }

  bindLogContext({ workspaceId: workspace.id, operation: "machineIngest" });
  log.info(LOG_EVENTS.INGESTION_STARTED, {
    message: "Machine ingestion batch started",
    metadata: { source: "machine-api", paperCount: papers.length }
  });

  const results: { paperId: string; title: string; created: boolean; error?: string }[] = [];
  const existingTopics = await getExistingTopics(workspace.id);
  // With no LLM configured, degrade to using the keywords directly as tags rather
  // than blocking the ingest.
  const llm = await resolveLlmConfig(workspace.id).catch(() => null);

  for (const entry of papers) {
    const arxivId = extractArxivId(entry.arxivId ?? entry.url) ?? null;

    // Assign canonical topics. Without an LLM, source keywords become new root
    // suggestions; the sync helper reuses existing identities atomically.
    let topicAssignment: CanonicalTopicAssignment;
    try {
      if (!llm) throw new Error("LLM not configured");
      topicAssignment = await assignTopics({
        config: llm,
        title: entry.title,
        abstract: entry.abstract ?? "",
        keywords: entry.keywords,
        existingTopics
      });
    } catch {
      topicAssignment = {
        topicIds: [],
        newTopicNames: entry.keywords.slice(0, 3)
      };
    }

    let resolved;
    try {
      resolved = await withPaperForWorkspace({
        db: prisma,
        workspaceId: workspace.id,
        // Machine ingest is bound to one Workspace and has no per-user
        // visibility scope. It still reuses an existing WorkspacePaper instead
        // of creating a second association.
        onWorkspaceDuplicate: "reuse",
        identity: {
          title: entry.title,
          doi: entry.doi ?? null,
          arxivId,
          source: "hermes",
          sourceId: arxivId
        },
        metadata: {
          abstract: entry.abstract ?? null,
          authors: entry.authors
        },
        onResolved: async (tx, resolution) => {
          const paperId = resolution.paper.id;
          await tx.workspacePaper.upsert({
            where: {
              workspaceId_paperId: { workspaceId: workspace.id, paperId }
            },
            update: {},
            create: {
              workspaceId: workspace.id,
              paperId,
              tags: []
            }
          });

          await ensureLibraryResourceForWorkspacePaper(tx, {
            workspaceId: workspace.id,
            paperId,
            syncState: true
          });

          await syncPaperTopicsInTransaction(tx, {
            workspaceId: workspace.id,
            paperId,
            actorId: null,
            topicIds: topicAssignment.topicIds,
            newTopicNames: topicAssignment.newTopicNames,
            mode: "replace"
          });

          await tx.paperAnalysis.create({
            data: {
              paperId,
              workspaceId: workspace.id,
              summary: entry.summary,
              problem: entry.problem ?? null,
              method: entry.method ?? null,
              keyFindings: entry.keyFindings ?? null,
              whyItMatters: entry.whyItMatters ?? null,
              keywords: entry.keywords,
              model: "hermes"
            }
          });

          return { paperId, created: resolution.paperCreated };
        }
      });
    } catch (error) {
      if (error instanceof PaperIdentityConflictError) {
        log.warn(LOG_EVENTS.INGESTION_FAILED, {
          message: "Machine ingest skipped an ambiguous Paper identity",
          metadata: { code: error.code, title: entry.title }
        });
        results.push({
          paperId: "",
          title: entry.title,
          created: false,
          error: error.code
        });
        continue;
      }
      throw error;
    }

    if (resolved.kind === "duplicate") {
      // withPaperForWorkspace only returns this for the "skip" policy; keep the
      // branch explicit so a future caller cannot silently drop an entry.
      results.push({ paperId: resolved.paperId, title: entry.title, created: false });
      continue;
    }
    results.push({ paperId: resolved.value.paperId, title: entry.title, created: resolved.value.created });
  }

  // DailyDigest is deliberately not written here: that row belongs to the daily
  // pipeline (cron / discover). If an external ingest were to create the row
  // first, that day's pipeline would treat it as already created — pending empty
  // and overview non-empty means it is judged done straight away, which would
  // displace the real daily recommendations. Conversely, an ingest could also
  // overwrite an overview the pipeline had just written. Ingested papers still
  // land in Paper + WorkspacePaper as usual and are visible and readable in the
  // Library; they simply do not take part in that day's digest card.

  log.info(LOG_EVENTS.INGESTION_COMPLETED, {
    message: "Machine ingestion batch completed",
    durationMs: Date.now() - startedAt,
    metadata: {
      source: "machine-api",
      ingested: results.length,
      created: results.filter((result) => result.created).length
    }
  });

  return Response.json({
    ok: true,
    date,
    ingested: results.length,
    papers: results
  });
}

export const POST = withRequestLogging(ingestApiHandler, {
  route: "/api/papers/ingest",
  operation: "machineIngest"
});
