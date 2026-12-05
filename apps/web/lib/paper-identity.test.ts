import { describe, expect, it } from "vitest";
import {
  canonicalizeArxivId,
  canonicalizeDoi,
  canonicalizePaperIdentity,
  normalizeTitle
} from "./paper-identity";

/**
 * F-02 — one canonical spelling per DOI/arXiv identity. Each case documents an
 * explicit choice from docs/architecture/PAPER-IDENTITY-RESOLUTION.md.
 */
describe("canonicalizeDoi", () => {
  it("maps bare, doi:, http, https and dx.doi.org forms to the same identity", () => {
    const expected = "10.1145/3368089.3409700";
    for (const raw of [
      "10.1145/3368089.3409700",
      "  10.1145/3368089.3409700  ",
      "doi:10.1145/3368089.3409700",
      "DOI: 10.1145/3368089.3409700",
      "https://doi.org/10.1145/3368089.3409700",
      "http://doi.org/10.1145/3368089.3409700",
      "https://dx.doi.org/10.1145/3368089.3409700",
      "http://dx.doi.org/10.1145/3368089.3409700",
      "doi.org/10.1145/3368089.3409700"
    ]) {
      expect(canonicalizeDoi(raw), raw).toBe(expected);
    }
  });

  it("folds case but preserves meaningful suffix characters", () => {
    expect(canonicalizeDoi("10.1000/ABC-DEF_12.34(5);6:7")).toBe(
      "10.1000/abc-def_12.34(5);6:7"
    );
  });

  it("decodes percent-encoded URL forms exactly once", () => {
    expect(canonicalizeDoi("https://doi.org/10.1000%2Fabc%2Edef")).toBe("10.1000/abc.def");
    expect(canonicalizeDoi("10.1000%2Fabc")).toBe("10.1000/abc");
    expect(canonicalizeDoi("https://doi.org/10.1000/%ZZ")).toBeNull();
  });

  it("rejects empty, malformed and non-DOI strings instead of treating them as identity", () => {
    for (const raw of [
      "",
      "   ",
      null,
      undefined,
      "not-a-doi",
      "https://example.com/paper",
      "10.123/too-short-prefix",
      "10.12345/",
      "10.12345/has space"
    ]) {
      expect(canonicalizeDoi(raw), String(raw)).toBeNull();
    }
  });
});

describe("canonicalizeArxivId", () => {
  it("maps prefix, URL and bare modern forms to the same identity", () => {
    const expected = "2307.08691";
    for (const raw of [
      "2307.08691",
      " 2307.08691 ",
      "arXiv:2307.08691",
      "ARXIV: 2307.08691",
      "https://arxiv.org/abs/2307.08691",
      "http://arxiv.org/pdf/2307.08691",
      "https://arxiv.org/pdf/2307.08691.pdf",
      "https://www.arxiv.org/abs/2307.08691",
      "https://export.arxiv.org/abs/2307.08691"
    ]) {
      expect(canonicalizeArxivId(raw), raw).toBe(expected);
    }
  });

  it("drops the version suffix: version is publication metadata, not identity", () => {
    expect(canonicalizeArxivId("2307.08691v2")).toBe("2307.08691");
    expect(canonicalizeArxivId("arXiv:2307.08691v12")).toBe("2307.08691");
    expect(canonicalizeArxivId("https://arxiv.org/abs/2307.08691v3")).toBe("2307.08691");
  });

  it("supports old-style identifiers and folds subject-class case", () => {
    expect(canonicalizeArxivId("hep-th/9901001")).toBe("hep-th/9901001");
    expect(canonicalizeArxivId("arXiv:HEP-TH/9901001v1")).toBe("hep-th/9901001");
    expect(canonicalizeArxivId("math.GT/0309136")).toBe("math.gt/0309136");
  });

  it("rejects empty and malformed values", () => {
    for (const raw of [
      "",
      " ",
      null,
      undefined,
      "not-an-arxiv-id",
      "1234.567",
      "https://example.com/abs/2307.08691",
      "hep-th/123"
    ]) {
      expect(canonicalizeArxivId(raw), String(raw)).toBeNull();
    }
  });
});

describe("canonicalizePaperIdentity", () => {
  it("canonicalizes both identifiers and leaves an empty identity empty", () => {
    const identity = canonicalizePaperIdentity({
      title: "  A Paper  ",
      doi: "https://doi.org/10.1000/ABC",
      arxivId: "arXiv:2307.08691v2"
    });
    expect(identity).toMatchObject({
      title: "A Paper",
      normalizedTitle: "a paper",
      doi: "10.1000/abc",
      arxivId: "2307.08691",
      source: null,
      sourceId: null
    });

    const empty = canonicalizePaperIdentity({ title: "", doi: "", arxivId: "" });
    expect(empty.doi).toBeNull();
    expect(empty.arxivId).toBeNull();
    expect(empty.normalizedTitle).toBe("");
  });

  it("keeps normalizeTitle's Workspace-scoped semantics unchanged", () => {
    expect(normalizeTitle("ECHO — Efficient  KV-Cache!")).toBe("echo efficient kv cache");
  });
});
