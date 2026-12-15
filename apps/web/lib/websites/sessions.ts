/**
 * Explicit, user-owned authenticated website access headers.
 *
 * ResearchFlow never imports browser cookies or reuses another profile's
 * session. A researcher may deliberately supply a Cookie or Authorization
 * header value for one website host; it is encrypted at rest with the shared
 * AES-256-GCM envelope, bound to that exact origin, used only for fetches by
 * that same user in that Workspace, never returned by an API or written to logs.
 */
import { prisma } from "@paper-viewer/db";
import type { WebsiteSessionHeader, WebsiteSessionStatus } from "@prisma/client";
import {
  assertLlmDestination,
  encryptApiKey,
  normalizeLlmDestination,
  readStoredApiKey
} from "@/lib/llm-key-store";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import type { BrowserRenderSessionHeader } from "./browser-render";
import { WebsiteError } from "./service";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

export type WebsiteSessionInfo = {
  domain: string;
  configured: boolean;
  headerName: WebsiteSessionHeader | null;
  hint: string | null;
  status: WebsiteSessionStatus | null;
  lastUsedAt: string | null;
  updatedAt: string | null;
};

export function websiteHostOf(normalizedUrl: string): string {
  try {
    return new URL(normalizedUrl).host;
  } catch {
    return "";
  }
}

export function websiteOriginOf(normalizedUrl: string): string {
  const parsed = new URL(normalizedUrl);
  return normalizeLlmDestination(`${parsed.protocol}//${parsed.host}`);
}

function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 6) return "••••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function getWebsiteSessionInfo(input: {
  workspaceId: string;
  userId: string;
  normalizedUrl: string;
}): Promise<WebsiteSessionInfo> {
  const domain = websiteHostOf(input.normalizedUrl);
  const row = domain
    ? await prisma.websiteAccessSession.findUnique({
        where: { workspaceId_userId_domain: { workspaceId: input.workspaceId, userId: input.userId, domain } },
        select: { headerName: true, credentialHint: true, status: true, lastUsedAt: true, updatedAt: true }
      })
    : null;
  return {
    domain,
    configured: row !== null,
    headerName: row?.headerName ?? null,
    hint: row?.credentialHint ?? null,
    status: row?.status ?? null,
    lastUsedAt: row?.lastUsedAt?.toISOString() ?? null,
    updatedAt: row?.updatedAt?.toISOString() ?? null
  };
}

export async function saveWebsiteSession(input: {
  workspaceId: string;
  userId: string;
  normalizedUrl: string;
  headerNameRaw: unknown;
  valueRaw: unknown;
  actor: { id: string; name: string | null };
}): Promise<WebsiteSessionInfo> {
  const headerName = input.headerNameRaw === "COOKIE" || input.headerNameRaw === "AUTHORIZATION"
    ? (input.headerNameRaw as WebsiteSessionHeader)
    : null;
  if (!headerName) {
    throw new WebsiteError(400, "INVALID_SESSION_HEADER", "Header must be COOKIE or AUTHORIZATION");
  }
  if (typeof input.valueRaw !== "string") {
    throw new WebsiteError(400, "INVALID_SESSION_VALUE", "Session value is required");
  }
  const value = input.valueRaw.trim();
  if (value.length < 8 || value.length > 8192) {
    throw new WebsiteError(400, "INVALID_SESSION_VALUE", "Session value must be 8-8192 characters");
  }
  if (/[\r\n]/.test(value)) {
    throw new WebsiteError(400, "INVALID_SESSION_VALUE", "Session value must not contain line breaks");
  }
  if (headerName === "COOKIE" && !/^[^\s=;]+=[^;]*/.test(value)) {
    throw new WebsiteError(400, "INVALID_SESSION_VALUE", "Cookie header must look like name=value");
  }
  if (headerName === "AUTHORIZATION" && !/^(Bearer|Basic)\s+\S+/i.test(value)) {
    throw new WebsiteError(400, "INVALID_SESSION_VALUE", "Authorization header must start with Bearer or Basic");
  }
  const domain = websiteHostOf(input.normalizedUrl);
  let origin: string;
  try {
    origin = websiteOriginOf(input.normalizedUrl);
  } catch {
    throw new WebsiteError(400, "INVALID_SESSION_DOMAIN", "Website origin is invalid");
  }
  let envelope: string;
  try {
    envelope = encryptApiKey(value);
  } catch {
    throw new WebsiteError(
      503,
      "CREDENTIAL_ENCRYPTION_UNAVAILABLE",
      "Credential encryption is not configured on the server (LLM_KEY_ENCRYPTION_SECRET)."
    );
  }
  const hint = maskSecret(value);
  await prisma.websiteAccessSession.upsert({
    where: { workspaceId_userId_domain: { workspaceId: input.workspaceId, userId: input.userId, domain } },
    create: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      domain,
      headerName,
      credentialEnvelope: envelope,
      credentialDestination: origin,
      credentialHint: hint,
      status: "UNTESTED"
    },
    update: {
      headerName,
      credentialEnvelope: envelope,
      credentialDestination: origin,
      credentialHint: hint,
      status: "UNTESTED",
      lastUsedAt: null
    }
  });
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: "Workspace website research",
    actor: input.actor,
    action: "WEBSITE_SESSION_SAVED",
    targetType: "WebsiteAccessSession",
    targetId: `${domain}`,
    metadata: { domain, headerName },
    subsystem: "RESEARCH_RESOURCES"
  });
  log.info(LOG_EVENTS.WEBSITE_SESSION_SAVED, {
    message: "Website access session saved",
    userId: input.userId,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteAccessSession",
    resourceId: domain,
    metadata: { domain, headerName }
  });
  return getWebsiteSessionInfo({ workspaceId: input.workspaceId, userId: input.userId, normalizedUrl: input.normalizedUrl });
}

