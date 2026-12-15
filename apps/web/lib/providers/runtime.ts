import { createHash } from "node:crypto";
import type { PrismaClient, ProviderConnection } from "@prisma/client";
import {
  PROVIDER_CATALOG,
  isProviderKind,
  type InferencePolicyValue,
  type ProviderKindValue
} from "@paper-viewer/core/providers";
import { resolveLlmConfig } from "@/lib/llm-config";
import { buildProviderRequest } from "./adapters";
import { assertLlmDestination, readStoredApiKey } from "@/lib/llm-key-store";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "LLM" });

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type ResolvedProviderCandidate = {
  connectionId: string | null;
  provider: ProviderKindValue;
  providerLabel: string;
  source: "personal" | "workspace" | "legacy" | "env";
  ownerType: "USER" | "WORKSPACE" | "PLATFORM";
  baseUrl: string;
  model: string;
  apiKey: string;
  cacheMode: string;
  requiresSessionHeader: "x-opencode-session" | "x-session-id" | null;
  requiresUserAgent: boolean;
  localEndpoint: boolean;
};

export class ProviderSelectionError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ProviderSelectionError";
  }
}

export function opaqueSessionKey(seed: string): string {
  // Opaque, stable conversation routing key; never contains a user id or email.
  return `rf_${createHash("sha256").update(`researchflow-session:${seed}`).digest("hex").slice(0, 32)}`;
}

