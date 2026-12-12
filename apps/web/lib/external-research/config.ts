/**
 * M10-B configuration.
 *
 * The service process and the ResearchFlow client are configured separately.
 * The service never receives a database, Qdrant, MinIO, embedding, Hermes or
 * LLM credential. The client never receives SearXNG's location. Both fail
 * closed: enabling either side without an internal token is a startup error,
 * not a silent open service.
 */

import { parseTrustedHosts, resolveTrustedEndpoint } from "../documents/endpoint-policy";
import { EXTERNAL_SEARCH_DEFAULTS } from "./types";

export const EXTERNAL_SEARCH_SERVICE_NAME = "external-search";
export const EXTERNAL_SEARCH_SERVICE_VERSION = "1.0.0";
export const SEARXNG_PINNED_VERSION = "2026.12.12-24d2ed53d";
export const SEARXNG_PINNED_COMMIT = "24d2ed53d4df3d2693700beae5c2db3a610e67e3";
export const SEARXNG_IMAGE_DIGEST =
  "sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0";
export const MIN_INTERNAL_TOKEN_LENGTH = 32;

export class ExternalSearchConfigurationError extends Error {
  readonly code = "EXTERNAL_SEARCH_CONFIGURATION_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "ExternalSearchConfigurationError";
  }
}

function configError(message: string): never {
  throw new ExternalSearchConfigurationError(message);
}

function int(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    configError(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function bool(
  env: Record<string, string | undefined>,
  name: string,
  fallback: boolean
): boolean {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  configError(`${name} must be "true" or "false"`);
}

function token(env: Record<string, string | undefined>, name: string): string {
  const value = (env[name] ?? "").trim();
  if (value.length === 0) configError(`${name} is required`);
  if (value.length < MIN_INTERNAL_TOKEN_LENGTH) {
    configError(`${name} must be at least ${MIN_INTERNAL_TOKEN_LENGTH} characters`);
  }
  if (/[\r\n]/.test(value)) configError(`${name} must not contain line breaks`);
  return value;
}

function userAgent(env: Record<string, string | undefined>): string {
  const value = (env.EXTERNAL_SEARCH_USER_AGENT ?? "").trim();
  const effective = value || "ResearchFlow-ExternalSearch/1.0";
  if (effective.length > 200 || /[\r\n\u0000]/.test(effective)) {
    configError("EXTERNAL_SEARCH_USER_AGENT must be a single line of at most 200 characters");
  }
  return effective;
}

function portList(env: Record<string, string | undefined>): readonly number[] {
  const raw = (env.EXTERNAL_SEARCH_ALLOWED_PORTS ?? "80,443").trim();
  const ports = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => Number(entry));
  if (ports.length === 0 || ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65_535)) {
    configError("EXTERNAL_SEARCH_ALLOWED_PORTS must be a comma-separated list of valid ports");
  }
  return [...new Set(ports)];
}

function searxngUrl(env: Record<string, string | undefined>): URL {
  const raw = (env.SEARXNG_URL ?? "").trim();
  if (raw.length === 0) configError("SEARXNG_URL is required");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    configError("SEARXNG_URL must be an absolute http(s) URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    configError("SEARXNG_URL must use http or https");
  }
  if (url.username || url.password) configError("SEARXNG_URL must not embed credentials");
  const allowHttp = bool(env, "EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP", true);
  if (url.protocol === "http:" && !allowHttp) {
    configError("SEARXNG_URL uses http but EXTERNAL_SEARCH_SEARXNG_ALLOW_HTTP is false");
  }
  return url;
}

export type ExternalSearchServiceConfig = {
  readonly host: string;
  readonly port: number;
  readonly internalToken: string;
  readonly searxngUrl: string;
  readonly searxngTrustedHosts: readonly string[];
  readonly searxngTimeoutMs: number;
  readonly searxngMaxResponseBytes: number;
  readonly searchTimeoutMs: number;
  readonly fetchTimeoutMs: number;
  readonly fetchMaxBytes: number;
  readonly fetchMaxTextChars: number;
  readonly fetchRequireHttps: boolean;
  readonly fetchAllowedPorts: readonly number[];
  readonly maxResults: number;
  readonly maxRequestBytes: number;
  readonly rateLimitPerMinute: number;
  readonly maxConcurrency: number;
  readonly userAgent: string;
  readonly readinessTimeoutMs: number;
  readonly serviceVersion: string;
  readonly serviceCommit: string;
};

