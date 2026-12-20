import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { resolveProviderConfig } from "@/lib/galaxy/config";
import { parseProviderSlug } from "@/lib/galaxy/registry";
import { createWorkspaceRegistry } from "@/lib/galaxy/workspace-registry";
import { encryptApiKey, normalizeLlmDestination } from "@/lib/llm-key-store";
import { PROVIDER_SLUGS } from "@/lib/galaxy/types";
import type { WorkspaceProviderConfigRow } from "@/lib/galaxy/types";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string; provider: string }> };

const NO_STORE = { "cache-control": "no-store" };

async function PUTHandler(request: Request, { params }: Params) {
  const { workspaceId, provider: providerParam } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const context = resolved.context;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }
  const providerId = parseProviderSlug(providerParam);
  if (!providerId) {
    return Response.json({ error: "Unknown provider", code: "INVALID_PROVIDER" }, { status: 400 });
  }
  if (providerId === "INTERNAL") {
    return Response.json(
      { error: "The internal Library provider cannot be disabled", code: "NOT_CONFIGURABLE" },
      { status: 400, headers: NO_STORE }
    );
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    enabled?: unknown;
    cacheEnabled?: unknown;
    cacheTtlHours?: unknown;
    apiKey?: unknown;
    licenseAcknowledged?: unknown;
  } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }
  const slug = PROVIDER_SLUGS[providerId];
  const existing = await prisma.galaxyProviderConfig.findUnique({
    where: { workspaceId_provider: { workspaceId, provider: slug } }
  });
  const existingRows: WorkspaceProviderConfigRow[] = existing
    ? [
        {
          provider: existing.provider,
          enabled: existing.enabled,
          cacheEnabled: existing.cacheEnabled,
          cacheTtlHours: existing.cacheTtlHours,
          apiKeyEnvelope: existing.apiKeyEnvelope,
          apiKeyDestination: existing.apiKeyDestination,
          licenseAcknowledgedAt: existing.licenseAcknowledgedAt
        }
      ]
    : [];
  const baseResolved = resolveProviderConfig(providerId, {
    env: process.env,
    workspaceRows: existingRows
  });

  const updates: {
    enabled?: boolean | null;
    cacheEnabled?: boolean | null;
    cacheTtlHours?: number | null;
    apiKeyEnvelope?: string | null;
    apiKeyDestination?: string | null;
    licenseAcknowledgedAt?: Date | null;
    updatedById?: string;
  } = {};

  if (typeof body.enabled === "boolean") {
    updates.enabled = body.enabled;
  }
  if (typeof body.cacheEnabled === "boolean") {
    updates.cacheEnabled = body.cacheEnabled;
  }
  if (body.cacheTtlHours === null) {
    updates.cacheTtlHours = null;
  } else if (body.cacheTtlHours !== undefined) {
    if (
      typeof body.cacheTtlHours !== "number" ||
      !Number.isInteger(body.cacheTtlHours) ||
      body.cacheTtlHours < 1 ||
      body.cacheTtlHours > 720
    ) {
      return Response.json(
        { error: "Validation failed", code: "INVALID_CACHE_TTL" },
        { status: 400 }
      );
    }
    updates.cacheTtlHours = body.cacheTtlHours;
  }

  if (body.licenseAcknowledged === true) {
    updates.licenseAcknowledgedAt = existing?.licenseAcknowledgedAt ?? new Date();
  } else if (body.licenseAcknowledged === false) {
    updates.licenseAcknowledgedAt = null;
  }

  const envAck =
    providerId === "SEMANTIC_SCHOLAR" &&
    (process.env.GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED ?? "").trim().toLowerCase() === "true";
  const willAck =
    envAck ||
    body.licenseAcknowledged === true ||
    Boolean(existing?.licenseAcknowledgedAt);
  const enabling = body.enabled === true || (body.enabled === undefined && baseResolved.enabled === false && existing?.enabled === true);
  if (
    providerId === "SEMANTIC_SCHOLAR" &&
    (body.enabled === true || enabling) &&
    !willAck
  ) {
    return Response.json(
      {
        error: "Semantic Scholar requires explicit license acknowledgement before enabling.",
        code: "LICENSE_ACKNOWLEDGEMENT_REQUIRED"
      },
      { status: 400, headers: NO_STORE }
    );
  }

  if (body.apiKey === null || body.apiKey === "") {
    updates.apiKeyEnvelope = null;
    updates.apiKeyDestination = null;
  } else if (typeof body.apiKey === "string") {
    const trimmed = body.apiKey.trim();
    if (!trimmed || trimmed.length > 500) {
      return Response.json(
        { error: "Validation failed", code: "INVALID_API_KEY" },
        { status: 400, headers: NO_STORE }
      );
    }
    try {
      const baseUrl = resolveProviderConfig(providerId, {
        env: process.env,
        workspaceRows: []
      }).baseUrl;
      const destination = normalizeLlmDestination(baseUrl);
      updates.apiKeyEnvelope = encryptApiKey(trimmed);
      updates.apiKeyDestination = destination;
    } catch {
      return Response.json(
        {
          error: "Workspace credential encryption is not configured on this deployment.",
          code: "ENCRYPTION_NOT_CONFIGURED"
        },
        { status: 409, headers: NO_STORE }
      );
    }
  } else if (body.apiKey !== undefined) {
    return Response.json(
      { error: "Validation failed", code: "INVALID_API_KEY" },
      { status: 400, headers: NO_STORE }
    );
  }

  await prisma.galaxyProviderConfig.upsert({
    where: { workspaceId_provider: { workspaceId, provider: slug } },
    create: {
      workspaceId,
      provider: slug,
      enabled: updates.enabled ?? null,
      cacheEnabled: updates.cacheEnabled ?? null,
      cacheTtlHours: updates.cacheTtlHours ?? null,
      apiKeyEnvelope: updates.apiKeyEnvelope ?? null,
      apiKeyDestination: updates.apiKeyDestination ?? null,
      licenseAcknowledgedAt: updates.licenseAcknowledgedAt ?? null,
      updatedById: context.user.id
    },
    update: {
      ...updates,
      updatedById: context.user.id
    }
  });

  const registry = await createWorkspaceRegistry({
    db: prisma,
    workspaceId,
    userId: context.user.id
  });
  const providerStatus = registry
    .listPublicStatuses()
    .find((status) => status.id === providerId);
  return Response.json({ provider: providerStatus }, { headers: NO_STORE });
}

export const PUT = withApiCorrelation(PUTHandler);
