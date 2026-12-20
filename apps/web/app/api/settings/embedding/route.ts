import { withApiCorrelation } from "@/lib/logging/http";
/**
 * P1-T06 — workspace embedding provider settings.
 *
 * Follows the existing settings conventions (see `/api/settings/llm`):
 *   - owner/admin only; 401/403 before any work;
 *   - zod validation with a 400 and issue list;
 *   - the API key is encrypted with the P1-T01 envelope helper before it is
 *     written, and is bound to the exact normalized destination;
 *   - GET/PUT/POST never return the plaintext key — only a masked value;
 *   - the connectivity probe uses P1-T03 `safeFetchUrl` with redirects
 *     rejected, so the Bearer key can never follow a 3xx to another origin.
 */

import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { maskApiKey } from "@paper-viewer/core/llm-config";
import { requireCurrentUser, type CurrentUser } from "@/lib/auth";
import { recordActivity } from "@/lib/background/activities";
import { encryptApiKey } from "@/lib/llm-key-store";
import {
  assertEmbeddingDestination,
  normalizeEmbeddingDestination,
  readEmbeddingApiKey,
  type EmbeddingConfigRow
} from "@/lib/embedding/config";
import { probeEmbeddingProvider } from "@/lib/embedding/client";
import {
  EMBEDDING_PROVIDERS,
  EmbeddingError,
  MAX_EMBEDDING_BATCH_SIZE,
  MAX_EMBEDDING_DIMENSIONS,
  MAX_EMBEDDING_TIMEOUT_MS,
  MIN_EMBEDDING_TIMEOUT_MS
} from "@/lib/embedding/types";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const TEST_TIMEOUT_MS = 15_000;

type EmbeddingConfigView = {
  configured: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  batchSize: number;
  timeoutMs: number;
  apiKeyMasked: string;
};

const putSchema = z.object({
  provider: z.enum(EMBEDDING_PROVIDERS).optional(),
  baseUrl: z.string().url().max(500),
  model: z.string().min(1).max(200),
  modelRevision: z.string().min(1).max(200).optional(),
  dimensions: z.number().int().min(1).max(MAX_EMBEDDING_DIMENSIONS),
  distanceMetric: z.enum(["Cosine", "Dot", "Euclid", "Manhattan"]).optional(),
  normalization: z.enum(["provider", "l2", "none"]).optional(),
  apiKey: z.string().max(500).optional(),
  batchSize: z.number().int().min(1).max(MAX_EMBEDDING_BATCH_SIZE).optional(),
  timeoutMs: z.number().int().min(MIN_EMBEDDING_TIMEOUT_MS).max(MAX_EMBEDDING_TIMEOUT_MS).optional()
});

const testSchema = z.object({
  baseUrl: z.string().url().max(500).optional(),
  model: z.string().min(1).max(200).optional(),
  apiKey: z.string().max(500).optional(),
  timeoutMs: z.number().int().min(MIN_EMBEDDING_TIMEOUT_MS).max(MAX_EMBEDDING_TIMEOUT_MS).optional()
});

async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await requireCurrentUser();
  } catch {
    return null;
  }
}

function cleanBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

/**
 * `apiKeyMasked` is the only key representation a client ever sees. A value
 * containing the mask marker is never a credential: it either means "keep the
 * current key" (exact round-trip) or is rejected as ambiguous.
 */
function looksLikeMask(value: string): boolean {
  return value.includes("***");
}

/** Query strings and fragments are not part of a provider destination. */
function hasQueryOrFragment(value: string): boolean {
  try {
    const url = new URL(value);
    return url.search !== "" || url.hash !== "";
  } catch {
    return true;
  }
}