export async function revokeWebsiteSession(input: {
  workspaceId: string;
  userId: string;
  normalizedUrl: string;
  actor: { id: string; name: string | null };
}): Promise<void> {
  const domain = websiteHostOf(input.normalizedUrl);
  if (!domain) return;
  await prisma.websiteAccessSession.deleteMany({
    where: { workspaceId: input.workspaceId, userId: input.userId, domain }
  });
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: "Workspace website research",
    actor: input.actor,
    action: "WEBSITE_SESSION_REVOKED",
    targetType: "WebsiteAccessSession",
    targetId: domain,
    metadata: { domain },
    subsystem: "RESEARCH_RESOURCES"
  });
  log.info(LOG_EVENTS.WEBSITE_SESSION_REVOKED, {
    message: "Website access session revoked",
    userId: input.userId,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteAccessSession",
    resourceId: domain,
    metadata: { domain }
  });
}

/**
 * Resolve the user's scoped session header for a fetch. Fails closed on a
 * destination mismatch or unreadable envelope (returns null, logs no secrets).
 */
export async function resolveWebsiteSessionForFetch(input: {
  workspaceId: string;
  userId: string;
  normalizedUrl: string;
}): Promise<BrowserRenderSessionHeader | null> {
  let domain: string;
  let origin: string;
  try {
    domain = websiteHostOf(input.normalizedUrl);
    origin = websiteOriginOf(input.normalizedUrl);
  } catch {
    return null;
  }
  const row = await prisma.websiteAccessSession.findUnique({
    where: { workspaceId_userId_domain: { workspaceId: input.workspaceId, userId: input.userId, domain } }
  });
  if (!row) return null;
  if (row.credentialDestination !== origin) {
    log.warn(LOG_EVENTS.WEBSITE_SESSION_USED, {
      message: "Website session destination binding does not match; header withheld",
      userId: input.userId,
      workspaceId: input.workspaceId,
      outcome: "FAILURE",
      metadata: { domain }
    });
    return null;
  }
  try {
    assertLlmDestination(
      {
        apiKey: "",
        apiKeyEnvelope: row.credentialEnvelope,
        apiKeyDestination: row.credentialDestination
      },
      origin
    );
    const value = readStoredApiKey({ apiKey: "", apiKeyEnvelope: row.credentialEnvelope });
    return {
      name: row.headerName === "COOKIE" ? "cookie" : "authorization",
      value
    };
  } catch {
    log.warn(LOG_EVENTS.WEBSITE_SESSION_USED, {
      message: "Website session credential could not be decrypted; header withheld",
      userId: input.userId,
      workspaceId: input.workspaceId,
      outcome: "FAILURE",
      metadata: { domain }
    });
    return null;
  }
}

export async function recordWebsiteSessionOutcome(input: {
  workspaceId: string;
  userId: string;
  normalizedUrl: string;
  used: boolean;
  accessStatus: string;
  httpStatus: number | null;
}): Promise<void> {
  if (!input.used) return;
  const domain = websiteHostOf(input.normalizedUrl);
  if (!domain) return;
  const rejected =
    input.accessStatus === "ACCESS_RESTRICTED" ||
    input.httpStatus === 401 ||
    input.httpStatus === 402 ||
    input.httpStatus === 403;
  await prisma.websiteAccessSession
    .updateMany({
      where: { workspaceId: input.workspaceId, userId: input.userId, domain },
      data: {
        status: rejected ? "REJECTED" : "WORKING",
        lastUsedAt: new Date()
      }
    })
    .catch(() => undefined);
  log.info(LOG_EVENTS.WEBSITE_SESSION_USED, {
    message: "Website request completed with user-supplied session header",
    userId: input.userId,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteAccessSession",
    resourceId: domain,
    outcome: rejected ? "FAILURE" : "SUCCESS",
    metadata: { domain, status: rejected ? "REJECTED" : "WORKING" }
  });
}
