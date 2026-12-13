import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { TaskHandlerContext } from "../background/handlers";
import type { EmbeddingClient } from "./client";
import { createEmbeddingTaskHandler, EMBEDDING_HANDLERS, EMBEDDING_TASK_TYPE } from "./task-handler";
import type { EmbeddingRuntimeConfig, EmbeddingModelInfo } from "./types";

vi.mock("@paper-viewer/db", () => ({
  prisma: { workspacePaper: { findUnique: vi.fn() } }
}));

const CONFIG: EmbeddingRuntimeConfig = {
  provider: "openai-compatible",
  baseUrl: "https://embed.example/v1",
  model: "text-embedding-test",
  modelRevision: "rev-1",
  apiKey: "sk-secret-value",
  dimensions: 3,
  distanceMetric: "Cosine",
  normalization: "provider",
  batchSize: 8,
  timeoutMs: 5_000
};

function setup(overrides: {
  findPaper?: Mock<
    (workspaceId: string, paperId: string) => Promise<{ paper: { title: string; abstract: string | null } } | null>
  >;
  loadFullText?: Mock<(paperId: string, workspaceId: string) => Promise<string | null>>;
  embedBatch?: Mock<
    (
      texts: readonly string[],
      options?: { onProgress?: (done: number, total: number) => void }
    ) => Promise<number[][]>
  >;
} = {}) {
  const embedBatch =
    overrides.embedBatch ??
    vi.fn(async (texts: readonly string[], options?: { onProgress?: (done: number, total: number) => void }) => {
      options?.onProgress?.(texts.length, texts.length);
      return texts.map(() => [0.1, 0.2, 0.3]);
    });
  const client: EmbeddingClient = {
    embed: vi.fn(async () => [0.1, 0.2, 0.3]),
    embedBatch,
    getModelInfo: vi.fn(
      (): EmbeddingModelInfo => ({
        provider: "openai-compatible",
        model: "text-embedding-test",
        modelRevision: "rev-1",
        dimensions: 3,
        distanceMetric: "Cosine",
        normalization: "provider",
        batchSize: 8,
        timeoutMs: 5_000
      })
    )
  };
  const findPaper =
    overrides.findPaper ?? vi.fn(async () => ({ paper: { title: "Paper title", abstract: "Paper abstract" } }));
  const loadFullText = overrides.loadFullText ?? vi.fn(async () => null);
  const resolveConfig = vi.fn(async () => CONFIG);
  const createClient = vi.fn(() => client);
  const reportProgress = vi.fn(async () => {});

  const handler = createEmbeddingTaskHandler({
    findPaper,
    loadFullText,
    resolveConfig,
    createClient
  });
  const context: TaskHandlerContext = {
    taskId: "task-1",
    workspaceId: "ws-1",
    type: EMBEDDING_TASK_TYPE,
    payload: { paperId: "paper-1" },
    reportProgress
  };
  return { handler, context, embedBatch, findPaper, loadFullText, resolveConfig, createClient, reportProgress };
}

describe("embedding.generate handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("embeds a workspace paper and returns metadata only", async () => {
    const { handler, context, findPaper, resolveConfig, reportProgress } = setup();

    const result = await handler(context);

    expect(findPaper).toHaveBeenCalledWith("ws-1", "paper-1");
    expect(resolveConfig).toHaveBeenCalledWith("ws-1");
    expect(result).toMatchObject({ model: "text-embedding-test", dimensions: 3, chunks: 1 });
    expect(result.vectorsChecksum).toMatch(/^[0-9a-f]{64}$/);
    expect(reportProgress).toHaveBeenCalledWith(100, "embedded 1 chunk(s)");

    // No vectors, document text or credential may leave the handler.
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("0.1");
    expect(serialized).not.toContain("Paper title");
    expect(serialized).not.toContain("Paper abstract");
    expect(serialized).not.toContain(CONFIG.apiKey);
  });

  it("prefers full text when extraction succeeds", async () => {
    const { handler, context, embedBatch } = setup({
      loadFullText: vi.fn(async () => "full document body ".repeat(50))
    });

    await handler(context);

    const inputs = embedBatch.mock.calls[0]![0] as string[];
    expect(inputs.join(" ")).toContain("full document body");
    expect(inputs.join(" ")).not.toContain("Paper title");
  });

  it("falls back to title and abstract when no PDF text is available", async () => {
    const { handler, context, embedBatch } = setup();

    await handler(context);

    const inputs = embedBatch.mock.calls[0]![0] as string[];
    expect(inputs[0]).toContain("Paper title");
    expect(inputs[0]).toContain("Paper abstract");
  });

  it("refuses papers outside the task's workspace", async () => {
    const { handler, context, resolveConfig } = setup({ findPaper: vi.fn(async () => null) });

    await expect(handler(context)).rejects.toThrow("not available in this workspace");
    expect(resolveConfig).not.toHaveBeenCalled();
  });

  it("uses the task workspace even when the payload tries to override it", async () => {
    const { handler, context, findPaper, resolveConfig } = setup();

    await handler({
      ...context,
      payload: { paperId: "paper-1", workspaceId: "attacker-workspace" }
    });

    expect(findPaper).toHaveBeenCalledWith("ws-1", "paper-1");
    expect(resolveConfig).toHaveBeenCalledWith("ws-1");
  });

  it("requires a paperId in the payload", async () => {
    const { handler, context } = setup();
    await expect(handler({ ...context, payload: {} })).rejects.toThrow("paperId");
    await expect(handler({ ...context, payload: { paperId: 42 } })).rejects.toThrow("paperId");
  });

  it("fails the task when there is no text to embed", async () => {
    const { handler, context } = setup({
      findPaper: vi.fn(async () => ({ paper: { title: "  ", abstract: null } })),
      loadFullText: vi.fn(async () => null)
    });
    await expect(handler(context)).rejects.toThrow("no text");
  });

  it("is deterministic for identical input (safe to retry)", async () => {
    const first = setup();
    const second = setup();
    expect(await first.handler(first.context)).toEqual(await second.handler(second.context));
  });

  it("registers exactly the documented task type", () => {
    expect(EMBEDDING_TASK_TYPE).toBe("embedding.generate");
    expect(Object.keys(EMBEDDING_HANDLERS)).toEqual(["embedding.generate"]);
    expect(typeof EMBEDDING_HANDLERS["embedding.generate"]).toBe("function");
  });
});
