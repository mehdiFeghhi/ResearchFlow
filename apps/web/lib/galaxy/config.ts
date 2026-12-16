/**
 * Scholarly provider configuration resolution.
 *
 * Every installation is independently configurable. Deployment-level defaults
 * live in environment variables; workspace administrators may further disable
 * providers, adjust cache TTLs where licensing permits, acknowledge a provider
 * license and store an encrypted workspace credential. Semantic Scholar is
 * disabled by default because its license agreement distinguishes ordinary API
 * access from redistribution and expanded permissions.
 */

import { decryptApiKey, normalizeLlmDestination } from "../llm-key-store";
import { PROVIDER_SLUGS, SCHOLARLY_PROVIDER_IDS } from "./types";
import type {
  GalaxyEnv,
  ProviderCapabilities,
  PublicProviderStatus,
  ResolvedProviderConfig,
  ScholarlyProviderDescriptor,
  ScholarlyProviderId,
  WorkspaceProviderConfigRow
} from "./types";

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_CACHE_TTL_HOURS = 24;
const MAX_CACHE_TTL_HOURS = 720;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 30_000;

export const PROVIDER_DESCRIPTORS: Record<ScholarlyProviderId, ScholarlyProviderDescriptor> = {
  INTERNAL: {
    id: "INTERNAL",
    slug: PROVIDER_SLUGS.INTERNAL,
    nameKey: "providerInternal",
    descriptionKey: "providerInternalDescription",
    homepage: "https://github.com/mehdiFeghhi/ResearchFlow",
    termsUrl: "https://github.com/mehdiFeghhi/ResearchFlow/blob/main/LICENSE",
    attribution: "ResearchFlow Library",
    license: "Workspace-owned canonical Library metadata. No external redistribution.",
    capabilities: { search: true, lookup: true, references: false, citations: false, related: false }
  },
  OPENALEX: {
    id: "OPENALEX",
    slug: PROVIDER_SLUGS.OPENALEX,
    nameKey: "providerOpenAlex",
    descriptionKey: "providerOpenAlexDescription",
    homepage: "https://openalex.org/",
    termsUrl: "https://docs.openalex.org/how-to-use-the-api/rate-limits-and-authentication",
    attribution: "OpenAlex (OurResearch)",
    license:
      "OpenAlex data is CC0. API access is subject to OpenAlex rate limits, authentication guidance and terms.",
    capabilities: { search: true, lookup: true, references: true, citations: true, related: true }
  },
  CROSSREF: {
    id: "CROSSREF",
    slug: PROVIDER_SLUGS.CROSSREF,
    nameKey: "providerCrossref",
    descriptionKey: "providerCrossrefDescription",
    homepage: "https://www.crossref.org/",
    termsUrl: "https://www.crossref.org/documentation/retrieve-metadata/rest-api/",
    attribution: "Crossref",
    license:
      "Crossref bibliographic metadata is openly available under Crossref's REST API terms; full text is not redistributed.",
    capabilities: { search: true, lookup: true, references: true, citations: false, related: false }
  },
  ARXIV: {
    id: "ARXIV",
    slug: PROVIDER_SLUGS.ARXIV,
    nameKey: "providerArxiv",
    descriptionKey: "providerArxivDescription",
    homepage: "https://arxiv.org/",
    termsUrl: "https://info.arxiv.org/help/api/tou.html",
    attribution: "arXiv (Cornell University)",
    license:
      "arXiv API metadata is subject to the arXiv API Terms of Use; rate limits and bulk-access restrictions apply.",
    capabilities: { search: true, lookup: true, references: false, citations: false, related: false }
  },
  SEMANTIC_SCHOLAR: {
    id: "SEMANTIC_SCHOLAR",
    slug: PROVIDER_SLUGS.SEMANTIC_SCHOLAR,
    nameKey: "providerSemanticScholar",
    descriptionKey: "providerSemanticScholarDescription",
    homepage: "https://www.semanticscholar.org/",
    termsUrl: "https://api.semanticscholar.org/license/",
    attribution: "Semantic Scholar Academic Graph API (Allen Institute for AI)",
    license:
      "Semantic Scholar API access is governed by its separate license agreement; ordinary API access does not grant unrestricted redistribution or commercial-use rights. Review the agreement before enabling.",
    capabilities: { search: true, lookup: true, references: true, citations: true, related: true }
  }
};

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  return value.trim().toLowerCase() === "true";
}

