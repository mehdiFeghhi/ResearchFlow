import { prisma } from "@paper-viewer/db";
import { getCurrentUser } from "@/lib/auth";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { livePdfPath } from "@/lib/paper-pdf";
import { readWorkspacePdf } from "@/lib/private-storage";

/**
 * P1/D-06: the only PDF read path. Every byte comes from private,
 * workspace-owned storage after session + workspace membership checks. The
 * legacy global Paper.blobUrl is never read here; a legacy public URL cannot be
 * used to retrieve a document. No storage URL is returned to the client.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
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

  const stored = await readWorkspacePdf({ workspaceId: user.workspaceId, paperId });
  if (stored) {
    const safeName = stored.fileName.replaceAll('"', "").replaceAll("\r", "").replaceAll("\n", "");
    return new Response(Buffer.from(stored.bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeName}"`,
        "Cache-Control": "private, no-store"
      }
    });
  }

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
