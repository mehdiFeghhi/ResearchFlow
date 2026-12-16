/**
 * Scholarly provider registry.
 *
 * One registry instance is created per request/worker operation for a
 * workspace. It resolves env + workspace configuration, constructs only real
 * adapters (no vendor calls from UI or route code), wraps calls with the
 * license-aware cache, isolates provider failures and exposes public status
 * without credentials.
 */

import type { PrismaClient } from "@prisma/client";
import { ScholarlyProviderError, providerErrorCode } from "./errors";
import { GalaxyCache, type CacheDb, type GalaxyCacheOptions } from "./cache";
import {
  resolveProviderConfigs,
  toPublicProviderStatus
} from "./config";
import type { ProviderFetch, ProviderSleep } from "./http";
import { createArxivProvider } from "./adapters/arxiv";
import { createCrossrefProvider } from "./adapters/crossref";
import { createInternalProvider, type InternalProviderCallbacks } from "./adapters/internal";
import { createOpenAlexProvider } from "./adapters/openalex";
import { createSemanticScholarProvider } from "./adapters/semantic-scholar";
import {
  isScholarlyProviderId,
  type ProviderHealth,
  type ProviderPaperRef,
  type PublicProviderStatus,
  type ResolvedProviderConfig,
  type ScholarlyProvider,
  type ScholarlyProviderId,
  type ScholarlyRecord,
  type WorkspaceProviderConfigRow,
  GalaxyEnv} from "./types";

export type ProviderCallOutcome<T> =
  | { readonly ok: true; readonly provider: ScholarlyProviderId; readonly data: T; readonly fromCache: boolean }
  | { readonly ok: false; readonly provider: ScholarlyProviderId; readonly code: string };

export type ProviderRegistryOptions = {
  readonly env?: GalaxyEnv;
  readonly workspaceRows?: readonly WorkspaceProviderConfigRow[];
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly cache?: GalaxyCache;
  readonly cacheDb?: CacheDb | PrismaClient | null;
  readonly internal?: InternalProviderCallbacks;
};

function refCacheParts(ref: ProviderPaperRef): Record<string, string | undefined> {
  return {
    externalId: ref.externalId ?? undefined,
    doi: ref.doi ?? undefined,
    arxivId: ref.arxivId ?? undefined,
    title: ref.title ?? undefined
  };
}

export class ScholarlyProviderRegistry {
  readonly cache: GalaxyCache;
  private readonly configs = new Map<ScholarlyProviderId, ResolvedProviderConfig>();
  private readonly providers = new Map<ScholarlyProviderId, ScholarlyProvider>();
  private readonly workspaceRows: readonly WorkspaceProviderConfigRow[];
  private readonly env: GalaxyEnv;

  constructor(options: ProviderRegistryOptions = {}) {
    this.env = options.env ?? process.env;
    this.workspaceRows = options.workspaceRows ?? [];
    this.cache =
      options.cache ??
      new GalaxyCache(
        options.cacheDb ? { db: options.cacheDb } : {}
      );
    const configs = resolveProviderConfigs({
      env: this.env,
      workspaceRows: this.workspaceRows
    });
    for (const config of configs) {
      this.configs.set(config.id, config);
      if (!config.enabled) continue;
      const adapterOptions = {
        config,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        ...(options.sleep ? { sleep: options.sleep } : {}),
        ...(options.now ? { now: options.now } : {}),
        ...(options.random ? { random: options.random } : {})
      };
      switch (config.id) {
        case "INTERNAL":
          if (options.internal) {
            this.providers.set(config.id, createInternalProvider(options.internal));
          }
          break;
        case "OPENALEX":
          this.providers.set(config.id, createOpenAlexProvider(adapterOptions));
          break;
        case "CROSSREF":
          this.providers.set(config.id, createCrossrefProvider(adapterOptions));
          break;
        case "ARXIV":
          this.providers.set(config.id, createArxivProvider(adapterOptions));
          break;
        case "SEMANTIC_SCHOLAR":
          this.providers.set(config.id, createSemanticScholarProvider(adapterOptions));
          break;
      }
    }
  }