function parseBoundedInt(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function envValue(env: GalaxyEnv, key: string): string | undefined {
  const value = env[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function workspaceRow(
  provider: ScholarlyProviderId,
  rows: readonly WorkspaceProviderConfigRow[]
): WorkspaceProviderConfigRow | undefined {
  return rows.find((row) => row.provider.toLowerCase() === PROVIDER_SLUGS[provider]);
}

function base64LooksValid(value: string | null): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export type ResolveProviderOptions = {
  readonly env?: GalaxyEnv;
  readonly workspaceRows?: readonly WorkspaceProviderConfigRow[];
};

function baseConfig(
  id: ScholarlyProviderId,
  env: GalaxyEnv,
  workspaceRows: readonly WorkspaceProviderConfigRow[]
): ResolvedProviderConfig {
  const descriptor = PROVIDER_DESCRIPTORS[id];
  const row = workspaceRow(id, workspaceRows);
  const timeoutMs = parseBoundedInt(
    env.GALAXY_PROVIDER_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS
  );
  const maxRetries = parseBoundedInt(env.GALAXY_PROVIDER_MAX_RETRIES, DEFAULT_MAX_RETRIES, 0, 5);
  const envTtl = parseBoundedInt(
    env.GALAXY_PROVIDER_CACHE_TTL_HOURS,
    DEFAULT_CACHE_TTL_HOURS,
    1,
    MAX_CACHE_TTL_HOURS
  );
  const workspaceTtl =
    row?.cacheTtlHours !== null && row?.cacheTtlHours !== undefined
      ? Math.min(Math.max(row.cacheTtlHours, 1), MAX_CACHE_TTL_HOURS)
      : undefined;
  const cacheTtlHours = workspaceTtl ?? envTtl;

  let baseUrl = descriptor.homepage;
  let apiKey: string | null = null;
  let mailto: string | null = null;
  let envEnabled = true;
  let envReason: string | null = null;
  let persistentCacheAllowed = true;
  let licenseAcknowledged = true;
  let versionedEnvEnabled = false;
  let envKey: string | null = null;
  let minIntervalMs = 0;
  let s2EnvRequested = false;

  switch (id) {
    case "INTERNAL": {
      baseUrl = "internal://library";
      persistentCacheAllowed = false;
      versionedEnvEnabled = true;
      envEnabled = true;
      break;
    }
    case "OPENALEX": {
      baseUrl = envValue(env, "GALAXY_OPENALEX_BASE_URL") ?? "https://api.openalex.org";
      envKey = envValue(env, "GALAXY_OPENALEX_API_KEY") ?? null;
      mailto = envValue(env, "GALAXY_OPENALEX_MAILTO") ?? null;
      versionedEnvEnabled = true;
      envEnabled = parseBoolean(env.GALAXY_OPENALEX_ENABLED, true);
      envReason = envEnabled ? null : "disabled_by_environment";
      minIntervalMs = parseBoundedInt(env.GALAXY_OPENALEX_MIN_INTERVAL_MS, 100, 0, 10_000);
      break;
    }
    case "CROSSREF": {
      baseUrl = envValue(env, "GALAXY_CROSSREF_BASE_URL") ?? "https://api.crossref.org";
      mailto =
        envValue(env, "GALAXY_CROSSREF_MAILTO") ??
        envValue(env, "GALAXY_OPENALEX_MAILTO") ??
        null;
      versionedEnvEnabled = true;
      envEnabled = parseBoolean(env.GALAXY_CROSSREF_ENABLED, true);
      envReason = envEnabled ? null : "disabled_by_environment";
      minIntervalMs = parseBoundedInt(env.GALAXY_CROSSREF_MIN_INTERVAL_MS, 100, 0, 10_000);
      break;
    }
    case "ARXIV": {
      baseUrl = envValue(env, "GALAXY_ARXIV_BASE_URL") ?? "https://export.arxiv.org";
      versionedEnvEnabled = true;
      envEnabled = parseBoolean(env.GALAXY_ARXIV_ENABLED, true);
      envReason = envEnabled ? null : "disabled_by_environment";
      minIntervalMs = parseBoundedInt(env.GALAXY_ARXIV_MIN_INTERVAL_MS, 1_000, 0, 60_000);
      break;
    }
    case "SEMANTIC_SCHOLAR": {
      baseUrl =
        envValue(env, "GALAXY_SEMANTIC_SCHOLAR_BASE_URL") ??
        "https://api.semanticscholar.org";
      envKey = envValue(env, "GALAXY_SEMANTIC_SCHOLAR_API_KEY") ?? null;
      versionedEnvEnabled = true;
      const envFlag = parseBoolean(env.GALAXY_SEMANTIC_SCHOLAR_ENABLED, false);
      s2EnvRequested = envFlag;
      const envAck = parseBoolean(env.GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED, false);
      const rowAck = Boolean(row?.licenseAcknowledgedAt);
      licenseAcknowledged = envAck || rowAck;
      persistentCacheAllowed = parseBoolean(
        env.GALAXY_SEMANTIC_SCHOLAR_ALLOW_PERSISTENT_CACHE,
        false
      );
      minIntervalMs = parseBoundedInt(
        env.GALAXY_SEMANTIC_SCHOLAR_MIN_INTERVAL_MS,
        1_000,
        0,
        60_000
      );
      envEnabled = envFlag;
      if (!envFlag) envReason = "disabled_by_environment";
      else if (!licenseAcknowledged) envReason = "license_not_acknowledged";
      else envReason = null;
      break;
    }
  }

  // Workspace credential takes precedence only when its envelope is bound to
  // the exact configured provider base URL.
  let workspaceKey: string | null = null;
  let reason: string | null = envReason;
  let enabled = envEnabled;
  let configSource: ResolvedProviderConfig["configSource"] =
    versionedEnvEnabled && (envValue(env, `GALAXY_${id}_ENABLED`) !== undefined || envReason !== null)
      ? "environment"
      : "default";

  if (id === "INTERNAL") {
    configSource = "default";
    enabled = true;
    reason = null;
  }

  if (row && base64LooksValid(row.apiKeyEnvelope)) {
    if (!row.apiKeyDestination) {
      reason = "credential_unavailable";
    } else {
      try {
        const expected = normalizeLlmDestination(baseUrl);
        const bound = normalizeLlmDestination(row.apiKeyDestination);
        if (expected !== bound) {
          reason = "credential_unavailable";
        } else {
          workspaceKey = decryptApiKey(row.apiKeyEnvelope);
        }
      } catch {
        // Decryption failures fail closed; the provider stays usable with an
        // environment key if one exists, otherwise as an unavailable provider.
        reason = reason ?? "credential_unavailable";
        workspaceKey = null;
      }
    }
  }

  const resolvedKey = workspaceKey ?? envKey;
  apiKey = resolvedKey;

  if (id !== "INTERNAL") {
    if (row && row.enabled === false) {
      enabled = false;
      reason = "disabled_by_workspace";
      configSource = "workspace";
    } else if (row && row.enabled === true && !enabled) {
      if (id === "SEMANTIC_SCHOLAR" && !licenseAcknowledged) {
        // Workspace cannot bypass the license acknowledgement requirement.
        enabled = false;
        reason = "license_not_acknowledged";
      } else if (envReason !== "disabled_by_environment") {
        // A workspace row may disable or scope a provider, but it can never
        // override an operator's environment-level master disable.
        enabled = true;
        reason = null;
        configSource = "workspace";
      }
    }

    // A credential decryption/destination mismatch fails closed only when it is
    // the configured credential source and there is no environment key fallback.
    if (reason === "credential_unavailable" && envKey) {
      reason = null;
    }
    if (
      id === "SEMANTIC_SCHOLAR" &&
      !licenseAcknowledged &&
      (s2EnvRequested || row?.enabled === true)
    ) {
      enabled = false;
      reason = "license_not_acknowledged";
    }
  }

  if (!enabled && reason === null) reason = "disabled_by_workspace";
  if (enabled && reason === "credential_unavailable" && !resolvedKey) {
    enabled = false;
  }

  const persistentCacheEnabled = persistentCacheAllowed && row?.cacheEnabled !== false;

  return {
    id,
    enabled,
    reason,
    baseUrl,
    apiKey: resolvedKey,
    mailto,
    timeoutMs,
    maxRetries,
    minIntervalMs,
    cacheTtlHours,
    persistentCacheAllowed,
    persistentCacheEnabled,
    licenseAcknowledged,
    configSource
  };
}

export function resolveProviderConfigs(options: ResolveProviderOptions = {}): ResolvedProviderConfig[] {
  const env = options.env ?? process.env;
  const rows = options.workspaceRows ?? [];
  return SCHOLARLY_PROVIDER_IDS.map((id) => baseConfig(id, env, rows));
}

export function resolveProviderConfig(
  id: ScholarlyProviderId,
  options: ResolveProviderOptions = {}
): ResolvedProviderConfig {
  const env = options.env ?? process.env;
  return baseConfig(id, env, options.workspaceRows ?? []);
}

export function toPublicProviderStatus(
  config: ResolvedProviderConfig,
  options: { hasWorkspaceCredential: boolean; env?: GalaxyEnv }
): PublicProviderStatus {
  const descriptor = PROVIDER_DESCRIPTORS[config.id];
  const env = options.env ?? process.env;
  const envKeyName =
    config.id === "SEMANTIC_SCHOLAR"
      ? "GALAXY_SEMANTIC_SCHOLAR_API_KEY"
      : config.id === "OPENALEX"
        ? "GALAXY_OPENALEX_API_KEY"
        : null;
  const envKey = envKeyName ? envValue(env, envKeyName) : undefined;
  const hasEnvironmentCredential = Boolean(envKey);
  const available = config.enabled && config.reason !== "credential_unavailable";
  return {
    id: config.id,
    slug: descriptor.slug,
    nameKey: descriptor.nameKey,
    descriptionKey: descriptor.descriptionKey,
    homepage: descriptor.homepage,
    termsUrl: descriptor.termsUrl,
    attribution: descriptor.attribution,
    license: descriptor.license,
    capabilities: descriptor.capabilities,
    enabled: config.enabled,
    available,
    reason: config.reason,
    configSource: config.configSource,
    hasWorkspaceCredential: options.hasWorkspaceCredential,
    hasEnvironmentCredential,
    cache: {
      persistentAllowed: config.persistentCacheAllowed,
      persistentEnabled: config.persistentCacheEnabled,
      ttlHours: config.cacheTtlHours
    },
    licenseAcknowledgementRequired: config.id === "SEMANTIC_SCHOLAR",
    licenseAcknowledged: config.licenseAcknowledged
  };
}

export const SHARED_PROVIDER_CAPABILITIES: ProviderCapabilities = {
  search: false,
  lookup: false,
  references: false,
  citations: false,
  related: false
};
