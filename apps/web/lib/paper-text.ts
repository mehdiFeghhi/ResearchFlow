import { prisma } from "@paper-viewer/db";
import { extractPdfText } from "@/lib/pdf-extract";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { readWorkspacePdf } from "@/lib/private-storage";
import { safeFetchUrl } from "@/lib/safe-fetch-url";

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

const FETCH_TIMEOUT_MS = 20_000;
// PaperFileExtract is only a cache, so over-long text is truncated before being
// stored; this call still returns the complete text
const CACHE_MAX_CHARS = 100_000;

async function readAllBytes(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array | null> {
  if (!body) {
    return null;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      chunks.push(value);
    }
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : null;
}

/** Read the public arXiv source through the centralized SSRF layer. */
async function downloadBytes(url: string): Promise<Uint8Array | null> {
  const res = await safeFetchUrl(
    url,
    {
      headers: { "User-Agent": "PaperViewer/1.0" },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
    },
    { timeoutMs: FETCH_TIMEOUT_MS }
  );
  if (!res.ok) {
    return null;
  }
  return readAllBytes(res.body);
}

/**
 * Single entry point for fetching a paper's full text. Order:
 *   workspace-scoped PaperFileExtract cache → workspace-owned private PDF →
 *   arXiv(https, public source) → extractPdfText(unpdf) → cache → return.
 *
 * P1/D-06: the workspaceId is MANDATORY. Both the cache key and the byte lookup
 * are scoped to it, so a cached extraction of one workspace's private upload
 * can never be read from another workspace. The legacy global Paper.blobUrl is
 * never used as a byte source.
 */
export async function getPaperText(paperId: string, workspaceId: string): Promise<string | null> {
  if (!workspaceId) {
    return null;
  }
  const where = { ownerWorkspaceId_paperId: { ownerWorkspaceId: workspaceId, paperId } };
  try {
    const cached = await prisma.paperFileExtract.findUnique({ where });
    if (cached) {
      log.debug(LOG_EVENTS.EXTRACTION_COMPLETED, {
        message: "Using cached paper text",
        resourceType: "Paper",
        resourceId: paperId,
        workspaceId,
        operation: "getPaperText",
        metadata: { source: "cache", characters: cached.textContent.length }
      });
      return cached.textContent;
    }

    const paper = await prisma.paper.findUnique({
      where: { id: paperId },
      select: { arxivId: true }
    });
    if (!paper) {
      return null;
    }

    // Private, workspace-owned bytes first; arXiv is a public fallback source.
    const stored = await readWorkspacePdf({ workspaceId, paperId });
    const source = stored ? "private-storage" : paper.arxivId ? "arxiv" : "none";
    const bytes = stored?.bytes ?? (paper.arxivId ? await downloadBytes(`https://arxiv.org/pdf/${paper.arxivId}`) : null);
    if (!bytes) {
      log.info(LOG_EVENTS.EXTRACTION_FAILED, {
        message: "No readable PDF bytes are available for this paper",
        resourceType: "Paper",
        resourceId: paperId,
        workspaceId,
        operation: "getPaperText",
        metadata: { source, arxivAvailable: Boolean(paper.arxivId) }
      });
      return null;
    }

    let text: string;
    try {
      // Text extracted from some PDFs contains NUL characters, which Postgres's
      // UTF8 encoding rejects outright
      text = (await extractPdfText(bytes, { paperId, workspaceId, operation: "getPaperText" })).replaceAll("\u0000", "");
    } catch (error) {
      log.warn(LOG_EVENTS.EXTRACTION_FAILED, {
        message: "PDF text extraction failed; treating the paper as unreadable",
        resourceType: "Paper",
        resourceId: paperId,
        workspaceId,
        operation: "getPaperText",
        error,
        metadata: { source }
      });
      return null;
    }
    if (!text.trim()) {
      log.warn(LOG_EVENTS.EXTRACTION_OCR_REQUIRED, {
        message: "PDF extraction produced empty text; OCR may be required",
        resourceType: "Paper",
        resourceId: paperId,
        workspaceId,
        operation: "getPaperText",
        metadata: { source }
      });
      return null;
    }

    const textContent = text.slice(0, CACHE_MAX_CHARS);
    try {
      await prisma.paperFileExtract.upsert({
        where,
        update: { textContent },
        create: { paperId, ownerWorkspaceId: workspaceId, textContent }
      });
    } catch {
      // A failed cache write does not affect this call's result.
    }

    return text;
  } catch {
    return null;
  }
}
