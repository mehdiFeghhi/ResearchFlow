import { createHash } from "node:crypto";
import { validatePdfUpload } from "@paper-viewer/core/upload-validation";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getEnv } from "@/lib/env";
import { deletePrivatePdf, storePrivatePdf } from "@/lib/private-storage";
import { canMutatePaperForUser } from "@/lib/paper-access";

type Params = { params: Promise<{ workspaceId: string }> };

/**
 * P1/D-06: replace the owning workspace's private PDF. Only OWNER/ADMIN of the
 * owning workspace may do this. Old object versions and derived caches are
 * invalidated after the new private object is stored.
 */
export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const formData = await request.formData().catch(() => null);
  const paperIdValue = formData?.get("paperId");
  const file = formData?.get("file");
  if (typeof paperIdValue !== "string" || !(file instanceof File)) {
    return Response.json({ error: "paperId and file are required" }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validatePdfUpload({
    fileName: file.name,
    contentType: file.type,
    byteLength: bytes.byteLength,
    maxBytes: getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024
  });
  if (!validation.ok) {
    return Response.json({ error: validation.reason }, { status: 400 });
  }

  // WorkspacePaper is the tenant anchor; a non-member paper id is a 404.
  const link = await prisma.workspacePaper.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId: paperIdValue } }
  });
  if (!link || !(await canMutatePaperForUser(context.user.id, workspaceId, paperIdValue))) {
    return Response.json({ error: "Paper not found" }, { status: 404 });
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const stored = await storePrivatePdf({ workspaceId, paperId: paperIdValue, sha256, bytes });
  const previous = await prisma.paperFile.findFirst({
    where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue },
    orderBy: { createdAt: "desc" }
  });

  await prisma.$transaction(async (tx) => {
    await tx.paperFileExtract.deleteMany({ where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue } });
    if (stored.backend === "s3") {
      await tx.paperFile.create({
        data: {
          paperId: paperIdValue,
          ownerWorkspaceId: workspaceId,
          objectKey: stored.objectKey,
          fileName: file.name,
          contentType: "application/pdf",
          byteLength: bytes.byteLength,
          sha256,
          status: "ready"
        }
      });
      await tx.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId, paperId: paperIdValue } },
        data: { blobUrl: null }
      });
    } else {
      await tx.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId, paperId: paperIdValue } },
        data: { blobUrl: stored.reference }
      });
      await tx.paperFile.deleteMany({ where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue } });
    }
  });

  if (previous) {
    await deletePrivatePdf({ backend: "s3", objectKey: previous.objectKey });
  } else if (link.blobUrl) {
    try {
      await deletePrivatePdf({ backend: "blob", reference: link.blobUrl });
    } catch {
      // Best-effort cleanup of the superseded private object.
    }
  }

  return Response.json({ ok: true });
}
