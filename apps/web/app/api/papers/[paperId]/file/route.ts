import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { getCurrentUser } from "@/lib/auth";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { livePdfPath } from "@/lib/paper-pdf";
import {
  openWorkspacePdf,
  resolveWorkspacePdfSource,
  type WorkspacePdfSource
} from "@/lib/private-storage";
import {
  formatContentRange,
  formatUnsatisfiedRange,
  parseRangeHeader
} from "@/lib/pdf-http";

/**
 * P1/D-06 + M7: the only PDF read path. Every byte comes from private,
 * workspace-owned storage after session + workspace membership checks. The
 * legacy global Paper.blobUrl is never read here; a legacy public URL cannot be
 * used to retrieve a document. No storage URL is returned to the client.
 *
 * M7 adds real HTTP byte-range delivery so pdf.js can stream and seek a private
 * PDF instead of buffering the whole object. Authorization runs before the
 * Range header is even inspected, so a range request cannot bypass it.
 */

function safeFileName(fileName: string): string {
  return fileName.replaceAll('"', "").replaceAll("\r", "").replaceAll("\n", "");
}

function baseHeaders(source: WorkspacePdfSource): Headers {
  return new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${safeFileName(source.fileName)}"`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff"
  });
}

function storageUnavailable(): Response {
  return new Response("PDF storage is temporarily unavailable", {
    status: 503,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function missingObject(error: unknown): boolean {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  return name === "NoSuchKey" || name === "NotFound" || name === "NoSuchVersion";
}

async function liveFallback(paperId: string): Promise<Response> {
  // No pinned private copy: fall back to the application's own live proxy
  // routes (same origin, re-authenticated, SSRF-validated). Never expose a
  // storage URL or a legacy public object URL.
  const paper = await prisma.paper.findUnique({
    where: { id: paperId },
    select: { id: true, arxivId: true, pdfUrl: true }
  });
  const live = paper ? livePdfPath(paper) : null;
  return live
    ? new Response(null, { status: 307, headers: { Location: live, "Cache-Control": "no-store" } })
    : new Response("PDF not found", { status: 404 });
}

async function handle(
  request: Request,
  params: Promise<{ paperId: string }>,
  headOnly: boolean
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("Authentication required", { status: 401 });
  }

  const { paperId } = await params;

  // Digest/shared papers are previewable before being saved; that check is
  // scoped to the resolved workspace id, never a client-supplied one.
  if (!(await canAccessPaperForUser(user.id, user.workspaceId, paperId))) {
    return new Response("PDF not found", { status: 404 });
  }

  let source: WorkspacePdfSource | null;
  try {
    source = await resolveWorkspacePdfSource({ workspaceId: user.workspaceId, paperId });
  } catch {
    return storageUnavailable();
  }

  if (!source) {
    return liveFallback(paperId);
  }

  const headers = baseHeaders(source);
  const totalLength = source.byteLength;

  // HEAD advertises the full representation; a Range header on HEAD is ignored
  // rather than answered with a body that does not exist.
  if (headOnly) {
    headers.set("Content-Length", String(totalLength));
    return new Response(null, { status: 200, headers });
  }

  const parsed = parseRangeHeader(request.headers.get("range"), totalLength);
  if (parsed.kind === "invalid" || parsed.kind === "unsatisfiable") {
    headers.set("Content-Range", formatUnsatisfiedRange(totalLength));
    headers.set("Content-Length", "0");
    return new Response(null, { status: 416, headers });
  }

  const range = parsed.kind === "partial" ? parsed.range : undefined;

  let opened;
  try {
    opened = await openWorkspacePdf({
      workspaceId: user.workspaceId,
      paperId,
      source,
      ...(range ? { range } : {})
    });
  } catch (error) {
    return missingObject(error)
      ? new Response("PDF not found", {
          status: 404,
          headers: { "Cache-Control": "private, no-store" }
        })
      : storageUnavailable();
  }

  if (!opened) {
    return new Response("PDF not found", {
      status: 404,
      headers: { "Cache-Control": "private, no-store" }
    });
  }

  if (range) {
    headers.set("Content-Range", formatContentRange(range, totalLength));
    headers.set("Content-Length", String(range.end - range.start + 1));
  } else {
    headers.set("Content-Length", String(totalLength));
  }

  return new Response(opened.stream, { status: range ? 206 : 200, headers });
}

async function GETHandler(
  request: Request,
  { params }: { params: Promise<{ paperId: string }> }
) {
  return handle(request, params, false);
}

async function HEADHandler(
  _request: Request,
  { params }: { params: Promise<{ paperId: string }> }
) {
  return handle(_request, params, true);
}

export const GET = withApiCorrelation(GETHandler);
export const HEAD = withApiCorrelation(HEADHandler);
