import { describe, expect, it } from "vitest";
import {
  DEFAULT_TOPIC_SLUG_HASH_LENGTH,
  MAX_TOPIC_NAME_LENGTH,
  buildTopicSlug,
  normalizeTopicName,
  previewLegacyValue,
  slugifyTopicName,
  stableTopicHash,
  topicSlugCandidate
} from "../src/topic-backfill";

function normalized(raw: unknown) {
  const result = normalizeTopicName(raw);
  if (!result.ok) {
    throw new Error(`Expected "${String(raw)}" to normalize, got ${result.reason}`);
  }
  return result.value;
}

describe("P2-T02 legacy topic normalization", () => {
  it("trims, collapses whitespace and preserves display casing", () => {
    expect(normalized("  LLM   Serving  ")).toMatchObject({
      displayName: "LLM Serving",
      identity: "llm serving"
    });
    expect(normalized("KV\tCache\nSystems")).toMatchObject({
      displayName: "KV Cache Systems",
      identity: "kv cache systems"
    });
  });

  it("uses a case-insensitive canonical identity", () => {
    expect(normalized("LLM Serving").identity).toBe(normalized("llm serving").identity);
    expect(normalized("LLM Serving").slug).toBe(normalized("llm serving").slug);
    expect(normalized("LLM Serving").displayName).not.toBe(normalized("llm serving").displayName);
  });

  it("does not merge different normalized strings", () => {
    expect(normalized("LLM Serving").identity).not.toBe(normalized("LLM Inference").identity);
    expect(normalized("kv-cache").identity).not.toBe(normalized("kv cache").identity);
  });

  it("rejects empty, blank and non-string values", () => {
    expect(normalizeTopicName("")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeTopicName(" \t\n ")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeTopicName(null)).toEqual({ ok: false, reason: "not_a_string" });
    expect(normalizeTopicName(42)).toEqual({ ok: false, reason: "not_a_string" });
    expect(normalizeTopicName({ toString: () => "LLM" })).toEqual({
      ok: false,
      reason: "not_a_string"
    });
  });

  it("rejects over-long and malformed Unicode values without truncating", () => {
    expect(normalizeTopicName("x".repeat(MAX_TOPIC_NAME_LENGTH + 1))).toEqual({
      ok: false,
      reason: "too_long"
    });
    expect(normalizeTopicName("bad\uD800name")).toEqual({ ok: false, reason: "invalid_unicode" });
  });

  it("strips control and zero-width formatting characters", () => {
    expect(normalized("LLM\u200B Serving\u0000").displayName).toBe("LLM Serving");
    expect(normalized("\uFEFFKV\u202ECache").displayName).toBe("KV Cache");
  });

  it("keeps the full original display text inside the length limit", () => {
    const value = "a".repeat(MAX_TOPIC_NAME_LENGTH);
    expect(normalized(value).displayName).toBe(value);
  });
});

describe("P2-T02 deterministic topic slugs", () => {
  it("is stable for the same identity", () => {
    expect(buildTopicSlug("llm serving")).toBe(buildTopicSlug("llm serving"));
    expect(buildTopicSlug("llm serving")).toMatch(
      new RegExp(`^llm-serving-[0-9a-f]{${DEFAULT_TOPIC_SLUG_HASH_LENGTH}}$`)
    );
  });

  it("distinguishes identities that share an ASCII base", () => {
    const names = ["LLM Serving", "llm-serving", "LLM/Serving", "LLM_Serving"];
    const slugs = names.map((name) => normalized(name).slug);
    expect(new Set(slugs).size).toBe(names.length);
    expect(slugs.every((slug) => slug.startsWith("llm-serving-"))).toBe(true);
  });

  it("does not depend on processing order", () => {
    const names = ["LLM Serving", "llm-serving", "LLM/Serving", "KV Cache"];
    const forward = new Map(names.map((name) => [name, normalized(name).slug]));
    const reverse = new Map([...names].reverse().map((name) => [name, normalized(name).slug]));
    expect([...forward.entries()].sort()).toEqual([...reverse.entries()].sort());
  });

  it("falls back to a hash-only base for non-ASCII names", () => {
    const value = normalized("大模型 推理");
    expect(value.slug).toMatch(/^topic-[0-9a-f]+$/);
    expect(value.slug).toBe(normalized("大模型 推理").slug);
    expect(value.slug).not.toBe(normalized("大模型 服务").slug);
  });

  it("bounds the readable slug base and keeps collision candidates distinct", () => {
    const long = normalized("x".repeat(MAX_TOPIC_NAME_LENGTH));
    expect(slugifyTopicName(long.displayName).length).toBeLessThanOrEqual(64);
    expect(topicSlugCandidate("llm serving", 0)).not.toBe(topicSlugCandidate("llm serving", 1));
    expect(topicSlugCandidate("llm serving", 1)).toMatch(/^llm-serving-[0-9a-f]+-2$/);
  });

  it("provides a stable, bounded hash", () => {
    expect(stableTopicHash("llm serving")).toBe(stableTopicHash("llm serving"));
    expect(stableTopicHash("llm serving", 4)).toHaveLength(4);
    expect(stableTopicHash("llm serving", 16)).toHaveLength(16);
    expect(() => stableTopicHash("x", 0)).toThrow(RangeError);
    expect(() => stableTopicHash("x", 17)).toThrow(RangeError);
  });
});

describe("P2-T02 audit previews", () => {
  it("never renders a non-string as content", () => {
    expect(previewLegacyValue(null)).toBe("<null>");
    expect(previewLegacyValue(12)).toBe("<number>");
  });

  it("bounds and flattens untrusted strings", () => {
    expect(previewLegacyValue("a\nb\tc")).toBe("a b c");
    expect(previewLegacyValue("x".repeat(90))).toHaveLength(81);
  });
});
