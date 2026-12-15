import { prisma } from "@paper-viewer/db";
import type { ProviderConnection, ProviderConnectionOwnerType, ProviderKind } from "@prisma/client";
import {
  PROVIDER_CATALOG,
  isExecutableProvider,
  isProviderKind,
  type InferencePolicyValue,
  type ProviderKindValue
} from "@paper-viewer/core/providers";
import { isBlockedIpAddress, safeFetchUrl } from "@/lib/safe-fetch-url";
import { getEnv } from "@/lib/env";
import {
  assertLlmDestination,
  encryptApiKey,
  normalizeLlmDestination,
  readStoredApiKey
} from "@/lib/llm-key-store";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const MAX_MODELS = 100;

export class ProviderConnectionError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ProviderConnectionError";
  }
}

export type ConnectionInput = {
  provider?: unknown;
  name?: unknown;
  baseUrl?: unknown;
  apiKey?: unknown;
  defaultModel?: unknown;
  isDefault?: unknown;
};

export type ConnectionView = {
  id: string;
  ownerType: ProviderConnectionOwnerType;
  userId: string | null;
  workspaceId: string | null;
  provider: ProviderKind;
  providerLabel: string;
  name: string;
  authMethod: string;
  baseUrl: string;
  defaultModel: string | null;
  models: string[];
  isDefault: boolean;
  status: string;
  lastTestedAt: string | null;
  lastTestError: string | null;
  apiKeyMasked: string | null;
  createdAt: string;
  updatedAt: string;
  executable: boolean;
  capabilities: {
    supportsStreaming: boolean;
    supportsTools: boolean;
    supportsModelDiscovery: boolean;
    promptCaching: string;
    cacheReadMetrics: boolean;
    cacheWriteMetrics: boolean;
    stickyRouting: boolean;
    subscriptionEligible: boolean;
  };
  restrictions: readonly string[];
};

function maskKey(key: string): string {
  if (!key) return "";
  const prefix = key.startsWith("sk-") || key.startsWith("oc_") ? key.slice(0, 3) : key.slice(0, 2);
  return `${prefix}***${key.slice(-4)}`;
}

export function toConnectionView(row: ProviderConnection): ConnectionView {
  const catalog = isProviderKind(row.provider) ? PROVIDER_CATALOG[row.provider] : null;
  let apiKeyMasked: string | null = null;
  if (row.credentialEnvelope) {
    try {
      apiKeyMasked = maskKey(readStoredApiKey({ apiKey: "", apiKeyEnvelope: row.credentialEnvelope }));
    } catch {
      apiKeyMasked = null;
    }
  }
  const models = Array.isArray(row.models)
    ? (row.models as unknown[]).filter((item): item is string => typeof item === "string")
    : [];
  return {
    id: row.id,
    ownerType: row.ownerType,
    userId: row.userId,
    workspaceId: row.workspaceId,
    provider: row.provider,
    providerLabel: catalog?.label ?? row.provider,
    name: row.name,
    authMethod: row.authMethod,
    baseUrl: row.baseUrl,
    defaultModel: row.defaultModel,
    models,
    isDefault: row.isDefault,
    status: row.status,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastTestError: row.lastTestError,
    apiKeyMasked,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    executable: catalog?.executable ?? false,
    capabilities: {
      supportsStreaming: catalog?.supportsStreaming ?? true,
      supportsTools: catalog?.supportsTools ?? false,
      supportsModelDiscovery: catalog?.supportsModelDiscovery ?? false,
      promptCaching: catalog?.promptCaching ?? "provider-dependent",
      cacheReadMetrics: catalog?.cacheReadMetrics ?? false,
      cacheWriteMetrics: catalog?.cacheWriteMetrics ?? false,
      stickyRouting: catalog?.stickyRouting ?? false,
      subscriptionEligible: catalog?.subscriptionEligible ?? false
    },
    restrictions: catalog?.restrictions ?? []
  };
}

