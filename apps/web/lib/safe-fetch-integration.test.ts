/**
 * P1-T03 integration checks: migrated callers really go through safeFetchUrl,
 * and a blocked destination never reaches the transport (and therefore never
 * opens a socket). All DNS and transport seams are local — no network access.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { researchPreferences: { findUnique: vi.fn() }, workspacePaper: { findMany: vi.fn() } }
}));
vi.mock("@paper-viewer/db", () => ({ prisma: prismaMock }));

import { requestChatCompletions } from "./llm";
import { assignTopics } from "./topics";
import { sendFeishuCard } from "./feishu";
import {
  SafeFetchError,
  setSafeFetchDnsLookupForTests,
  setSafeFetchTransportForTests
} from "./safe-fetch-url";

const transport = vi.fn(async () => new Response("{}"));
const config = { baseUrl: "https://llm.example/v1", model: "test-model", apiKey: "sk-super-secret-key" };

describe("migrated outbound paths reject blocked destinations", () => {
  beforeEach(() => {
    transport.mockClear();
    setSafeFetchTransportForTests(transport);
    // Every hostname resolves into RFC1918 space, so validation must reject
    // before the transport is ever reached.
    setSafeFetchDnsLookupForTests(async () => [{ address: "10.0.0.5", family: 4 }]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    setSafeFetchTransportForTests(undefined);
    setSafeFetchDnsLookupForTests(undefined);
    vi.restoreAllMocks();
  });

  it("LLM chat never sends the API key to a blocked destination", async () => {
    const error = await requestChatCompletions(config, { model: "test-model" }).catch((caught) => caught);

    expect(error).toBeInstanceOf(SafeFetchError);
    expect(transport).not.toHaveBeenCalled();
    // Error text is safe to surface: no credential or Authorization header.
    expect(String(error?.message)).not.toContain(config.apiKey);
    expect(String(error?.message)).not.toContain("Bearer");
  });

  it("topic classification never sends the API key to a blocked destination", async () => {
    await expect(
      assignTopics({ config, title: "t", abstract: "a", keywords: [], existingTopics: [] })
    ).rejects.toBeInstanceOf(SafeFetchError);
    expect(transport).not.toHaveBeenCalled();
  });

  it("Feishu webhook posts never reach a blocked destination", async () => {
    const accepted = await sendFeishuCard(
      "https://hooks.example/bot/secret-token",
      {},
      { delay: async () => {} }
    );

    expect(accepted).toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });
});
