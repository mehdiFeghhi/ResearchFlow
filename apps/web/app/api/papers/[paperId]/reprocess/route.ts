import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { canProcessPaperForUser } from "@/lib/paper-access";
import { reprocessDocument } from "@/lib/documents/document-lifecycle";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

type Params = { params: Promise<{ paperId: string }> };

const bodySchema = z
  .object({
    force: z.boolean().optional(),
    requestId: z.string().trim().min(1).max(200).optional()
  })
  .strict();

/**
 * T3-6/D-T36-02/06 — explicit reprocessing.
 *
 * WORKSPACE OWNER/ADMIN and a PRIVATE resource's owner may initiate a
 * reprocess. Ordinary WORKSPACE members, PRIVATE non-owners and foreign
 * Workspaces are denied. The service decides same-byte vs new-byte semantics,
 * idempotency, and forced-vs-duplicate behavior; this route only maps it to a
 * deterministic response. It never deletes a previous generation.
 */
async function POSTHandler(request: Request, { params }: Params) {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const { paperId } = await params;
  const access = await canProcessPaperForUser(
    user.id,
    user.workspaceId,
    paperId,
    "reprocess"
  );
  if (!access.ok) {
    return Response.json(
      { error: access.reason === "NOT_FOUND" ? "Paper not found" : "Forbidden" },
      { status: access.status }
    );
  }

  const jsonBody = await readJsonBody(request, {
    maxBytes: SMALL_FORM_MAX_BYTES,
    allowEmpty: true
  });
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = bodySchema.safeParse(jsonBody.value ?? {});
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  const result = await reprocessDocument(prisma, {
    workspaceId: user.workspaceId,
    paperId,
    userId: user.id,
    force: parsed.data.force === true,
    ...(parsed.data.requestId ? { requestId: parsed.data.requestId } : {})
  });

  const headers = {
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache"
  };

  if (result.state === "STORAGE_UNSUPPORTED") {
    return Response.json(
      {
        ok: false,
        error: "document_processing_requires_s3",
        message:
          "Document processing requires a canonical S3-compatible PaperFile source. This paper has no eligible source object.",
        ...result
      },
      { status: 409, headers }
    );
  }

  if (result.state === "IN_PROGRESS") {
    return Response.json(
      {
        ok: false,
        error: "reprocess_in_progress",
        message: "A processing attempt is already in progress for this document version.",
        ...result
      },
      { status: 409, headers }
    );
  }

  return Response.json(
    {
      ok: true,
      ...result
    },
    { status: result.state === "QUEUED" ? 202 : 200, headers }
  );
}

export const POST = withApiCorrelation(POSTHandler);