function view(row: EmbeddingConfigRow | null, apiKeyMasked: string): EmbeddingConfigView {
  if (!row) {
    return {
      configured: false,
      provider: EMBEDDING_PROVIDERS[0],
      baseUrl: "",
      model: "",
      modelRevision: "unpinned",
      dimensions: 0,
      distanceMetric: "Cosine",
      normalization: "provider",
      batchSize: 32,
      timeoutMs: 30_000,
      apiKeyMasked: ""
    };
  }
  return {
    configured: true,
    provider: row.provider,
    baseUrl: row.baseUrl,
    model: row.model,
    modelRevision: row.modelRevision,
    dimensions: row.dimensions,
    distanceMetric: row.distanceMetric,
    normalization: row.normalization,
    batchSize: row.batchSize,
    timeoutMs: row.timeoutMs,
    apiKeyMasked
  };
}

function maskStoredKey(row: EmbeddingConfigRow): string {
  // Masking is a read-only convenience: a missing KEK must not turn the
  // settings page into a 500, and no ciphertext is ever returned.
  try {
    return maskApiKey(readEmbeddingApiKey(row));
  } catch {
    return "***";
  }
}

async function GETHandler() {
  const user = await resolveCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!canManageWorkspaceSettings(user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const row = await prisma.embeddingConfig.findUnique({ where: { workspaceId: user.workspaceId } });
  return Response.json(view(row, row ? maskStoredKey(row) : ""));
}

async function PUTHandler(request: Request) {
  const user = await resolveCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!canManageWorkspaceSettings(user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = putSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const input = parsed.data;
  const baseUrl = cleanBaseUrl(input.baseUrl);
  // Embedding calls go through safeFetchUrl, which requires HTTPS. Reject an
  // unusable URL at save time instead of storing a configuration that can
  // never succeed.
  if (!baseUrl.startsWith("https://")) {
    return Response.json({ error: "Embedding base URL must be an https address" }, { status: 400 });
  }
  if (hasQueryOrFragment(baseUrl)) {
    return Response.json({ error: "Embedding base URL must not contain a query string or fragment" }, { status: 400 });
  }

  let apiKeyDestination: string;
  try {
    apiKeyDestination = normalizeEmbeddingDestination(baseUrl);
  } catch {
    return Response.json({ error: "Invalid embedding base URL" }, { status: 400 });
  }

  const existing = await prisma.embeddingConfig.findUnique({ where: { workspaceId: user.workspaceId } });
  const currentMasked = existing ? maskStoredKey(existing) : "";
  const submittedKey = input.apiKey?.trim() ?? "";
  // Explicit semantics: a new non-empty key replaces the credential; an empty
  // field or an exact echo of GET's masked value retains it; a different masked
  // value is ambiguous and is rejected rather than encrypted as a real key.
  if (submittedKey && looksLikeMask(submittedKey) && submittedKey !== currentMasked) {
    return Response.json({ error: "A masked API key value cannot be used as a credential" }, { status: 400 });
  }
  const apiKey = submittedKey === currentMasked ? "" : submittedKey;
  const provider = input.provider ?? EMBEDDING_PROVIDERS[0];
  const batchSize = input.batchSize ?? 32;
  const timeoutMs = input.timeoutMs ?? 30_000;
  // Preserve the stored compatibility values when an existing client omits them.
  const modelRevision = input.modelRevision ?? existing?.modelRevision ?? "unpinned";
  const distanceMetric = input.distanceMetric ?? existing?.distanceMetric ?? "Cosine";
  const normalization = input.normalization ?? existing?.normalization ?? "provider";

  let row: EmbeddingConfigRow;
  if (apiKey) {
    // Encrypt before persistence: the plaintext key never reaches Postgres.
    // Envelope and destination are written together in one UPSERT, so a failed
    // update cannot leave a key attached to the wrong destination.
    const apiKeyEnvelope = encryptApiKey(apiKey);
    row = await prisma.embeddingConfig.upsert({
      where: { workspaceId: user.workspaceId },
      update: {
        provider,
        baseUrl,
        model: input.model.trim(),
        modelRevision,
        dimensions: input.dimensions,
        distanceMetric,
        normalization,
        apiKeyEnvelope,
        apiKeyDestination,
        batchSize,
        timeoutMs
      },
      create: {
        workspaceId: user.workspaceId,
        provider,
        baseUrl,
        model: input.model.trim(),
        modelRevision,
        dimensions: input.dimensions,
        distanceMetric,
        normalization,
        apiKeyEnvelope,
        apiKeyDestination,
        batchSize,
        timeoutMs
      }
    });
  } else {
    if (!existing) {
      return Response.json({ error: "An API key is required for the first save" }, { status: 400 });
    }
    // A stored key may only be used for the destination it was approved for.
    // Changing the base URL without re-entering the key would silently break
    // the configuration (and, worse, could imply authorization it never had).
    try {
      assertEmbeddingDestination(existing, baseUrl);
    } catch {
      return Response.json(
        { error: "Re-enter the API key when changing the embedding base URL" },
        { status: 400 }
      );
    }
    row = await prisma.embeddingConfig.update({
      where: { workspaceId: user.workspaceId },
      data: {
        provider,
        baseUrl,
        model: input.model.trim(),
        modelRevision,
        dimensions: input.dimensions,
        distanceMetric,
        normalization,
        batchSize,
        timeoutMs
      }
    });
  }

  await recordActivity(prisma, {
    workspaceId: user.workspaceId,
    actorId: user.id,
    type: "USER_SETTINGS_CHANGED",
    resourceType: "embedding_config",
    // No base URL, key or envelope: only non-sensitive configuration shape.
    metadata: {
      provider,
      model: row.model,
      modelRevision: row.modelRevision,
      dimensions: row.dimensions,
      distanceMetric: row.distanceMetric,
      normalization: row.normalization,
      keyChanged: Boolean(apiKey)
    }
  });

  return Response.json(view(row, apiKey ? maskApiKey(apiKey) : maskStoredKey(row)));
}

async function POSTHandler(request: Request) {
  const user = await resolveCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  if (!canManageWorkspaceSettings(user.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = testSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const input = parsed.data;
  const row = await prisma.embeddingConfig.findUnique({ where: { workspaceId: user.workspaceId } });
  const baseUrl = cleanBaseUrl(input.baseUrl ?? row?.baseUrl ?? "");
  const model = (input.model ?? row?.model ?? "").trim();
  const timeoutMs = input.timeoutMs ?? row?.timeoutMs ?? TEST_TIMEOUT_MS;

  if (!baseUrl.startsWith("https://")) {
    return Response.json({ ok: false, message: "Embedding base URL must be an https address" }, { status: 400 });
  }
  if (hasQueryOrFragment(baseUrl)) {
    return Response.json(
      { ok: false, message: "Embedding base URL must not contain a query string or fragment" },
      { status: 400 }
    );
  }
  if (!model) {
    return Response.json({ ok: false, message: "A model identifier is required" }, { status: 400 });
  }

  // A submitted key is explicitly approved for this destination by the caller.
  let apiKey = input.apiKey?.trim() ?? "";
  if (!apiKey && row) {
    try {
      assertEmbeddingDestination(row, baseUrl);
    } catch {
      return Response.json(
        { ok: false, message: "Stored API key is bound to another destination. Re-enter the key to test a new base URL." },
        { status: 400 }
      );
    }
    try {
      apiKey = readEmbeddingApiKey(row);
    } catch {
      return Response.json({ ok: false, message: "Stored API key cannot be decrypted." }, { status: 400 });
    }
  }
  if (!apiKey) {
    return Response.json({ ok: false, message: "An API key is required to test the provider" }, { status: 400 });
  }

  try {
    const result = await probeEmbeddingProvider({ baseUrl, model, apiKey, timeoutMs });
    return Response.json({ ok: true, model: result.model, dimensions: result.dimensions });
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return Response.json({
        ok: false,
        code: error.code,
        ...(error.status !== undefined ? { status: error.status } : {}),
        message: error.message
      });
    }
    return Response.json({ ok: false, code: "network-error", message: "Embedding provider request failed." });
  }
}

export const GET = withApiCorrelation(GETHandler);
export const PUT = withApiCorrelation(PUTHandler);
export const POST = withApiCorrelation(POSTHandler);
