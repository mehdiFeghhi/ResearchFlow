import { withApiCorrelation } from "@/lib/logging/http";
import { createHash } from "node:crypto";
import { validatePdfUpload } from "@paper-viewer/core/upload-validation";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getEnv } from "@/lib/env";
import { persistS3PaperFileReplacement } from "@/lib/paper-file-replacement";
import { storePrivatePdf } from "@/lib/private-storage";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { enqueuePaperFileProcessing } from "@/lib/documents/document-lifecycle";
import { bodyErrorResponse, readFormDataBody } from "@/lib/http/request-body";
import { maxPdfUploadBytes } from "@/lib/http/body-limits";

type Params = { params: Promise<{ workspaceId: string }> };

/**
 * P1/D-06: replace the owning workspace's private PDF. Only OWNER/ADMIN of the
 * owning workspace may do this. Old object versions and derived caches are
 * invalidated after the new private object is stored.
 */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) {
    return resolved.error;
  }
  const { context } = resolved;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const maxBytes = getEnv().MAX_PDF_UPLOAD_MB * 1024 * 1024;
  const formResult = await readFormDataBody(request, {
    maxBytes: maxPdfUploadBytes(getEnv().MAX_PDF_UPLOAD_MB)
  });
  if (!formResult.ok) return bodyErrorResponse(formResult);
  const formData = formResult.value;
  const paperIdValue = formData.get("paperId");
  const file = formData.get("file");
  if (typeof paperIdValue !== "string" || !(file instanceof File)) {
    return Response.json({ error: "paperId and file are required" }, { status: 400 });
  }
  if (file.size > maxBytes) {
    return Response.json({ error: "PDF exceeds the configured size limit." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validatePdfUpload({
    fileName: file.name,
    contentType: file.type,
    maxBytes,
    bytes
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

  let paperFileId: string | undefined;
  let documentProcessing: { state: string } = { state: "STORAGE_UNSUPPORTED" };
  if (stored.backend === "s3") {
    // Content-addressed keys can already have a PaperFile row. Reuse it rather
    // than creating a duplicate that the unique index would reject; a
    // concurrent unique conflict is reconciled against the committed row.
    const replacement = await persistS3PaperFileReplacement({
      workspaceId,
      paperId: paperIdValue,
      objectKey: stored.objectKey,
      fileName: file.name,
      contentType: "application/pdf",
      byteLength: bytes.byteLength,
      sha256,
      status: "ready"
    });
    paperFileId = replacement.paperFileId;
    try {
      documentProcessing = await enqueuePaperFileProcessing(prisma, {
        workspaceId,
        paperId: paperIdValue,
        paperFileId: replacement.paperFileId,
        createdById: context.user.id
      });
    } catch {
      // The replacement remains valid; bounded backfill is the recovery path.
      documentProcessing = { state: "ENQUEUE_FAILED" };
    }
  } else {
    // T3-6/D-T36-04 — a Blob-only replacement must not silently discard a
    // canonical S3 source that retained DocumentVersions still reference. The
    // restrictive FK would reject the delete anyway; report the boundary.
    const referencedVersions = await prisma.documentVersion.count({
      where: {
        workspaceId,
        paperId: paperIdValue,
        paperFile: { ownerWorkspaceId: workspaceId }
      }
    });
    if (referencedVersions > 0) {
      return Response.json(
        {
          error: "document_processing_requires_s3",
          message:
            "This paper has retained document versions that reference its S3 source. Replacing it with a Blob-only object is not supported by T3-6."
        },
        { status: 409 }
      );
    }
    await prisma.$transaction(async (tx) => {
      // The Blob pathname is content-addressed too. Keep the existing cache
      // when the same bytes are already the current content; otherwise the
      // stored extract belongs to superseded content.
      const current = await tx.paperFile.findFirst({
        where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue },
        orderBy: { createdAt: "desc" },
        select: { sha256: true }
      });
      const contentUnchanged = current ? current.sha256 === sha256 : link.blobUrl === stored.reference;
      if (!contentUnchanged) {
        await tx.paperFileExtract.deleteMany({
          where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue }
        });
      }
      await tx.workspacePaper.update({
        where: { workspaceId_paperId: { workspaceId, paperId: paperIdValue } },
        data: { blobUrl: stored.reference }
      });
      await tx.paperFile.deleteMany({ where: { ownerWorkspaceId: workspaceId, paperId: paperIdValue } });
    });
  }

  // The object key is (workspace, paper, content hash). Identical bytes
  // therefore address the *same* object, and a concurrent writer may already
  // have published a reference to it. Deleting a superseded key after commit
  // would be an unsafe check-then-delete race: the "previous" row can be gone,
  // but an in-flight writer can still commit a reference to that key.
  //
  // Retain the superseded object instead. A future reconciliation job must
  // enumerate workspace objects, compare them with current PaperFile rows and
  // apply an age grace period before deleting zero-reference objects. Never
  // delete here, including on metadata failure after a successful object write.
  return Response.json(
    paperFileId
      ? { ok: true, paperFileId, documentProcessing }
      : { ok: true, documentProcessing }
  );
}

export const POST = withApiCorrelation(POSTHandler);