function normalizeHostname(url: URL): string {
  return url.hostname.toLowerCase();
}

function assertUrlPolicy(kind: ProviderKindValue, rawUrl: string): string {
  let normalized: string;
  try {
    normalized = normalizeLlmDestination(rawUrl);
  } catch {
    throw new ProviderConnectionError(400, "INVALID_BASE_URL", "Enter a valid provider base URL");
  }
  const url = new URL(normalized);
  if (url.search || url.hash) {
    throw new ProviderConnectionError(400, "INVALID_BASE_URL", "Base URL must not contain a query string or fragment");
  }
  const host = normalizeHostname(url);
  const localProvider = kind === "VLLM" || kind === "OLLAMA" || kind === "OPENAI_COMPATIBLE";
  const loopback = LOOPBACK_HOSTS.has(host);
  if (url.protocol === "http:") {
    if (!loopback || !localProvider) {
      throw new ProviderConnectionError(
        400,
        "HTTPS_REQUIRED",
        localProvider ? "HTTP local endpoints must use a loopback host (localhost / 127.0.0.1 / ::1)" : "Provider endpoints must use HTTPS"
      );
    }
  } else if (url.protocol !== "https:") {
    throw new ProviderConnectionError(400, "INVALID_BASE_URL", "Provider endpoint must use HTTPS");
  }
  if (!localProvider && (loopback || host.endsWith(".local") || host.endsWith(".internal"))) {
    throw new ProviderConnectionError(400, "INVALID_BASE_URL", "This provider requires a public HTTPS endpoint");
  }
  if (!loopback) {
    const ip = isBlockedIpAddress(host);
    if (ip.blocked) {
      throw new ProviderConnectionError(400, "INVALID_BASE_URL", "Private or reserved network destinations are not allowed");
    }
  }
  return normalized;
}

function modelList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.trim().length > 0) {
      unique.add(item.trim().slice(0, 120));
      if (unique.size >= MAX_MODELS) break;
    }
  }
  return [...unique];
}

function parseApiKey(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ProviderConnectionError(400, "INVALID_API_KEY", "API key must be text");
  const trimmed = value.trim();
  if (trimmed.length > 500) throw new ProviderConnectionError(400, "INVALID_API_KEY", "API key is too long");
  if (trimmed.includes("***")) {
    throw new ProviderConnectionError(400, "INVALID_API_KEY", "A masked API key cannot be saved as a credential");
  }
  return trimmed;
}

function isConfiguredKeyRequired(kind: ProviderKindValue): boolean {
  return PROVIDER_CATALOG[kind].requiresApiKey;
}

export function assertUrlPolicyForDraft(kind: ProviderKindValue, rawUrl: string): string {
  return assertUrlPolicy(kind, rawUrl);
}

function inferDefaultBaseUrl(kind: ProviderKindValue): string {
  return PROVIDER_CATALOG[kind].defaultBaseUrl;
}

export function modelsEndpointFor(provider: ProviderKindValue, baseUrl: string): string {
  const url = new URL(baseUrl);
  if (provider === "OPENCODE_ZEN") return `${url.origin}/inference/v1/models`;
  if (provider === "OPENCODE_GO") return `${url.origin}/inference/go/v1/models`;
  return `${baseUrl.replace(/\/+$/, "")}/models`;
}

function providerAuthHeaders(
  kind: ProviderKindValue,
  apiKey: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "ResearchFlow-Agent/1.0"
  };
  if (apiKey) {
    if (kind === "ANTHROPIC") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
    } else if (kind === "GEMINI") {
      headers["x-goog-api-key"] = apiKey;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }
  if (kind === "OPENROUTER") {
    const appUrl = getEnv().APP_URL;
    headers["HTTP-Referer"] = appUrl;
    headers["X-OpenRouter-Title"] = "ResearchFlow";
  }
  return headers;
}

export type ProviderTestResult = {
  ok: boolean;
  status: number;
  models: string[];
  total: number;
  modelFound: boolean | null;
  message: string;
};

