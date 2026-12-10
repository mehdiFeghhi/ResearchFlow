import { describe, expect, it, vi } from "vitest";
import { computeConfigFingerprint } from "@paper-viewer/db/embedding-identity";
import type { EmbeddingContract } from "../embedding/config";
import { EmbeddingError, type EmbeddingRuntimeConfig } from "../embedding/types";
import { embedRetrievalQuery, QueryEmbeddingError } from "./query-embedding";
import type { RetrievalV2Db } from "./scope";

const CONTRACT: EmbeddingContract = {
  provider: "openai-compatible",
  model: "test-embed",
  modelRevision: "rev-1",
  dimensions: 4,
  distanceMetric: "Cosine",
  normalization: "l2",
  representationType: "chunk"
};

const FINGERPRINT = computeConfigFingerprint(CONTRACT);

function runtime(overrides: Partial<EmbeddingRuntimeConfig> = {}): EmbeddingRuntimeConfig {
  return {
    provider: "openai-compatible",
    baseUrl: "https://embedding.example.test/v1",
    model: "test-embed",
    modelRevision: "rev-1",
    apiKey: "secret",
    dimensions: 4,
    distanceMetric: "Cosine",
    normalization: "l2",
    batchSize: 8,
    timeoutMs: 30_000,
    ...overrides
  };
}

const db = {} as RetrievalV2Db;

describe("query embedding contract", () => {
  it("embeds the original query with the active contract and applies normalization", async () => {
    const embedBatch = vi.fn(async (texts: readonly string[]) => texts.map(() => [3, 4, 0, 0]));
    const vector = await embedRetrievalQuery(
      {
        workspaceId: "ws-1",
        query: "Graph retrieval",
        contract: CONTRACT,
        configFingerprint: FINGERPRINT,
        timeoutMs: 2_000
      },
      db,
      {
        resolveRuntime: async () => runtime(),
        createProvider: () => ({ embedBatch })
      }
    );
    expect(embedBatch).toHaveBeenCalledWith(["Graph retrieval"]);
    expect(vector).toEqual([0.6, 0.8, 0, 0]);
  });

  it("rejects a runtime whose vector-space contract no longer matches the generation", async () => {
    await expect(
      embedRetrievalQuery(
        {
          workspaceId: "ws-1",
          query: "graph",
          contract: CONTRACT,
          configFingerprint: FINGERPRINT,
          timeoutMs: 2_000
        },
        db,
        {
          resolveRuntime: async () => runtime({ modelRevision: "rev-2" }),
          createProvider: () => ({ embedBatch: async () => [[1, 0, 0, 0]] })
        }
      )
    ).rejects.toMatchObject({ code: "embedding-config-error" });
  });

  it("classifies a missing embedding configuration without inventing a vector", async () => {
    await expect(
      embedRetrievalQuery(
        {
          workspaceId: "ws-1",
          query: "graph",
          contract: CONTRACT,
          configFingerprint: FINGERPRINT,
          timeoutMs: 2_000
        },
        db,
        {
          resolveRuntime: async () => {
            throw new EmbeddingError("not-configured", "not configured");
          }
        }
      )
    ).rejects.toMatchObject({ code: "embeddings-not-configured" });
  });

  it("classifies a provider dimension mismatch as an embedding failure", async () => {
    await expect(
      embedRetrievalQuery(
        {
          workspaceId: "ws-1",
          query: "graph",
          contract: CONTRACT,
          configFingerprint: FINGERPRINT,
          timeoutMs: 2_000
        },
        db,
        {
          resolveRuntime: async () => runtime(),
          createProvider: () => ({ embedBatch: async () => [[1, 2, 3]] })
        }
      )
    ).rejects.toMatchObject({ code: "embedding-failed" });
  });

  it("uses a retrieval-scoped timeout rather than the indexing timeout", async () => {
    let observedTimeout = 0;
    await embedRetrievalQuery(
      {
        workspaceId: "ws-1",
        query: "graph",
        contract: CONTRACT,
        configFingerprint: FINGERPRINT,
        timeoutMs: 1_500
      },
      db,
      {
        resolveRuntime: async () => runtime({ timeoutMs: 30_000 }),
        createProvider: (config) => {
          observedTimeout = config.timeoutMs;
          return { embedBatch: async () => [[1, 0, 0, 0]] };
        }
      }
    );
    expect(observedTimeout).toBe(1_500);
  });

  it("never fabricates a zero vector for an invalid response", async () => {
    await expect(
      embedRetrievalQuery(
        {
          workspaceId: "ws-1",
          query: "graph",
          contract: CONTRACT,
          configFingerprint: FINGERPRINT,
          timeoutMs: 2_000
        },
        db,
        {
          resolveRuntime: async () => runtime(),
          createProvider: () => ({ embedBatch: async () => [[0, 0, 0, 0]] })
        }
      )
    ).rejects.toBeInstanceOf(QueryEmbeddingError);
  });

  it("bounds the default embedding-config read with a statement timeout", async () => {
    const queryRaw = vi.fn(async () => []);
    const findUnique = vi.fn(async () => null);
    const tx = {
      $queryRaw: queryRaw,
      embeddingConfig: { findUnique }
    };
    const transaction = vi.fn(
      async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)
    );
    const boundedDb = { $transaction: transaction } as unknown as RetrievalV2Db;

    await expect(
      embedRetrievalQuery(
        {
          workspaceId: "ws-1",
          query: "graph",
          contract: CONTRACT,
          configFingerprint: FINGERPRINT,
          timeoutMs: 2_000
        },
        boundedDb
      )
    ).rejects.toMatchObject({ code: "embeddings-not-configured" });
    expect(transaction).toHaveBeenCalled();
    expect(queryRaw).toHaveBeenCalled();
    expect(findUnique).toHaveBeenCalled();
  });

  it("rejects a zero-norm query embedding for every normalization mode", async () => {
    for (const normalization of ["provider", "l2", "none"] as const) {
      const contract: EmbeddingContract = { ...CONTRACT, normalization };
      const fingerprint = computeConfigFingerprint(contract);
      await expect(
        embedRetrievalQuery(
          {
            workspaceId: "ws-1",
            query: "graph",
            contract,
            configFingerprint: fingerprint,
            timeoutMs: 2_000
          },
          db,
          {
            resolveRuntime: async () => runtime({ normalization }),
            createProvider: () => ({ embedBatch: async () => [[0, 0, 0, 0]] })
          }
        )
      ).rejects.toMatchObject({ code: "embedding-failed" });
    }
  });
});
