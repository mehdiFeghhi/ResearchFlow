import { describe, expect, it, vi } from "vitest";
import type { GalaxyEnv } from "./types";
import { GalaxyCache, type CacheDb } from "./cache";
import {
  PROVIDER_DESCRIPTORS,
  resolveProviderConfig,
  resolveProviderConfigs,
  toPublicProviderStatus
} from "./config";
import type { ResolvedProviderConfig, WorkspaceProviderConfigRow } from "./types";

function config(
  id: ResolvedProviderConfig["id"],
  env: GalaxyEnv = {},
  workspaceRows: WorkspaceProviderConfigRow[] = []
): ResolvedProviderConfig {
  return resolveProviderConfig(id, { env, workspaceRows });
}

describe("scholarly provider configuration", () => {
  it("enables local/internal providers by default and keeps external providers independent", () => {
    const configs = resolveProviderConfigs({ env: {} });
    const byId = Object.fromEntries(configs.map((entry) => [entry.id, entry]));
    expect(byId.INTERNAL?.enabled).toBe(true);
    expect(byId.OPENALEX?.enabled).toBe(true);
    expect(byId.CROSSREF?.enabled).toBe(true);
    expect(byId.ARXIV?.enabled).toBe(true);
    expect(byId.SEMANTIC_SCHOLAR?.enabled).toBe(false);
    expect(byId.SEMANTIC_SCHOLAR?.reason).toBe("disabled_by_environment");
  });

  it("lets an operator disable a provider by environment and a workspace admin override workspace enablement", () => {
    expect(
      config("OPENALEX", { GALAXY_OPENALEX_ENABLED: "false" }).enabled
    ).toBe(false);
    const row: WorkspaceProviderConfigRow = {
      provider: "openalex",
      enabled: false,
      cacheEnabled: null,
      cacheTtlHours: 48,
      apiKeyEnvelope: null,
      apiKeyDestination: null,
      licenseAcknowledgedAt: null
    };
    const resolved = config("OPENALEX", {}, [row]);
    expect(resolved.enabled).toBe(false);
    expect(resolved.reason).toBe("disabled_by_workspace");
    expect(resolved.cacheTtlHours).toBe(48);
    expect(resolved.configSource).toBe("workspace");
  });

  it("never lets a workspace row override an operator environment disable", () => {
    const enabledRow: WorkspaceProviderConfigRow = {
      provider: "openalex",
      enabled: true,
      cacheEnabled: null,
      cacheTtlHours: null,
      apiKeyEnvelope: null,
      apiKeyDestination: null,
      licenseAcknowledgedAt: null
    };
    const openAlex = config(
      "OPENALEX",
      { GALAXY_OPENALEX_ENABLED: "false" },
      [enabledRow]
    );
    expect(openAlex.enabled).toBe(false);
    expect(openAlex.reason).toBe("disabled_by_environment");

    const s2Row: WorkspaceProviderConfigRow = {
      ...enabledRow,
      provider: "semantic_scholar",
      licenseAcknowledgedAt: new Date("2026-12-01T00:00:00Z")
    };
    const s2 = config("SEMANTIC_SCHOLAR", {}, [s2Row]);
    expect(s2.enabled).toBe(false);
    expect(s2.reason).toBe("disabled_by_environment");
  });

  it("refuses Semantic Scholar persistent cache unless explicitly allowed by the operator", () => {
    const ackEnv = {
      GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true",
      GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED: "true"
    };
    expect(config("SEMANTIC_SCHOLAR", ackEnv).persistentCacheAllowed).toBe(false);
    expect(config("SEMANTIC_SCHOLAR", ackEnv).persistentCacheEnabled).toBe(false);
    const allowed = config("SEMANTIC_SCHOLAR", {
      ...ackEnv,
      GALAXY_SEMANTIC_SCHOLAR_ALLOW_PERSISTENT_CACHE: "true"
    });
    expect(allowed.persistentCacheAllowed).toBe(true);
    expect(allowed.persistentCacheEnabled).toBe(true);
  });

  it("never returns credentials in public provider status", () => {
    const resolved = config("OPENALEX", {
      GALAXY_OPENALEX_API_KEY: "secret-oa-key",
      GALAXY_OPENALEX_MAILTO: "ops@example.test"
    });
    const status = toPublicProviderStatus(resolved, {
      hasWorkspaceCredential: false,
      env: {
        GALAXY_OPENALEX_API_KEY: "secret-oa-key",
        GALAXY_OPENALEX_MAILTO: "ops@example.test"
      }
    });
    expect(JSON.stringify(status)).not.toContain("secret-oa-key");
    expect(status.hasEnvironmentCredential).toBe(true);
    expect(status.attribution).toBe(PROVIDER_DESCRIPTORS.OPENALEX.attribution);
    expect(status.termsUrl).toContain("openalex");
    expect(status.cache.persistentAllowed).toBe(true);
  });

  it("fails closed when a stored workspace credential cannot be decrypted or is bound to another destination", () => {
    const mismatched: WorkspaceProviderConfigRow = {
      provider: "openalex",
      enabled: null,
      cacheEnabled: null,
      cacheTtlHours: null,
      apiKeyEnvelope: "not-a-valid-envelope",
      apiKeyDestination: "https://other.example.test",
      licenseAcknowledgedAt: null
    };
    const resolved = config("OPENALEX", {}, [mismatched]);
    expect(resolved.apiKey).toBeNull();
    expect(resolved.reason).toBe("credential_unavailable");
    expect(resolved.enabled).toBe(false);
  });

  it("range-clamps timeout, retries and cache TTL", () => {
    const resolved = config("CROSSREF", {
      GALAXY_PROVIDER_TIMEOUT_MS: "999999",
      GALAXY_PROVIDER_MAX_RETRIES: "99",
      GALAXY_PROVIDER_CACHE_TTL_HOURS: "0"
    });
    expect(resolved.timeoutMs).toBe(30_000);
    expect(resolved.maxRetries).toBe(5);
    expect(resolved.cacheTtlHours).toBe(1);
  });
});

