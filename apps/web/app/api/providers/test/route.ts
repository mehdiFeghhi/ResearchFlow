import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { PROVIDER_CATALOG, isExecutableProvider, isProviderKind } from "@paper-viewer/core/providers";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import {
  assertUrlPolicyForDraft,
  discoverProviderModels,
  logProviderFailure,
  ProviderConnectionError
} from "@/lib/providers/connections";
import { providerErrorResponse } from "@/lib/providers/auth";
import { getSessionPayload } from "@/lib/session";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

/** Draft connection test before saving: validates destination policy and performs a real models check. */
async function POSTHandler(request: Request) {
  const session = await getSessionPayload();
  if (!session?.userId) return Response.json({ error: "Authentication required" }, { status: 401 });

  // Draft connection tests can reach loopback model servers. Only verified
  // workspace administrators may exercise them; an unverified signup session
  // must never be able to probe host services.
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { emailVerifiedAt: true, disabledAt: true }
  });
  if (!user || user.disabledAt) {
    return Response.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!user.emailVerifiedAt) {
    return Response.json({ error: "Verify your email address first" }, { status: 403 });
  }
  const adminMembership = await prisma.workspaceMembership.findFirst({
    where: {
      userId: session.userId,
      status: "ACTIVE",
      role: { in: ["owner", "admin"] },
      workspace: { status: "ACTIVE", deletedAt: null }
    },
    select: { id: true }
  });
  if (!adminMembership) {
    return Response.json(
      { error: "Workspace administrator access is required to test providers" },
      { status: 403 }
    );
  }

  const limit = accountFlowLimiter.consume("provider:test:ip", clientIp(request), 60, 15 * 60 * 1000);
  if (!limit.allowed) {
    return Response.json({ error: "Too many provider requests" }, { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    provider?: unknown;
    baseUrl?: unknown;
    apiKey?: unknown;
    model?: unknown;
  } | null;
  try {
    if (!body || !isProviderKind(body.provider)) {
      throw new ProviderConnectionError(400, "INVALID_PROVIDER", "Unsupported provider");
    }
    if (!isExecutableProvider(body.provider)) {
      throw new ProviderConnectionError(400, "PROVIDER_NOT_EXECUTABLE", `${PROVIDER_CATALOG[body.provider].label} is cataloged but not enabled in this gateway build`);
    }
    const rawUrl = typeof body.baseUrl === "string" && body.baseUrl.trim() ? body.baseUrl.trim() : PROVIDER_CATALOG[body.provider].defaultBaseUrl;
    const baseUrl = assertUrlPolicyForDraft(body.provider, rawUrl);
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (PROVIDER_CATALOG[body.provider].requiresApiKey && !apiKey) {
      throw new ProviderConnectionError(400, "API_KEY_REQUIRED", "Enter the API key to test this provider");
    }
    const model = typeof body.model === "string" ? body.model.trim() : "";
    const result = await discoverProviderModels({ provider: body.provider, baseUrl, apiKey, model: model || null });
    if (!result.ok) logProviderFailure(new Error(result.message), { provider: body.provider, status: result.status });
    return Response.json(result, { status: 200, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return providerErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