  getConfig(id: ScholarlyProviderId): ResolvedProviderConfig {
    const config = this.configs.get(id);
    if (!config) {
      throw new ScholarlyProviderError("NOT_CONFIGURED", "Unknown scholarly provider.", { provider: id });
    }
    return config;
  }

  listConfigs(): ResolvedProviderConfig[] {
    return [...this.configs.values()];
  }

  getProvider(id: ScholarlyProviderId): ScholarlyProvider | null {
    return this.providers.get(id) ?? null;
  }

  requireProvider(id: ScholarlyProviderId): ScholarlyProvider {
    const config = this.getConfig(id);
    if (!config.enabled) {
      const code =
        config.reason === "license_not_acknowledged"
          ? "LICENSE_NOT_ACKNOWLEDGED"
          : config.reason === "credential_unavailable"
            ? "CREDENTIAL_UNAVAILABLE"
            : "DISABLED";
      throw new ScholarlyProviderError(code, "Scholarly provider is not enabled.", {
        provider: id.toLowerCase()
      });
    }
    const provider = this.providers.get(id);
    if (!provider) {
      throw new ScholarlyProviderError("NOT_CONFIGURED", "Scholarly provider is not configured.", {
        provider: id.toLowerCase()
      });
    }
    return provider;
  }

  listPublicStatuses(): PublicProviderStatus[] {
    return this.listConfigs().map((config) =>
      toPublicProviderStatus(config, {
        hasWorkspaceCredential: Boolean(
          this.workspaceRows.find((row) => row.provider.toLowerCase() === config.id.toLowerCase())
            ?.apiKeyEnvelope
        ),
        env: this.env
      })
    );
  }

  enabledExternalIds(): ScholarlyProviderId[] {
    return this.listConfigs()
      .filter((config) => config.id !== "INTERNAL" && config.enabled)
      .map((config) => config.id);
  }

  async cached<T>(
    providerId: ScholarlyProviderId,
    namespace: string,
    keyParts: Record<string, string | number | null | undefined>,
    loader: () => Promise<T>
  ): Promise<{ data: T; fromCache: boolean }> {
    const config = this.getConfig(providerId);
    const cacheKey = this.cache.buildKey(namespace, keyParts);
    const cached = await this.cache.get<T>(providerId, cacheKey, config);
    if (cached !== null) return { data: cached, fromCache: true };
    const data = await loader();
    await this.cache.set(providerId, cacheKey, data, config);
    return { data, fromCache: false };
  }

