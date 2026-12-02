import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { canAccessPaperForUser } from "@/lib/paper-access";
import { safeFetchUrl } from "@/lib/safe-fetch-url";

export async function GET(_request: Request, { params }: { params: Promise<{ paperId: string }> }) {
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
  const pdfRes = await safeFetchUrl(
    paper.pdfUrl,
    {
      headers: { "User-Agent": "PaperViewer/1.0" },
      redirect: "follow"
    },
    { timeoutMs: 60_000 }
  );

  if (!pdfRes.ok || !pdfRes.body) {
    return new Response("Failed to fetch PDF from source", { status: 502 });
  }

  return new Response(pdfRes.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store"
    }
  });
}