export function resolveExternalSearchServiceConfig(
  env: Record<string, string | undefined> = process.env
): ExternalSearchServiceConfig {
  const parsedSearxng = searxngUrl(env);
  const tokenValue = token(env, "EXTERNAL_SEARCH_INTERNAL_TOKEN");

  return {
    host: (env.EXTERNAL_SEARCH_SERVICE_HOST ?? "127.0.0.1").trim() || "127.0.0.1",
    port: int(env, "EXTERNAL_SEARCH_SERVICE_PORT", 8090, 1, 65_535),
    internalToken: tokenValue,
    searxngUrl: parsedSearxng.toString(),
    searxngTrustedHosts: [
      parsedSearxng.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase()
    ],
    searxngTimeoutMs: int(
      env,
      "SEARXNG_TIMEOUT_MS",
      EXTERNAL_SEARCH_DEFAULTS.searxngTimeoutMs,
      1_000,
      60_000
    ),
    searxngMaxResponseBytes: int(
      env,
      "SEARXNG_MAX_RESPONSE_BYTES",
      EXTERNAL_SEARCH_DEFAULTS.searxngMaxResponseBytes,
      64 * 1024,
      16 * 1024 * 1024
    ),
    searchTimeoutMs: int(
      env,
      "EXTERNAL_SEARCH_SEARCH_TIMEOUT_MS",
      EXTERNAL_SEARCH_DEFAULTS.searchTimeoutMs,
      1_000,
      60_000
    ),
    fetchTimeoutMs: int(
      env,
      "EXTERNAL_SEARCH_FETCH_TIMEOUT_MS",
      EXTERNAL_SEARCH_DEFAULTS.fetchTimeoutMs,
      1_000,
      60_000
    ),
    fetchMaxBytes: int(
      env,
      "EXTERNAL_SEARCH_FETCH_MAX_BYTES",
      EXTERNAL_SEARCH_DEFAULTS.fetchMaxBytes,
      1_024,
      EXTERNAL_SEARCH_DEFAULTS.fetchMaxBytesCap
    ),
    fetchMaxTextChars: int(
      env,
      "EXTERNAL_SEARCH_FETCH_MAX_TEXT_CHARS",
      EXTERNAL_SEARCH_DEFAULTS.fetchMaxTextChars,
      1_000,
      1_000_000
    ),
    fetchRequireHttps: bool(env, "EXTERNAL_SEARCH_FETCH_REQUIRE_HTTPS", true),
    fetchAllowedPorts: portList(env),
    maxResults: int(
      env,
      "EXTERNAL_SEARCH_MAX_RESULTS",
      EXTERNAL_SEARCH_DEFAULTS.maxResults,
      1,
      EXTERNAL_SEARCH_DEFAULTS.maxResultsCap
    ),
    maxRequestBytes: int(
      env,
      "EXTERNAL_SEARCH_MAX_REQUEST_BYTES",
      EXTERNAL_SEARCH_DEFAULTS.maxRequestBytes,
      1_024,
      1024 * 1024
    ),
    rateLimitPerMinute: int(
      env,
      "EXTERNAL_SEARCH_RATE_LIMIT_PER_MINUTE",
      EXTERNAL_SEARCH_DEFAULTS.rateLimitPerMinute,
      1,
      10_000
    ),
    maxConcurrency: int(
      env,
      "EXTERNAL_SEARCH_MAX_CONCURRENCY",
      EXTERNAL_SEARCH_DEFAULTS.maxConcurrency,
      1,
      64
    ),
    userAgent: userAgent(env),
    readinessTimeoutMs: int(env, "EXTERNAL_SEARCH_READINESS_TIMEOUT_MS", 3_000, 500, 30_000),
    serviceVersion: (env.EXTERNAL_SEARCH_SERVICE_VERSION ?? "").trim() || EXTERNAL_SEARCH_SERVICE_VERSION,
    serviceCommit: (env.EXTERNAL_SEARCH_SERVICE_COMMIT ?? "").trim() || "unknown"
  };
}

export type ExternalSearchClientConfig = {
  readonly baseUrl: string;
  readonly internalToken: string;
  readonly timeoutMs: number;
  readonly requireHttps: boolean;
  readonly allowPrivateNetwork: boolean;
  readonly trustedPrivateHosts: readonly string[];
  readonly maxResponseBytes: number;
};

/**
 * Resolve the ResearchFlow-side client. `null` means the deployment has not
 * enabled external search; a half-configured enabled deployment throws.
 */
export function resolveExternalSearchClientConfig(
  env: Record<string, string | undefined> = process.env
): ExternalSearchClientConfig | null {
  if (!bool(env, "EXTERNAL_SEARCH_ENABLED", false)) return null;

  const rawUrl = (env.EXTERNAL_SEARCH_BASE_URL ?? "").trim();
  if (rawUrl.length === 0) configError("EXTERNAL_SEARCH_BASE_URL is required when external search is enabled");

  let endpoint;
  try {
    endpoint = resolveTrustedEndpoint({
      rawUrl,
      allowPrivateNetwork: bool(env, "EXTERNAL_SEARCH_ALLOW_PRIVATE_NETWORK", false),
      trustedHosts: parseTrustedHosts(env.EXTERNAL_SEARCH_TRUSTED_HOSTS)
    });
  } catch {
    configError("EXTERNAL_SEARCH_BASE_URL is not a permitted internal endpoint");
  }

  return {
    baseUrl: endpoint.url.replace(/\/+$/, ""),
    internalToken: token(env, "EXTERNAL_SEARCH_INTERNAL_TOKEN"),
    timeoutMs: int(
      env,
      "EXTERNAL_SEARCH_CLIENT_TIMEOUT_MS",
      EXTERNAL_SEARCH_DEFAULTS.clientTimeoutMs,
      1_000,
      120_000
    ),
    requireHttps: endpoint.requireHttps,
    allowPrivateNetwork: endpoint.allowPrivateNetwork,
    trustedPrivateHosts: endpoint.trustedPrivateHosts,
    maxResponseBytes: int(
      env,
      "EXTERNAL_SEARCH_CLIENT_MAX_RESPONSE_BYTES",
      EXTERNAL_SEARCH_DEFAULTS.clientMaxResponseBytes,
      64 * 1024,
      16 * 1024 * 1024
    )
  };
}