function isLoopbackBaseUrl(baseUrl: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function decryptConnection(row: ProviderConnection): string {
  if (!row.credentialEnvelope) return "";
  assertLlmDestination(
    { apiKey: "", apiKeyEnvelope: row.credentialEnvelope, apiKeyDestination: row.credentialDestination },
    row.baseUrl
  );
  return readStoredApiKey({ apiKey: "", apiKeyEnvelope: row.credentialEnvelope });
}

function candidateFromConnection(
  row: ProviderConnection,
  source: "personal" | "workspace"
): ResolvedProviderCandidate {
  if (!isProviderKind(row.provider)) {
    throw new ProviderSelectionError("PROVIDER_INVALID", "Provider connection has an unsupported provider");
  }
  const catalog = PROVIDER_CATALOG[row.provider];
  if (!catalog.executable) {
    throw new ProviderSelectionError("PROVIDER_NOT_EXECUTABLE", `${catalog.label} is not executable by this gateway`);
  }
  const apiKey = decryptConnection(row);
  if (catalog.requiresApiKey && !apiKey) {
    throw new ProviderSelectionError("CREDENTIAL_MISSING", "The selected provider connection has no credential");
  }
  const model = row.defaultModel?.trim() || catalog.defaultModel || "";
  if (!model) {
    throw new ProviderSelectionError("MODEL_REQUIRED", "The selected provider connection has no default model");
  }
  return {
    connectionId: row.id,
    provider: row.provider,
    providerLabel: catalog.label,
    source,
    ownerType: row.ownerType,
    baseUrl: row.baseUrl,
    model,
    apiKey,
    cacheMode: catalog.promptCaching,
    requiresSessionHeader: catalog.requiresSessionHeader,
    requiresUserAgent: catalog.requiresUserAgent,
    localEndpoint: catalog.localEndpoint || isLoopbackBaseUrl(row.baseUrl)
  };
}

async function sharedCandidate(input: {
  db: PrismaClient;
  workspaceId: string;
  workspaceConnection: ProviderConnection | null;
}): Promise<ResolvedProviderCandidate> {
  if (input.workspaceConnection) {
    return candidateFromConnection(input.workspaceConnection, "workspace");
  }
  const legacy = await resolveLlmConfig(input.workspaceId);
  return {
    connectionId: null,
    provider: "OPENAI_COMPATIBLE",
    providerLabel: "Workspace default",
    source: "legacy",
    ownerType: "PLATFORM",
    baseUrl: legacy.baseUrl,
    model: legacy.model,
    apiKey: legacy.apiKey,
    cacheMode: "provider-dependent",
    requiresSessionHeader: null,
    requiresUserAgent: false,
    localEndpoint: isLoopbackBaseUrl(legacy.baseUrl)
  };
}

/**
 * Resolve the provider candidate chain for one Agent run according to the
 * user's explicit inference policy. A paid/shared fallback is returned only
 * when the policy is EXPLICIT_FALLBACK; every other policy returns at most one
 * candidate and therefore cannot silently charge another account.
 */
export async function resolveAgentProviderCandidates(input: {
  db: PrismaClient;
  workspaceId: string;
  userId: string;
  conversationId: string;
  runId: string;
  agentId: string;
  sessionSeed?: string;
}): Promise<{ policy: InferencePolicyValue; candidates: ResolvedProviderCandidate[]; sessionKey: string }> {
  const [user, personal, workspaceConnection] = await Promise.all([
    input.db.user.findUnique({ where: { id: input.userId }, select: { inferencePolicy: true } }),
    input.db.providerConnection.findFirst({
      where: { ownerType: "USER", userId: input.userId, revokedAt: null, isDefault: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    }),
    input.db.providerConnection.findFirst({
      where: { ownerType: "WORKSPACE", workspaceId: input.workspaceId, revokedAt: null, isDefault: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    })
  ]);
  const policy: InferencePolicyValue = (user?.inferencePolicy as InferencePolicyValue | undefined) ?? "SHARED_ONLY";
  const sessionKey = opaqueSessionKey(input.sessionSeed ?? `${input.conversationId}:${input.runId}`);

  if (policy === "PERSONAL_ONLY") {
    if (!personal) {
      throw new ProviderSelectionError("PERSONAL_PROVIDER_REQUIRED", "Personal-only inference is selected but no default personal provider is connected");
    }
    return { policy, sessionKey, candidates: [candidateFromConnection(personal, "personal")] };
  }

  if (policy === "LOCAL_ONLY") {
    if (personal) {
      const candidate = candidateFromConnection(personal, "personal");
      if (candidate.localEndpoint) return { policy, sessionKey, candidates: [candidate] };
    }
    if (workspaceConnection) {
      const candidate = candidateFromConnection(workspaceConnection, "workspace");
      if (candidate.localEndpoint) return { policy, sessionKey, candidates: [candidate] };
    }
    throw new ProviderSelectionError("LOCAL_PROVIDER_REQUIRED", "Local-only inference is selected but no local endpoint is configured as default");
  }

  if (policy === "EXPLICIT_FALLBACK") {
    const candidates: ResolvedProviderCandidate[] = [];
    if (personal) {
      try {
        candidates.push(candidateFromConnection(personal, "personal"));
      } catch (error) {
        log.warn(LOG_EVENTS.LLM_FALLBACK_USED, {
          message: "Personal provider unavailable during resolution; explicit fallback will use shared inference",
          userId: input.userId,
          workspaceId: input.workspaceId,
          metadata: { reason: error instanceof ProviderSelectionError ? error.code : "credential_error" }
        });
      }
    }
    try {
      const shared = await sharedCandidate({ db: input.db, workspaceId: input.workspaceId, workspaceConnection });
      candidates.push(shared);
    } catch (error) {
      if (candidates.length === 0) throw error;
      log.warn(LOG_EVENTS.LLM_FALLBACK_USED, {
        message: "Shared fallback provider is unavailable; personal provider remains the only candidate",
        userId: input.userId,
        workspaceId: input.workspaceId,
        metadata: { reason: error instanceof ProviderSelectionError ? error.code : "shared_unavailable" }
      });
    }
    return { policy, sessionKey, candidates };
  }

  // SHARED_ONLY — the canonical default, preserving existing Workspace billing.
  const shared = await sharedCandidate({ db: input.db, workspaceId: input.workspaceId, workspaceConnection });
  return { policy: "SHARED_ONLY", sessionKey, candidates: [shared] };
}

export { buildProviderRequest } from "./adapters";
