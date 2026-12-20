import { withApiCorrelation } from "@/lib/logging/http";
import { isReadingState } from "@paper-viewer/core/paper-status";
import { prisma } from "@paper-viewer/db";
import { redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { canMutatePaperForUser } from "@/lib/paper-access";
import { bodyErrorResponse, readFormDataBody, readJsonBody } from "@/lib/http/request-body";
import { SMALL_FORM_MAX_BYTES } from "@/lib/http/body-limits";

async function POSTHandler(request: Request, { params }: { params: Promise<{ paperId: string }> }) {
  const user = await requireCurrentUser();
  const { paperId } = await params;

  // JSON is the interactive path (inline chips, no page reload); the form
  // fallback stays for plain <form> posts and finishes with a redirect.
  const isJson = (request.headers.get("content-type") ?? "").includes("application/json");
  let state = "";
  if (isJson) {
    const jsonBody = await readJsonBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
    if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
    const body = jsonBody.value as { state?: unknown } | null;
    state = typeof body?.state === "string" ? body.state : "";
  } else {
    const formBody = await readFormDataBody(request, { maxBytes: SMALL_FORM_MAX_BYTES });
    if (!formBody.ok) return bodyErrorResponse(formBody);
    const formData = formBody.value;
    state = formData.get("state")?.toString() ?? "";
  }

  if (!isReadingState(state)) {
    return new Response("Invalid reading state", { status: 400 });
  }

  if (!(await canMutatePaperForUser(user.id, user.workspaceId, paperId))) {
    return new Response("Paper not found", { status: 404 });
  }

  await prisma.readingStateRecord.upsert({
    where: {
      workspaceId_paperId_userId: {
        workspaceId: user.workspaceId,
        paperId,
        userId: user.id
      }
    },
    update: { state },
    create: {
      workspaceId: user.workspaceId,
      paperId,
      userId: user.id,
      state
    }
  });

  if (isJson) {
    return Response.json({ state });
  }
  redirect(`/papers/${paperId}`);
}

export const POST = withApiCorrelation(POSTHandler);
