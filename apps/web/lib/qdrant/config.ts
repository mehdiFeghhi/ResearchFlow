/**
 * T3-5a/D-38 — server-only Qdrant endpoint configuration.
 *
 * Qdrant is infrastructure, not a product setting. There is no Workspace-level
 * or browser-visible configuration: the endpoint, API key and private-network
 * policy come from the deployment environment. A missing API key is a hard
 * error; ResearchFlow never talks to an unauthenticated Qdrant.
 *
 * This module is deliberately self-contained: it validates the endpoint
 * syntactically and the final SSRF-safe transport re-validates it after DNS
 * resolution. It does not depend on any document-extraction module.
 */

/** M3 operational pin; the client uses the v1.20-compatible REST surface. */
export const QDRANT_SUPPORTED_VERSION = "1.20.x";
/** Exact version exercised by the M3 integration suite. */
export const QDRANT_TESTED_VERSION = "1.20.3";

export type QdrantRuntimeConfig = {
  readonly url: string;
  readonly apiKey: string;
  readonly timeoutMs: number;
  readonly allowPrivateNetwork: boolean;
  readonly trustedHosts: readonly string[];
};

export class QdrantConfigurationError extends Error {
  readonly code = "QDRANT_CONFIGURATION_INVALID";

  constructor(readonly reason: string) {
    super(`Qdrant configuration is invalid: ${reason}`);
    this.name = "QdrantConfigurationError";
  }
}

type EndpointPolicy = {
  url: string;
  hostname: string;
  allowPrivateNetwork: boolean;
  trustedPrivateHosts: string[];
};

function parseTrustedHosts(value: string | undefined): string[] {
  if (typeof value !== "string") return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((host) => host.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase())
        .filter((host) => host.length > 0)
    )
  ];
}

function resolveEndpoint(input: {
  rawUrl: string;
  allowPrivateNetwork: boolean;
  trustedHosts: readonly string[];
}): EndpointPolicy {
  const raw = input.rawUrl.trim();
  if (raw.length === 0 || raw.length > 2_048) {
    throw new QdrantConfigurationError("invalid_url");
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new QdrantConfigurationError("invalid_url");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new QdrantConfigurationError("unsupported_scheme");
  }
  if (url.username || url.password) {
    throw new QdrantConfigurationError("credentials_in_url");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!hostname) throw new QdrantConfigurationError("missing_hostname");

  const trustedPrivateHosts = parseTrustedHosts(input.trustedHosts.join(","));
  const trusted = input.allowPrivateNetwork && trustedPrivateHosts.includes(hostname);

  if (url.protocol === "http:" && !trusted) {
    throw new QdrantConfigurationError("https_required");
  }
  if (
    !trusted &&
    (hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname === "0.0.0.0" ||
      hostname === "::1")
  ) {
    throw new QdrantConfigurationError("private_host_not_trusted");
  }

  return {
    url: url.toString(),
    hostname,
    allowPrivateNetwork: trusted,
    trustedPrivateHosts: trusted ? trustedPrivateHosts : []
  };
}

const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_TIMEOUT_MS = 15_000;

function readTimeout(raw: string | undefined): number {
  const value = raw ? Number(raw) : DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(value)) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.max(Math.trunc(value), MIN_TIMEOUT_MS), MAX_TIMEOUT_MS);
}

/**
 * `null` means Qdrant integration is disabled (the worker reports a truthful
 * degraded state and lexical retrieval remains available). A non-null but
 * invalid configuration throws, so a typo cannot silently disable indexing.
 */
export function resolveQdrantConfig(env: NodeJS.ProcessEnv = process.env): QdrantRuntimeConfig | null {
  const rawUrl = (env.QDRANT_URL ?? "").trim();
  if (rawUrl.length === 0) return null;

  const endpoint = resolveEndpoint({
    rawUrl,
    allowPrivateNetwork: (env.QDRANT_ALLOW_PRIVATE_NETWORK ?? "").trim() === "true",
    trustedHosts: parseTrustedHosts(env.QDRANT_TRUSTED_HOSTS)
  });

  const apiKey = (env.QDRANT_API_KEY ?? "").trim();
  if (apiKey.length === 0) {
    throw new QdrantConfigurationError("QDRANT_API_KEY is required");
  }

  return {
    url: endpoint.url.replace(/\/+$/, ""),
    apiKey,
    timeoutMs: readTimeout(env.QDRANT_TIMEOUT_MS),
    allowPrivateNetwork: endpoint.allowPrivateNetwork,
    trustedHosts: endpoint.trustedPrivateHosts
  };
}
