import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  decodeRetrievalCursor,
  encodeRetrievalCursor,
  retrievalRequestBindingFingerprint,
  type RetrievalCursorBinding,
  type RetrievalCursorKey
} from "./cursor";

const SECRET = "test-cursor-secret-0123456789";
const KEY: RetrievalCursorKey = {
  score: 1 / 60 + 1 / 61,
  paperId: "paper-a",
  pageNumber: 3,
  ord: 7,
  chunkId: "chunk-a"
};

function binding(overrides: Partial<RetrievalCursorBinding> = {}): RetrievalCursorBinding {
  return {
    workspaceId: "ws-1",
    viewerId: "user-1",
    scope: "workspace",
    scopeId: null,
    query: "graph retrieval",
    filters: {
      paperIds: ["paper-b", "paper-a"],
      pageRange: { from: 2, to: 5 },
      blockKinds: ["TABLE", "PARAGRAPH"]
    },
    ...overrides
  };
}

describe("retrieval cursor", () => {
  it("round-trips a keyset position for the same binding", () => {
    const cursor = encodeRetrievalCursor(KEY, binding(), SECRET);
    expect(cursor).not.toContain("paper-a");
    expect(decodeRetrievalCursor(cursor, binding(), SECRET)).toEqual(KEY);
  });

  it("binds the fingerprint to a canonical filter order and deduplication", () => {
    const left = retrievalRequestBindingFingerprint(binding());
    const right = retrievalRequestBindingFingerprint(
      binding({
        filters: {
          paperIds: ["paper-a", "paper-b", "paper-a"],
          pageRange: { from: 2, to: 5 },
          blockKinds: ["PARAGRAPH", "TABLE", "TABLE"]
        }
      })
    );
    expect(left).toBe(right);
  });

  it.each([
    ["workspace", { workspaceId: "ws-2" }],
    ["viewer", { viewerId: "user-2" }],
    ["scope", { scope: "paper" as const, scopeId: "paper-a" }],
    ["query", { query: "different query" }],
    ["filters", { filters: { paperIds: ["paper-a"] } }]
  ])("rejects reuse across a different %s binding", (_label, overrides) => {
    const cursor = encodeRetrievalCursor(KEY, binding(), SECRET);
    expect(() => decodeRetrievalCursor(cursor, binding(overrides), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR", status: 400 })
    );
  });

  it("rejects a tampered signature", () => {
    const cursor = encodeRetrievalCursor(KEY, binding(), SECRET);
    const [body, signature] = cursor.split(".") as [string, string];
    const tampered = `${body}.${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(() => decodeRetrievalCursor(tampered, binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
  });

  it("rejects a tampered body", () => {
    const cursor = encodeRetrievalCursor(KEY, binding(), SECRET);
    const [, signature] = cursor.split(".") as [string, string];
    const forgedBody = Buffer.from(
      JSON.stringify({ v: 1, b: "forged", k: { s: 1, p: "x", pg: 1, o: 0, c: "y" } }),
      "utf8"
    ).toString("base64url");
    expect(() => decodeRetrievalCursor(`${forgedBody}.${signature}`, binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
  });

  it("rejects malformed and oversized cursors", () => {
    expect(() => decodeRetrievalCursor("", binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
    expect(() => decodeRetrievalCursor("no-dot", binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
    expect(() => decodeRetrievalCursor("a.b.c", binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
    expect(() => decodeRetrievalCursor("x".repeat(3_000), binding(), SECRET)).toThrowError(
      expect.objectContaining({ code: "INVALID_CURSOR" })
    );
  });

  it("rejects a signed envelope with an unknown version or invalid key", () => {
    const cases = [
      { v: 99, b: retrievalRequestBindingFingerprint(binding()), k: { s: 1, p: "p", pg: 1, o: 0, c: "c" } },
      { v: 1, b: retrievalRequestBindingFingerprint(binding()), k: { s: Number.NaN, p: "p", pg: 1, o: 0, c: "c" } },
      { v: 1, b: retrievalRequestBindingFingerprint(binding()), k: { s: 1, p: "", pg: 1, o: 0, c: "c" } },
      { v: 1, b: retrievalRequestBindingFingerprint(binding()), k: { s: 1, p: "p", pg: -1, o: 0, c: "c" } },
      { v: 1, b: retrievalRequestBindingFingerprint(binding()), k: { s: 1, p: "p", pg: 1, o: 1.5, c: "c" } }
    ];
    for (const envelope of cases) {
      const body = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
      const signature = createHmac("sha256", SECRET).update(body, "utf8").digest("base64url");
      expect(() => decodeRetrievalCursor(`${body}.${signature}`, binding(), SECRET)).toThrowError(
        expect.objectContaining({ code: "INVALID_CURSOR" })
      );
    }
  });

  it("does not expose the binding or key in the encoded value", () => {
    const cursor = encodeRetrievalCursor(KEY, binding(), SECRET);
    expect(cursor).not.toContain("ws-1");
    expect(cursor).not.toContain("user-1");
    expect(cursor).not.toContain("graph retrieval");
  });
});
