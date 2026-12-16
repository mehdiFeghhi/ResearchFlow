/**
 * Two-tier provider response cache.
 *
 * In-memory entries are bounded and short-lived. PostgreSQL persistence is only
 * used when the provider licensing policy AND workspace configuration allow
 * persistent caching; otherwise nothing is written to ScholarlyRecordCache.
 */

import type { PrismaClient } from "@prisma/client";
import { PROVIDER_SLUGS } from "./types";
import type { ResolvedProviderConfig, ScholarlyProviderId } from "./types";

export type CacheDb = {
  scholarlyRecordCache: {
    findUnique(args: {
      where: { provider_cacheKey: { provider: string; cacheKey: string } };
    }): Promise<{ payload: unknown; expiresAt: Date } | null>;
    upsert(args: {
      where: { provider_cacheKey: { provider: string; cacheKey: string } };
      create: {
        provider: string;
        cacheKey: string;
        payload: unknown;
        expiresAt: Date;
      };
      update: { payload: unknown; expiresAt: Date };
    }): Promise<unknown>;
    deleteMany(args: { where: { expiresAt: { lt: Date } } }): Promise<{ count: number }>;
  };
};

type MemoryEntry = { payload: unknown; expiresAt: number };

export type GalaxyCacheOptions = {
  db?: CacheDb | PrismaClient | null;
  now?: () => number;
  maxMemoryEntries?: number;
  /** Non-persistent (license-restricted) providers keep memory entries short. */
  memoryOnlyTtlMs?: number;
};

const MAX_CACHE_KEY_LENGTH = 500;

export class GalaxyCache {
  private readonly memory = new Map<string, MemoryEntry>();
  private readonly db: CacheDb | null;
  private readonly now: () => number;
  private readonly maxMemoryEntries: number;
  private readonly memoryOnlyTtlMs: number;

  constructor(options: GalaxyCacheOptions = {}) {
    this.db = (options.db as CacheDb | null | undefined) ?? null;
    this.now = options.now ?? Date.now;
    this.maxMemoryEntries = options.maxMemoryEntries ?? 500;
    this.memoryOnlyTtlMs = options.memoryOnlyTtlMs ?? 5 * 60_000;
  }

  buildKey(namespace: string, parts: Record<string, string | number | null | undefined>): string {
    const normalized = Object.entries(parts)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${key}=${String(value)}`)
      .join("&");
    const raw = `${namespace}${normalized ? `?${normalized}` : ""}`;
    return raw.length > MAX_CACHE_KEY_LENGTH ? raw.slice(0, MAX_CACHE_KEY_LENGTH) : raw;
  }

  async get<T>(
    provider: ScholarlyProviderId,
    cacheKey: string,
    config: ResolvedProviderConfig
  ): Promise<T | null> {
    const slug = PROVIDER_SLUGS[provider];
    const memKey = `${slug}:${cacheKey}`;
    const now = this.now();
    const hit = this.memory.get(memKey);
    if (hit) {
      if (hit.expiresAt > now) return hit.payload as T;
      this.memory.delete(memKey);
    }
    if (!this.db || !config.persistentCacheEnabled || !config.persistentCacheAllowed) {
      return null;
    }
    const row = await this.db.scholarlyRecordCache
      .findUnique({ where: { provider_cacheKey: { provider: slug, cacheKey } } })
      .catch(() => null);
    if (!row) return null;
    if (new Date(row.expiresAt).getTime() <= now) {
      return null;
    }
    const ttlMs = config.cacheTtlHours * 3_600_000;
    this.storeMemory(memKey, row.payload, Math.min(ttlMs, now + ttlMs - now));
    return row.payload as T;
  }

  async set<T>(
    provider: ScholarlyProviderId,
    cacheKey: string,
    payload: T,
    config: ResolvedProviderConfig
  ): Promise<void> {
    if (!config.enabled) return;
    const slug = PROVIDER_SLUGS[provider];
    const now = this.now();
    const ttlMs = config.cacheTtlHours * 3_600_000;
    const memoryTtlMs = config.persistentCacheAllowed
      ? ttlMs
      : Math.min(ttlMs, this.memoryOnlyTtlMs);
    this.storeMemory(`${slug}:${cacheKey}`, payload, now + memoryTtlMs);

    if (!this.db || !config.persistentCacheEnabled || !config.persistentCacheAllowed) {
      return;
    }
    const expiresAt = new Date(now + ttlMs);
    await this.db.scholarlyRecordCache
      .upsert({
        where: { provider_cacheKey: { provider: slug, cacheKey } },
        create: { provider: slug, cacheKey, payload: payload as never, expiresAt },
        update: { payload: payload as never, expiresAt }
      })
      .catch(() => undefined);
  }

  async pruneExpired(): Promise<number> {
    if (!this.db) return 0;
    const result = await this.db.scholarlyRecordCache
      .deleteMany({ where: { expiresAt: { lt: new Date(this.now()) } } })
      .catch(() => ({ count: 0 }));
    return result.count;
  }

  clearMemory(): void {
    this.memory.clear();
  }

  private storeMemory(key: string, payload: unknown, expiresAt: number): void {
    if (this.memory.size >= this.maxMemoryEntries) {
      const oldestKey = this.memory.keys().next().value;
      if (typeof oldestKey === "string") this.memory.delete(oldestKey);
    }
    this.memory.set(key, { payload, expiresAt });
  }
}

export function createGalaxyCache(options: GalaxyCacheOptions = {}): GalaxyCache {
  return new GalaxyCache(options);
}
