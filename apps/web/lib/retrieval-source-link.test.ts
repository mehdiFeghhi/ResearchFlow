import { describe, expect, it } from "vitest";
import { paperSourceHref, parsePaperTab, parsePositivePage } from "./retrieval-source-link";

describe("M6 retrieval source link", () => {
  it("accepts only positive integer pages", () => {
    expect(parsePositivePage("1")).toBe(1);
    expect(parsePositivePage(" 12 ")).toBe(12);
    expect(parsePositivePage("999999")).toBe(999999);
  });

  it("ignores absent, malformed, zero, negative and fractional pages", () => {
    for (const value of [undefined, null, "", "0", "-1", "1.5", "1e3", "abc", "01", "  "]) {
      expect(parsePositivePage(value)).toBeNull();
    }
  });

  it("builds a canonical source link with the cited page", () => {
    expect(paperSourceHref("paper-1", 7)).toBe("/papers/paper-1?from=search&page=7");
  });

  it("builds a source link without a page when none is available", () => {
    expect(paperSourceHref("paper-1", null)).toBe("/papers/paper-1?from=search");
  });

  it("encodes the paper id", () => {
    expect(paperSourceHref("paper/with space", 3)).toBe(
      "/papers/paper%2Fwith%20space?from=search&page=3"
    );
  });

  it("accepts only known paper tabs", () => {
    expect(parsePaperTab("comments")).toBe("comments");
    expect(parsePaperTab("annotations")).toBe("annotations");
    expect(parsePaperTab("analysis")).toBe("analysis");
    expect(parsePaperTab("chat")).toBe("chat");
    for (const value of [undefined, null, "", "settings", "COMMENTS"]) {
      expect(parsePaperTab(value)).toBeNull();
    }
  });
});