/** Genuine `/models` access check against the provider endpoint. */
export async function discoverProviderModels(input: {
  provider: ProviderKindValue;
  baseUrl: string;
  apiKey: string;
  model?: string | null;
}): Promise<ProviderTestResult> {
  const endpoint = modelsEndpointFor(input.provider, input.baseUrl);
  const url = new URL(endpoint);
  const loopback = LOOPBACK_HOSTS.has(url.hostname.toLowerCase());
  const localProvider = input.provider === "VLLM" || input.provider === "OLLAMA" || input.provider === "OPENAI_COMPATIBLE";
  try {
    const response = await safeFetchUrl(
      endpoint,
      {
        method: "GET",
        headers: providerAuthHeaders(input.provider, input.apiKey)
      },
      {
        redirect: "error",
        timeoutMs: 15_000,
        maxResponseBytes: 512 * 1024,
        requireHttps: !(loopback && localProvider && url.protocol === "http:"),
        allowPrivateNetwork: loopback && localProvider,
        trustedPrivateHosts: loopback && localProvider ? [url.hostname] : []
      }
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return {
        ok: false,
        status: response.status,
        models: [],
        total: 0,
        modelFound: null,
        message: `Provider returned HTTP ${response.status}`
      };
    }
    const json = (await response.json().catch(() => null)) as { data?: unknown; models?: unknown } | null;
    const entries = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.models)
        ? json.models
        : [];
    const models = entries
      .map((entry) => {
        if (!entry || typeof entry !== "object") return "";
        const record = entry as { id?: unknown; name?: unknown };
        const raw = typeof record.id === "string" ? record.id : typeof record.name === "string" ? record.name : "";
        return raw.replace(/^models\//, "").slice(0, 120);
      })
      .filter((id) => id.length > 0 && id.length <= 120);
    const unique = [...new Set(models)].slice(0, MAX_MODELS);
    const model = input.model?.trim() ?? "";
    const modelFound = model ? unique.includes(model) : null;
    if (model && !modelFound) {
      return {
        ok: false,
        status: 200,
        models: unique.slice(0, 20),
        total: unique.length,
        modelFound: false,
        message: `Model "${model}" was not returned by the provider`
      };
    }
    return {
      ok: true,
      status: 200,
      models: unique.slice(0, 20),
      total: unique.length,
      modelFound,
      message: `Provider accepted the connection and returned ${unique.length} model${unique.length === 1 ? "" : "s"}`
    };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "request_failed";
    return {
      ok: false,
      status: 0,
      models: [],
      total: 0,
      modelFound: null,
      message: `Provider could not be reached (${code})`
    };
  }
}

function resolveStoredKey(row: {
  credentialEnvelope: string | null;
  credentialDestination: string | null;
  baseUrl: string;
}): string {
  if (!row.credentialEnvelope) return "";
  assertLlmDestination(
    { apiKey: "", apiKeyEnvelope: row.credentialEnvelope, apiKeyDestination: row.credentialDestination },
    row.baseUrl
  );
  return readStoredApiKey({ apiKey: "", apiKeyEnvelope: row.credentialEnvelope });
}

function encryptCredential(apiKey: string): string {
  try {
    return encryptApiKey(apiKey);
  } catch {
    throw new ProviderConnectionError(
      503,
      "CREDENTIAL_ENCRYPTION_UNAVAILABLE",
      "Credential encryption is not configured on the server (LLM_KEY_ENCRYPTION_SECRET)."
    );
  }
}

function parseInputKind(value: unknown): ProviderKindValue {
  if (!isProviderKind(value)) throw new ProviderConnectionError(400, "INVALID_PROVIDER", "Unsupported provider");
  if (!isExecutableProvider(value)) {
    throw new ProviderConnectionError(400, "PROVIDER_NOT_EXECUTABLE", `${PROVIDER_CATALOG[value].label} is cataloged but its native protocol is not enabled in this gateway build`);
  }
  return value;
}

