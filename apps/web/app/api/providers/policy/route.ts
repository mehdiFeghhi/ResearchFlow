import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { isInferencePolicy } from "@paper-viewer/core/providers";
import { ProviderConnectionError } from "@/lib/providers/connections";
import { providerErrorResponse } from "@/lib/providers/auth";
import { getSessionPayload } from "@/lib/session";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

async function PATCHHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as { inferencePolicy?: unknown } | null;
  try {
    if (!body || !isInferencePolicy(body.inferencePolicy)) {
      throw new ProviderConnectionError(400, "INVALID_POLICY", "Unsupported inference policy");
    }
    await prisma.user.update({
      where: { id: session.userId },
      data: { inferencePolicy: body.inferencePolicy }
    });
    return Response.json({ inferencePolicy: body.inferencePolicy }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return providerErrorResponse(error);
  }
}

export const PATCH = withApiCorrelation(PATCHHandler);
