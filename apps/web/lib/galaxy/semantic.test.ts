import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  deriveEmbeddingSemanticRelationships,
  deriveLexicalSemanticRelationships,
  expandSemanticRelationships
} from "./semantic";
import type { EmbeddingProviderAdapter } from "../embedding/provider";
import type { EmbeddingRuntimeConfig } from "../embedding/types";

function fakeDb() {
  const upserts: Array<{ create: Record<string, unknown>; update: Record<string, unknown> }> = [];
  const db = {
    paperRelationship: {
      findMany: vi.fn(async () => []),
      upsert: vi.fn(async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => {
        upserts.push(args);
        return {};
      })
    }
  };
  return { db: db as unknown as PrismaClient, upserts, mockDb: db };
}

const focus = { id: "focal", title: "Graph Retrieval Systems", abstract: "Graph retrieval with dense vectors and citations" };
const candidates = [
  { id: "c1", title: "Graph Retrieval Systems", abstract: "Dense vectors for graph retrieval and citation analysis" },
  { id: "c2", title: "Unrelated Botany", abstract: "Photosynthesis in alpine plants" }
];

describe("lexical semantic relationships", () => {
  it("stores actual lexical cosine evidence only above threshold", async () => {
    const { db, upserts } = fakeDb();
    const count = await deriveLexicalSemanticRelationships(db, { focus, candidates });
    expect(count).toBe(1);
    expect(upserts).toHaveLength(1);
    const create = upserts[0]!.create as {
      type: string;
      score: number;
      derivationMethod: string;
      evidence: Record<string, unknown>;
      sourcePaperId: string;
      targetPaperId: string;
    };
    expect(create.type).toBe("SEMANTIC_SIMILARITY");
    expect(create.sourcePaperId).toBe("c1");
    expect(create.targetPaperId).toBe("focal");
    expect(create.derivationMethod).toBe("lexical_cosine");
    expect(create.evidence.method).toBe("lexical_term_cosine");
    expect(typeof create.evidence.score).toBe("number");
    expect(create.score).toBe(create.evidence.score);
    expect(create.evidence).not.toHaveProperty("model");
  });

  it("does not overwrite an existing semantic relationship with lexical evidence", async () => {
    const { db, upserts, mockDb } = fakeDb();
    (mockDb.paperRelationship.findMany as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { sourcePaperId: "c1", targetPaperId: "focal" }
    ]);
    const count = await deriveLexicalSemanticRelationships(db, { focus, candidates });
    expect(count).toBe(0);
    expect(upserts).toHaveLength(0);
  });
});

describe("embedding semantic relationships", () => {
  const runtime: EmbeddingRuntimeConfig = {
    provider: "openai-compatible",
    baseUrl: "https://example.test",
    model: "test-embedding-model",
    modelRevision: "rev-1",
    apiKey: "secret",
    dimensions: 2,
    distanceMetric: "Cosine",
    normalization: "l2",
    batchSize: 8,
    timeoutMs: 1000
  };

  function provider(vectors: number[][]): EmbeddingProviderAdapter {
    return {
      embedBatch: vi.fn(async () => vectors)
    };
  }

  it("reuses the configured workspace embedding provider and records model evidence", async () => {
    const { db, upserts } = fakeDb();
    const result = await deriveEmbeddingSemanticRelationships(db, {
      workspaceId: "ws-1",
      focus,
      candidates,
      dependencies: {
        resolveRuntime: async () => runtime,
        createProvider: () => provider([[1, 0], [1, 0], [0, 1]])
      }
    });
    expect(result).toEqual({ method: "embedding_cosine", relationships: 1, failureCode: null });
    const create = upserts[0]!.create as { evidence: Record<string, unknown>; score: number };
    expect(create.evidence).toMatchObject({
      method: "embedding_cosine",
      model: "test-embedding-model",
      modelRevision: "rev-1",
      dimensions: 2
    });
    expect(create.score).toBeCloseTo(1, 5);
    expect(JSON.stringify(create)).not.toContain("secret");
  });

  it("falls back to lexical evidence when embeddings are not configured or fail", async () => {
    const { db, upserts } = fakeDb();
    const notConfigured = await expandSemanticRelationships(db, {
      workspaceId: "ws-1",
      focus,
      candidates,
      dependencies: {
        resolveRuntime: async () => {
          throw new Error("not configured");
        }
      }
    });
    expect(notConfigured.method).toBe("lexical_term_cosine");
    expect(notConfigured.failureCode).toBe("embeddings_not_configured");
    expect(notConfigured.relationships).toBe(1);
    expect((upserts[0]!.create as { evidence: Record<string, unknown> }).evidence.method).toBe(
      "lexical_term_cosine"
    );

    const failed = await deriveEmbeddingSemanticRelationships(fakeDb().db, {
      workspaceId: "ws-1",
      focus,
      candidates,
      dependencies: {
        resolveRuntime: async () => runtime,
        createProvider: () => ({
          ...provider([]),
          embedBatch: async () => {
            throw new Error("provider down");
          }
        })
      }
    });
    expect(failed).toEqual({ method: "skipped", relationships: 0, failureCode: "embedding_failed" });
  });
});
