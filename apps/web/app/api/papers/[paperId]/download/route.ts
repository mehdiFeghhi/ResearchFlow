import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { createHash } from "node:crypto";
import { z } from "zod";
import { requireCurrentUser } from "@/lib/auth";
import { storePrivatePdf } from "@/lib/private-storage";
import { getEnv } from "@/lib/env";
import { safeFetchUrl } from "@/lib/safe-fetch-url";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { enqueuePaperFileProcessing } from "@/lib/documents/document-lifecycle";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const downloadSchema = z.object({ arxivId: z.string().min(1) });

/** First-download-from-arXiv: the resulting object is private and workspace-owned. */
async function POSTHandler(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;

  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value;
  const parsed = downloadSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed" }, { status: 400 });
  }

  const workspacePaper = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId } }
  });
  if (!workspacePaper) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const [existingFile, existingReference] = await Promise.all([
    prisma.paperFile.findFirst({ where: { ownerWorkspaceId: user.workspaceId, paperId } }),
    prisma.workspacePaper.findUnique({
      where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId } },
      select: { blobUrl: true }
    })
  ]);
  if (existingFile || existingReference?.blobUrl) {
    const documentProcessing = existingFile
      ? await enqueuePaperFileProcessing(prisma, {
          workspaceId: user.workspaceId,
          paperId,
          paperFileId: existingFile.id,
          createdById: user.id
        }).catch(() => ({ state: "ENQUEUE_FAILED" as const }))
      : { state: "STORAGE_UNSUPPORTED" as const };
    return Response.json({ ok: true, message: "PDF already downloaded", documentProcessing });
  }

  const pdfResponse = await safeFetchUrl(
    `https://arxiv.org/pdf/${parsed.data.arxivId}`,
    {},
    {
      timeoutMs: 60_000,
      allowedPorts: [80, 443],
      maxResponseBytes: getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024
    }
  );
  if (!pdfResponse.ok) {
    return Response.json({ error: `Failed to download PDF: ${pdfResponse.status}` }, { status: 502 });
  }

  const bytes = new Uint8Array(await pdfResponse.arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const stored = await storePrivatePdf({
    workspaceId: user.workspaceId,
    paperId,
    sha256,
    bytes
  });

  let documentProcessing: { state: string } = { state: "STORAGE_UNSUPPORTED" };
  if (stored.backend === "s3") {
    const createdFile = await prisma.paperFile.create({
      data: {
        paperId,
        ownerWorkspaceId: user.workspaceId,
        objectKey: stored.objectKey,
        fileName: `${parsed.data.arxivId}.pdf`,
        contentType: "application/pdf",
        byteLength: bytes.byteLength,
        sha256,
        status: "ready"
      }
    });
    documentProcessing = await enqueuePaperFileProcessing(prisma, {
      workspaceId: user.workspaceId,
      paperId,
      paperFileId: createdFile.id,
      createdById: user.id
    }).catch(() => ({ state: "ENQUEUE_FAILED" }));
  } else {
    await prisma.workspacePaper.update({
      where: { workspaceId_paperId: { workspaceId: user.workspaceId, paperId } },
      data: { blobUrl: stored.reference }
    });
  }

  return Response.json({ ok: true, documentProcessing });
}

export const POST = withApiCorrelation(POSTHandler);