export async function createProviderConnection(input: {
  ownerType: ProviderConnectionOwnerType;
  userId: string | null;
  workspaceId: string | null;
  actor: { id: string; name: string | null };
  data: ConnectionInput;
}): Promise<ProviderConnection> {
  const kind = parseInputKind(input.data.provider);
  const catalog = PROVIDER_CATALOG[kind];
  const nameInput = typeof input.data.name === "string" ? input.data.name.trim() : "";
  const name = (nameInput || catalog.label).slice(0, 100);
  const rawBaseUrl = typeof input.data.baseUrl === "string" && input.data.baseUrl.trim() ? input.data.baseUrl.trim() : inferDefaultBaseUrl(kind);
  if (!rawBaseUrl) throw new ProviderConnectionError(400, "BASE_URL_REQUIRED", "Base URL is required for this provider");
  const baseUrl = assertUrlPolicy(kind, rawBaseUrl);
  const apiKey = parseApiKey(input.data.apiKey);
  if (isConfiguredKeyRequired(kind) && !apiKey) {
    throw new ProviderConnectionError(400, "API_KEY_REQUIRED", "An API key is required for this provider");
  }
  const defaultModelInput = typeof input.data.defaultModel === "string" ? input.data.defaultModel.trim() : "";
  const defaultModel = defaultModelInput ? defaultModelInput.slice(0, 120) : catalog.defaultModel;
  const credentialEnvelope = apiKey ? encryptCredential(apiKey) : null;
  const credentialDestination = apiKey ? normalizeLlmDestination(baseUrl) : null;

  const existingCount = await prisma.providerConnection.count({
    where: {
      revokedAt: null,
      ...(input.ownerType === "USER" ? { ownerType: "USER", userId: input.userId } : { ownerType: "WORKSPACE", workspaceId: input.workspaceId })
    }
  });
  const makeDefault = input.data.isDefault === true || existingCount === 0;

  return prisma.$transaction(async (tx) => {
    if (makeDefault) {
      await tx.providerConnection.updateMany({
        where: {
          revokedAt: null,
          ...(input.ownerType === "USER" ? { ownerType: "USER", userId: input.userId } : { ownerType: "WORKSPACE", workspaceId: input.workspaceId })
        },
        data: { isDefault: false }
      });
    }
    const created = await tx.providerConnection.create({
      data: {
        ownerType: input.ownerType,
        userId: input.userId,
        workspaceId: input.workspaceId,
        provider: kind as ProviderKind,
        name,
        authMethod: apiKey ? "api_key" : "none",
        baseUrl,
        defaultModel,
        isDefault: makeDefault,
        status: "UNTESTED",
        credentialEnvelope,
        credentialDestination,
        createdById: input.actor.id,
        createdByNameSnapshot: input.actor.name ?? input.actor.id
      }
    });
    return created;
  });
}

