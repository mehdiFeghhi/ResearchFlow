import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { requireCurrentUser } from "@/lib/auth";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const MAX_NAME_LENGTH = 80;

/** Update the current user's own profile (display name). */
async function POSTHandler(request: Request) {
  let user;
  try {
    user = await requireCurrentUser();
  } catch {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { name?: unknown } | null;
  if (!body || typeof body.name !== "string") {
    return Response.json({ error: "name required" }, { status: 400 });
  }

  const name = body.name.trim().slice(0, MAX_NAME_LENGTH);
  await prisma.user.update({
    where: { id: user.id },
    // An emptied field reverts to showing the email everywhere.
    data: { name: name.length > 0 ? name : null }
  });

  return Response.json({ ok: true, name: name.length > 0 ? name : null });
}

export const POST = withApiCorrelation(POSTHandler);