describe("GalaxyCache license-aware persistence", () => {
  function fakeDb() {
    const store = new Map<string, { payload: unknown; expiresAt: Date }>();
    const db: CacheDb = {
      scholarlyRecordCache: {
        findUnique: vi.fn(async ({ where }) => {
          const key = `${where.provider_cacheKey.provider}:${where.provider_cacheKey.cacheKey}`;
          const row = store.get(key);
          return row ? { payload: row.payload, expiresAt: row.expiresAt } : null;
        }),
        upsert: vi.fn(async ({ where, create, update }) => {
          const key = `${where.provider_cacheKey.provider}:${where.provider_cacheKey.cacheKey}`;
          const existing = store.get(key);
          store.set(key, {
            payload: existing ? update.payload : create.payload,
            expiresAt: existing ? update.expiresAt : create.expiresAt
          });
          return {};
        }),
        deleteMany: vi.fn(async () => ({ count: 0 }))
      }
    };
    return { db, store };
  }

  it("does not write persistent cache for license-restricted Semantic Scholar", async () => {
    const { db, store } = fakeDb();
    const s2 = config(
      "SEMANTIC_SCHOLAR",
      {
        GALAXY_SEMANTIC_SCHOLAR_ENABLED: "true",
        GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED: "true"
      },
      []
    );
    const cache = new GalaxyCache({ db, now: () => 1000 });
    await cache.set("SEMANTIC_SCHOLAR", "paper?x=1", { title: "cached" }, s2);
    expect(store.size).toBe(0);
    expect(db.scholarlyRecordCache.upsert).not.toHaveBeenCalled();
    // A short-lived in-memory entry is still available in-process.
    expect(await cache.get("SEMANTIC_SCHOLAR", "paper?x=1", s2)).toEqual({ title: "cached" });
  });

  it("persists cache for OpenAlex when allowed and workspace cache is enabled", async () => {
    const { db, store } = fakeDb();
    const openalex = config("OPENALEX", { GALAXY_PROVIDER_CACHE_TTL_HOURS: "12" });
    const cache = new GalaxyCache({ db, now: () => 1000 });
    await cache.set("OPENALEX", "search?q=graphs", { results: [] }, openalex);
    expect(store.size).toBe(1);
    expect(db.scholarlyRecordCache.upsert).toHaveBeenCalledTimes(1);
    const fresh = new GalaxyCache({ db, now: () => 2000 });
    expect(await fresh.get("OPENALEX", "search?q=graphs", openalex)).toEqual({ results: [] });
  });

  it("respects workspace cacheEnabled=false and expired rows", async () => {
    const { db, store } = fakeDb();
    const row: WorkspaceProviderConfigRow = {
      provider: "openalex",
      enabled: null,
      cacheEnabled: false,
      cacheTtlHours: null,
      apiKeyEnvelope: null,
      apiKeyDestination: null,
      licenseAcknowledgedAt: null
    };
    const openalex = config("OPENALEX", {}, [row]);
    const cache = new GalaxyCache({ db, now: () => 1000 });
    await cache.set("OPENALEX", "search?q=x", { results: [1] }, openalex);
    expect(store.size).toBe(0);

    const allowed = config("OPENALEX", {});
    await cache.set("OPENALEX", "search?q=y", { results: [2] }, allowed);
    const key = "openalex:search?q=y";
    expect(store.get(key)?.expiresAt.getTime()).toBe(1000 + 24 * 3_600_000);
    const later = new GalaxyCache({ db, now: () => 1000 + 25 * 3_600_000 });
    expect(await later.get("OPENALEX", "search?q=y", allowed)).toBeNull();
  });

  it("builds deterministic keys regardless of property order", () => {
    const cache = new GalaxyCache();
    expect(cache.buildKey("search", { b: 2, a: "x", c: undefined })).toBe(
      cache.buildKey("search", { a: "x", b: 2 })
    );
  });
});