export async function updateProviderConnection(input: {
  row: ProviderConnection;
  data: ConnectionInput;
}): Promise<ProviderConnection> {
  const row = input.row;
  const kind = (row.provider as ProviderKindValue);
  const data: Record<string, unknown> = {};
  if (input.data.name !== undefined) {
    if (typeof input.data.name !== "string" || input.data.name.trim().length === 0) {
      throw new ProviderConnectionError(400, "INVALID_NAME", "Connection name is required");
    }
    data.name = input.data.name.trim().slice(0, 100);
  }
  const rawBaseUrl = input.data.baseUrl === undefined ? row.baseUrl : typeof input.data.baseUrl === "string" ? input.data.baseUrl.trim() : "";
  if (!rawBaseUrl) throw new ProviderConnectionError(400, "INVALID_BASE_URL", "Base URL is required");
  const baseUrl = assertUrlPolicy(kind, rawBaseUrl);
  const destinationChanged = normalizeLlmDestination(baseUrl) !== normalizeLlmDestination(row.baseUrl);
  const submittedKey = parseApiKey(input.data.apiKey);
  if (destinationChanged) {
    data.baseUrl = baseUrl;
    if (submittedKey) {
      data.credentialEnvelope = encryptCredential(submittedKey);
      data.credentialDestination = normalizeLlmDestination(baseUrl);
      data.authMethod = "api_key";
    } else if (row.credentialEnvelope) {
      throw new ProviderConnectionError(
        400,
        "API_KEY_REQUIRED_FOR_NEW_DESTINATION",
        "Re-enter the API key when changing the provider destination"
      );
    }
    data.status = "UNTESTED";
    data.lastTestError = null;
  } else if (submittedKey) {
    data.baseUrl = baseUrl;
    data.credentialEnvelope = encryptCredential(submittedKey);
    data.credentialDestination = normalizeLlmDestination(baseUrl);
    data.authMethod = "api_key";
    data.status = "UNTESTED";
    data.lastTestError = null;
  }
  if (input.data.defaultModel !== undefined) {
    if (input.data.defaultModel !== null && typeof input.data.defaultModel !== "string") {
      throw new ProviderConnectionError(400, "INVALID_MODEL", "Default model must be text");
    }
    const model = typeof input.data.defaultModel === "string" ? input.data.defaultModel.trim() : "";
    data.defaultModel = model ? model.slice(0, 120) : null;
  }
  if (isConfiguredKeyRequired(kind) && !row.credentialEnvelope && !submittedKey) {
    throw new ProviderConnectionError(400, "API_KEY_REQUIRED", "An API key is required for this provider");
  }
  if (input.data.isDefault === true) {
    await prisma.providerConnection.updateMany({
      where: {
        id: { not: row.id },
        revokedAt: null,
        ownerType: row.ownerType,
        ...(row.ownerType === "USER" ? { userId: row.userId } : { workspaceId: row.workspaceId })
      },
      data: { isDefault: false }
    });
    data.isDefault = true;
  } else if (input.data.isDefault === false) {
    data.isDefault = false;
  }
  if (Object.keys(data).length === 0) return row;
  return prisma.providerConnection.update({ where: { id: row.id }, data });
}

export async function recordConnectionTest(input: {
  row: ProviderConnection;
  result: ProviderTestResult;
}): Promise<ProviderConnection> {
  if (input.result.ok) {
    const existingModels = Array.isArray(input.row.models) ? input.row.models : [];
    const merged = [...new Set([...modelList(existingModels), ...input.result.models])].slice(0, MAX_MODELS);
    return prisma.providerConnection.update({
      where: { id: input.row.id },
      data: {
        status: "HEALTHY",
        lastTestedAt: new Date(),
        lastTestError: null,
        models: merged
      }
    });
  }
  return prisma.providerConnection.update({
    where: { id: input.row.id },
    data: {
      status: "FAILED",
      lastTestedAt: new Date(),
      lastTestError: input.result.message.slice(0, 500),
      ...(input.result.models.length > 0 ? { models: input.result.models } : {})
    }
  });
}

export async function resolveConnectionKeyForTest(input: {
  row: ProviderConnection;
  submittedKey?: unknown;
  baseUrl?: string;
}): Promise<string> {
  const submitted = parseApiKey(input.submittedKey);
  if (submitted) return submitted;
  try {
    return resolveStoredKey(input.row);
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && (error as { name: string }).name === "LlmDestinationError") {
      throw new ProviderConnectionError(400, "API_KEY_REQUIRED_FOR_NEW_DESTINATION", "Re-enter the API key for this destination");
    }
    throw new ProviderConnectionError(400, "CREDENTIAL_UNREADABLE", "Stored credential could not be decrypted");
  }
}

export function logProviderFailure(error: unknown, context: Record<string, unknown>): void {
  log.warn(LOG_EVENTS.PROVIDER_CONNECTION_TEST_FAILED, {
    message: "Provider connection check failed",
    error,
    metadata: context
  });
}

export type { InferencePolicyValue };
