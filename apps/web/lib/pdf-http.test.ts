import { describe, expect, it } from "vitest";
import {
  formatContentRange,
  formatUnsatisfiedRange,
  parseRangeHeader
} from "./pdf-http";

describe("M7 PDF byte-range parsing", () => {
  it("treats an absent or blank header as a full request", () => {
    expect(parseRangeHeader(null, 100)).toEqual({ kind: "none" });
    expect(parseRangeHeader(undefined, 100)).toEqual({ kind: "none" });
    expect(parseRangeHeader("   ", 100)).toEqual({ kind: "none" });
  });

  it("parses an explicit inclusive range", () => {
    expect(parseRangeHeader("bytes=0-9", 100)).toEqual({
      kind: "partial",
      range: { start: 0, end: 9 }
    });
    expect(parseRangeHeader("bytes=50-50", 100)).toEqual({
      kind: "partial",
      range: { start: 50, end: 50 }
    });
  });

  it("clamps an end past EOF", () => {
    expect(parseRangeHeader("bytes=0-999", 100)).toEqual({
      kind: "partial",
      range: { start: 0, end: 99 }
    });
  });

  it("supports open-ended and suffix ranges", () => {
    expect(parseRangeHeader("bytes=90-", 100)).toEqual({
      kind: "partial",
      range: { start: 90, end: 99 }
    });
    expect(parseRangeHeader("bytes=-10", 100)).toEqual({
      kind: "partial",
      range: { start: 90, end: 99 }
    });
    expect(parseRangeHeader("bytes=-500", 100)).toEqual({
      kind: "partial",
      range: { start: 0, end: 99 }
    });
  });

  it("reports a start at or past EOF as unsatisfiable", () => {
    expect(parseRangeHeader("bytes=100-", 100)).toEqual({ kind: "unsatisfiable" });
    expect(parseRangeHeader("bytes=1000-2000", 100)).toEqual({ kind: "unsatisfiable" });
  });

  it("rejects malformed, reversed, empty and multi-range requests", () => {
    for (const value of [
      "bytes=10-5",
      "bytes=abc",
      "bytes=-",
      "bytes=-0",
      "bytes=0-1,4-5",
      "items=0-1",
      "bytes 0-1"
    ]) {
      expect(parseRangeHeader(value, 100), value).toMatchObject({ kind: "invalid" });
    }
  });

  it("treats any range against an empty object as unsatisfiable", () => {
    expect(parseRangeHeader("bytes=0-", 0)).toEqual({ kind: "unsatisfiable" });
  });

  it("formats response Content-Range headers", () => {
    expect(formatContentRange({ start: 5, end: 9 }, 100)).toBe("bytes 5-9/100");
    expect(formatUnsatisfiedRange(100)).toBe("bytes */100");
  });
});
