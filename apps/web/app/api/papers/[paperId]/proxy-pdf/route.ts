import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { getEnv } from "@/lib/env";
import { safeFetchUrl, SafeFetchError } from "@/lib/safe-fetch-url";

const ACCEPTED_PDF_TYPES = new Set(["application/pdf", "application/octet-stream"]);

function isPdfContentType(value: string | null): boolean {
  if (!value) return false;
  return ACCEPTED_PDF_TYPES.has(value.split(";")[0]!.trim().toLowerCase());
}

async function GETHandler(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;

  if (!(await canAccessPaperForUser(user.id, user.workspaceId, paperId))) {
    return new Response("No PDF URL for this paper", { status: 404 });
  }

  const paper = await prisma.paper.findUnique({ where: { id: paperId } });

  if (!paper?.pdfUrl) {
    return new Response("No PDF URL for this paper", { status: 404 });
  }

  // P1-T03: paper.pdfUrl is user/feed supplied — validate, pin, and re-check
  // every redirect hop before streaming it to the browser.
  let pdfRes: Response;
  try {
    pdfRes = await safeFetchUrl(
      paper.pdfUrl,
      {
        headers: { "User-Agent": "PaperViewer/1.0" },
        redirect: "follow"
      },
      {
        timeoutMs: 60_000,
        allowedPorts: [80, 443],
        maxResponseBytes: getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024
      }
    );
  } catch (error) {
    if (error instanceof SafeFetchError) {
      return new Response("PDF source is not permitted or unavailable", { status: 502 });
    }
    return new Response("Failed to fetch PDF from source", { status: 502 });
  }

  if (!pdfRes.ok || !pdfRes.body) {
    return new Response("Failed to fetch PDF from source", { status: 502 });
  }
  if (!isPdfContentType(pdfRes.headers.get("content-type"))) {
    await pdfRes.body.cancel().catch(() => undefined);
    return new Response("Source did not return a PDF", { status: 502 });
  }

  return new Response(pdfRes.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store"
    }
  });
}

export const GET = withApiCorrelation(GETHandler);