  async searchAll(
    query: string,
    limit: number,
    options: { includeInternal?: boolean } = {}
  ): Promise<{ records: ScholarlyRecord[]; errors: Array<{ provider: ScholarlyProviderId; code: string }> }> {
    const records: ScholarlyRecord[] = [];
    const errors: Array<{ provider: ScholarlyProviderId; code: string }> = [];
    const ids = this.listConfigs()
      .filter((config) => config.enabled)
      .map((config) => config.id)
      .filter((id) => (id === "INTERNAL" ? options.includeInternal !== false : true));

    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const provider = this.providers.get(id);
        if (!provider || !provider.descriptor.capabilities.search) return [];
        const outcome = await this.cached(id, "search", { query: query.trim().toLowerCase(), limit }, () =>
          provider.search(query, { limit })
        );
        return outcome.data;
      })
    );

    results.forEach((result, index) => {
      const providerId = ids[index]!;
      if (result.status === "fulfilled") {
        records.push(...result.value);
      } else {
        errors.push({ provider: providerId, code: providerErrorCode(result.reason) });
      }
    });
    return { records, errors };
  }

  async searchProvider(
    providerId: ScholarlyProviderId,
    query: string,
    limit: number
  ): Promise<ScholarlyRecord[]> {
    const provider = this.requireProvider(providerId);
    if (!provider.descriptor.capabilities.search) return [];
    const outcome = await this.cached(providerId, "search", { query: query.trim().toLowerCase(), limit }, () =>
      provider.search(query, { limit })
    );
    return outcome.data;
  }

  async getPaper(providerId: ScholarlyProviderId, ref: ProviderPaperRef): Promise<ScholarlyRecord | null> {
    const provider = this.requireProvider(providerId);
    const outcome = await this.cached(providerId, "paper", refCacheParts(ref), () =>
      provider.getPaper(ref)
    );
    return outcome.data;
  }

  async getReferences(
    providerId: ScholarlyProviderId,
    ref: ProviderPaperRef,
    limit: number
  ): Promise<ScholarlyRecord[]> {
    const provider = this.requireProvider(providerId);
    if (!provider.descriptor.capabilities.references) return [];
    const outcome = await this.cached(providerId, "references", { ...refCacheParts(ref), limit }, () =>
      provider.getReferences(ref, { limit })
    );
    return outcome.data;
  }

  async getCitations(
    providerId: ScholarlyProviderId,
    ref: ProviderPaperRef,
    limit: number
  ): Promise<ScholarlyRecord[]> {
    const provider = this.requireProvider(providerId);
    if (!provider.descriptor.capabilities.citations) return [];
    const outcome = await this.cached(providerId, "citations", { ...refCacheParts(ref), limit }, () =>
      provider.getCitations(ref, { limit })
    );
    return outcome.data;
  }

  async getRelated(
    providerId: ScholarlyProviderId,
    ref: ProviderPaperRef,
    limit: number
  ): Promise<ScholarlyRecord[]> {
    const provider = this.requireProvider(providerId);
    if (!provider.descriptor.capabilities.related) return [];
    const outcome = await this.cached(providerId, "related", { ...refCacheParts(ref), limit }, () =>
      provider.getRelated(ref, { limit })
    );
    return outcome.data;
  }

  /**
   * Gather one relationship mode from every enabled external provider that
   * supports it. Failures are reported as provider errors and never reject the
   * aggregate call, so one unavailable provider cannot disable exploration.
   */
  async gatherExternal(
    mode: "references" | "citations" | "related",
    ref: ProviderPaperRef,
    limitPerProvider: number
  ): Promise<{
    records: Array<{ provider: ScholarlyProviderId; record: ScholarlyRecord }>;
    errors: Array<{ provider: ScholarlyProviderId; code: string }>;
  }> {
    const records: Array<{ provider: ScholarlyProviderId; record: ScholarlyRecord }> = [];
    const errors: Array<{ provider: ScholarlyProviderId; code: string }> = [];
    const ids = this.enabledExternalIds().filter((id) => {
      const provider = this.providers.get(id);
      return Boolean(provider?.descriptor.capabilities[mode]);
    });
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const provider = this.requireProvider(id);
        if (mode === "references") return this.getReferences(id, ref, limitPerProvider);
        if (mode === "citations") return this.getCitations(id, ref, limitPerProvider);
        return this.getRelated(id, ref, limitPerProvider);
      })
    );
    results.forEach((result, index) => {
      const providerId = ids[index]!;
      if (result.status === "fulfilled") {
        for (const record of result.value) records.push({ provider: providerId, record });
      } else {
        errors.push({ provider: providerId, code: providerErrorCode(result.reason) });
      }
    });
    return { records, errors };
  }

  async health(id: ScholarlyProviderId, signal?: AbortSignal): Promise<ProviderHealth> {
    const provider = this.requireProvider(id);
    return provider.health(signal);
  }
}

export async function loadWorkspaceProviderRows(
  workspaceId: string,
  db: Pick<PrismaClient, "galaxyProviderConfig"> = undefined as never
): Promise<WorkspaceProviderConfigRow[]> {
  if (!db) return [];
  const rows = await db.galaxyProviderConfig.findMany({
    where: { workspaceId },
    select: {
      provider: true,
      enabled: true,
      cacheEnabled: true,
      cacheTtlHours: true,
      apiKeyEnvelope: true,
      apiKeyDestination: true,
      licenseAcknowledgedAt: true
    }
  });
  return rows;
}

export function parseProviderSlug(value: string): ScholarlyProviderId | null {
  const normalized = value.trim().toUpperCase().replace(/-/g, "_");
  return isScholarlyProviderId(normalized) ? normalized : null;
}

export function sanitizeProviderErrors(
  errors: readonly { provider: string; code: string }[]
): Array<{ provider: string; code: string }> {
  return errors.map((error) => ({ provider: error.provider.toLowerCase(), code: error.code }));
}
