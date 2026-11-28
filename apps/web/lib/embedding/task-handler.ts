/**
 * P1-T06 — `embedding.generate` background task handler (P1-T05 integration).
 *
 * Workflow:
 *   1. The paper must belong to the task's workspace (defence in depth: the API
 *      already checked `canAccessPaper`, the handler re-checks the join row).
 *   2. Resolve the workspace embedding provider (destination binding + decrypt).
 *   3. Use the cached/full PDF text when available; otherwise title + abstract.
 *   4. Chunk deterministically and embed in provider batches with progress.
 *   5. Return only metadata (model, dimensions, chunk count, checksum). Vectors
 *      are validated and then discarded — vector persistence is deferred (see
 *      EMBEDDING_ARCHITECTURE.md) and task payload/result must never contain
 *      document contents.
 *
 * The task is safe to retry: it persists no partial vectors and the same input
 * yields the same chunking and checksum.
 */

import { prisma } from "@paper-viewer/db";
import type { TaskHandler, TaskHandlerContext } from "../background/handlers";
import { chunkText, vectorsChecksum } from "./chunk";
import { createEmbeddingClient, type EmbeddingClient } from "./client";
import { resolveEmbeddingConfig } from "./config";
import type { EmbeddingRuntimeConfig } from "./types";

export const EMBEDDING_TASK_TYPE = "embedding.generate";

type PaperLink = { paper: { title: string; abstract: string | null } };

type HandlerDependencies = {
  findPaper(workspaceId: string, paperId: string): Promise<PaperLink | null>;
  loadFullText(paperId: string, workspaceId: string): Promise<string | null>;
  resolveConfig(workspaceId: string): Promise<EmbeddingRuntimeConfig>;
  createClient(config: EmbeddingRuntimeConfig): EmbeddingClient;
};

/**
 * Full-text extraction is loaded lazily: it pulls in the storage/PDF stack,
 * which the worker does not need when only title+abstract is available. A
 * failure (no PDF, S3 down, missing runtime) degrades to title+abstract rather
 * than failing the task.
 */
async function loadPaperFullText(paperId: string, workspaceId: string): Promise<string | null> {
  try {
    const { getPaperText } = await import("../paper-text");
    return await getPaperText(paperId, workspaceId);
  } catch {
    return null;
  }
}

const defaultDependencies: HandlerDependencies = {
  findPaper: (workspaceId, paperId) =>
    prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId, paperId } },
      select: { paper: { select: { title: true, abstract: true } } }
    }),
  loadFullText: loadPaperFullText,
  resolveConfig: resolveEmbeddingConfig,
  createClient: (config) => createEmbeddingClient(config)
};

function readPaperId(context: TaskHandlerContext): string {
  const value = context.payload.paperId;
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 200) {
    throw new Error("embedding.generate requires a paperId in the task payload.");
  }
  return value.trim();
}

export function createEmbeddingTaskHandler(dependencies: Partial<HandlerDependencies> = {}): TaskHandler {
  const deps: HandlerDependencies = { ...defaultDependencies, ...dependencies };

  return async (context: TaskHandlerContext): Promise<Record<string, unknown>> => {
    const paperId = readPaperId(context);

    // Workspace isolation: the paper must be saved in the task's workspace.
    const link = await deps.findPaper(context.workspaceId, paperId);
    if (!link) throw new Error("Paper is not available in this workspace.");

    const config = await deps.resolveConfig(context.workspaceId);
    const client = deps.createClient(config);

    const fullText = await deps.loadFullText(paperId, context.workspaceId);
    const source = fullText?.trim()
      ? fullText
      : [link.paper.title, link.paper.abstract ?? ""].filter((part) => part.trim()).join("\n\n");

    const chunks = chunkText(source, { maxChars: 4_000, overlap: 200, maxChunks: 100 });
    if (chunks.length === 0) throw new Error("Paper has no text to embed.");

    await context.reportProgress(5, `preparing ${chunks.length} chunk(s)`);
    const vectors = await client.embedBatch(chunks, {
      onProgress: (done, total) => {
        const percent = 5 + Math.round((done / total) * 90);
        void context.reportProgress(percent, `embedded ${done}/${total} chunk(s)`);
      }
    });
    await context.reportProgress(100, `embedded ${vectors.length} chunk(s)`);

    // Vectors intentionally discarded here: see the persistence decision in
    // EMBEDDING_ARCHITECTURE.md. Only a digest leaves this handler.
    return {
      model: config.model,
      dimensions: config.dimensions,
      chunks: vectors.length,
      vectorsChecksum: vectorsChecksum(vectors)
    };
  };
}

export const embeddingGenerateHandler: TaskHandler = createEmbeddingTaskHandler();

/** Handlers this feature registers with the P1-T05 worker. */
export const EMBEDDING_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  [EMBEDDING_TASK_TYPE]: embeddingGenerateHandler
};
