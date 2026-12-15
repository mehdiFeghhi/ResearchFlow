import { prisma } from "@paper-viewer/db";
import { isInferencePolicy } from "@paper-viewer/core/providers";
import { ProviderConnectionError } from "@/lib/providers/connections";
import { providerErrorResponse } from "@/lib/providers/auth";
import { getSessionPayload } from "@/lib/session";

export async function PATCH(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { inferencePolicy?: unknown } | null;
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
