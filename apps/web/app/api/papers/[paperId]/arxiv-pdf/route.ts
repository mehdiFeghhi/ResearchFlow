import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { getEnv } from "@/lib/env";
import { safeFetchUrl } from "@/lib/safe-fetch-url";

async function GETHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;

  if (!(await canAccessPaperForUser(user.id, user.workspaceId, paperId))) {
    return new Response("Paper not found", { status: 404 });
  }

  const paper = await prisma.paper.findUnique({ where: { id: paperId } });

  if (!paper?.arxivId) {
    return new Response("Paper not found", { status: 404 });
  }

  const pdfRes = await safeFetchUrl(
    `https://arxiv.org/pdf/${paper.arxivId}`,
    { headers: { "User-Agent": "PaperViewer/1.0" } },
    {
      timeoutMs: 60_000,
      allowedPorts: [80, 443],
      maxResponseBytes: getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024
    }
  );

  if (!pdfRes.ok || !pdfRes.body) {
    return new Response("Failed to fetch PDF from arXiv", { status: 502 });
  }

  return new Response(pdfRes.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store"
    }
  });
}

export const GET = withApiCorrelation(GETHandler);
