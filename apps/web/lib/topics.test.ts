import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TopicDto } from "@paper-viewer/db/topic-graph";

const mocks = vi.hoisted(() => ({
  listTopics: vi.fn(),
  safeFetchUrl: vi.fn()
}));

vi.mock("@paper-viewer/db", () => ({ prisma: {} }));
vi.mock("./topic-service", () => ({ listTopics: mocks.listTopics }));
vi.mock("./safe-fetch-url", () => ({ safeFetchUrl: mocks.safeFetchUrl }));

const { assignTopics, getExistingTopics } = await import("./topics");

const now = new Date("2026-11-25T12:00:00.000Z");
function topic(id: string, name: string, parentId: string | null, depth = 0): TopicDto {
  return {
    id,
    parentId,
    name,
    slug: id,
    description: null,
    sortOrder: 0,
    depth,
    archivedAt: null,
    archiveBatchId: null,
    createdAt: now,
    updatedAt: now
  };
}

const config = {
  baseUrl: "https://llm.example/v1",
  model: "test-model",
  apiKey: "sk-secret"
};

function completion(content: unknown): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

describe("P2-T05 canonical topic classification", () => {
  beforeEach(() => {
    mocks.listTopics.mockReset();
    mocks.safeFetchUrl.mockReset();
  });

  it("returns canonical candidates with root-to-topic paths", async () => {
    mocks.listTopics.mockResolvedValue([
      topic("root", "LLM Serving", null, 0),
      topic("child", "KV Cache", "root", 1)
    ]);
    await expect(getExistingTopics("ws-1")).resolves.toEqual([
      { id: "root", name: "LLM Serving", path: "LLM Serving" },
      { id: "child", name: "KV Cache", path: "LLM Serving / KV Cache" }
    ]);
    expect(mocks.listTopics).toHaveBeenCalledWith(expect.anything(), { workspaceId: "ws-1" });
  });

  it("validates model ids/names and sends the canonical prompt", async () => {
    mocks.safeFetchUrl.mockResolvedValue(
      completion({
        topicIds: ["child", "not-in-workspace"],
        newTopicNames: ["KV Cache", "New Topic", "new topic"]
      })
    );

    const result = await assignTopics({
      config,
      title: "A paper",
      abstract: "Abstract",
      keywords: ["kw"],
      existingTopics: [
        { id: "root", name: "LLM Serving", path: "LLM Serving" },
        { id: "child", name: "KV Cache", path: "LLM Serving / KV Cache" }
      ]
    });

    expect(result).toEqual({ topicIds: ["child"], newTopicNames: ["New Topic"] });
    const init = mocks.safeFetchUrl.mock.calls[0]![1] as RequestInit;
    const body = JSON.parse(String(init.body)) as { messages: { content: string }[] };
    expect(body.messages[1]!.content).toContain("child | LLM Serving / KV Cache");
    expect(body.messages[1]!.content).toContain('{"topicIds"');
  });

  it("falls back to source keywords when the provider or payload is unusable", async () => {
    mocks.safeFetchUrl.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    await expect(
      assignTopics({
        config,
        title: "A paper",
        abstract: "Abstract",
        keywords: ["fallback one", "fallback two"],
        existingTopics: []
      })
    ).resolves.toEqual({ topicIds: [], newTopicNames: ["fallback one", "fallback two"] });

    mocks.safeFetchUrl.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), {
        status: 200
      })
    );
    await expect(
      assignTopics({
        config,
        title: "A paper",
        abstract: "Abstract",
        keywords: ["fallback three"],
        existingTopics: []
      })
    ).resolves.toEqual({ topicIds: [], newTopicNames: ["fallback three"] });
  });
});
