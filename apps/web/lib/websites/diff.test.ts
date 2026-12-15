import { describe, expect, it } from "vitest";
import {
  classifyWebsiteChange,
  compareWebsiteMetadata,
  diffParagraphs,
  normalizeWebsiteText
} from "./diff";

const base = {
  extractionStatus: "READY" as const,
  accessStatus: "PUBLIC" as const,
  textContent: "Paragraph one.\n\nParagraph two.",
  title: "Article",
  description: "Desc",
  author: "Author",
  publishedAt: "2026-01-02T00:00:00.000Z",
  language: "en",
  siteName: "Example"
};

describe("website change detection", () => {
  it("classifies initial, unchanged, metadata-only and content changes", () => {
    expect(classifyWebsiteChange({ previous: null, next: base })).toBe("INITIAL");
    expect(classifyWebsiteChange({ previous: base, next: base })).toBe("UNCHANGED");
    expect(classifyWebsiteChange({ previous: base, next: { ...base, textContent: "Paragraph one.\n\nParagraph two.  " } })).toBe("UNCHANGED");
    expect(classifyWebsiteChange({ previous: base, next: { ...base, title: "New title" } })).toBe("METADATA_ONLY");
    expect(classifyWebsiteChange({ previous: base, next: { ...base, textContent: "Paragraph one.\n\nParagraph changed." } })).toBe("CONTENT_CHANGED");
  });

  it("uses conditional 304 as unchanged only when a readable previous snapshot exists", () => {
    expect(classifyWebsiteChange({ previous: base, next: { ...base, textContent: "ignored" }, notModified: true })).toBe("UNCHANGED");
  });

  it("classifies failures honestly and never as unchanged", () => {
    expect(
      classifyWebsiteChange({ previous: base, next: { extractionStatus: "FAILED", accessStatus: "ACCESS_RESTRICTED", httpStatus: 403, errorCode: "http_403" } })
    ).toBe("ACCESS_RESTRICTED");
    expect(
      classifyWebsiteChange({ previous: base, next: { extractionStatus: "FAILED", accessStatus: "UNAVAILABLE", errorCode: "no_readable_text" } })
    ).toBe("EXTRACTION_FAILED");
    expect(
      classifyWebsiteChange({ previous: base, next: { extractionStatus: "FAILED", accessStatus: "UNAVAILABLE", httpStatus: 404, errorCode: "http_404" } })
    ).toBe("UNAVAILABLE");
  });

  it("compares metadata with normalized values", () => {
    expect(compareWebsiteMetadata(base, { ...base })).toEqual([]);
    const changes = compareWebsiteMetadata(base, { ...base, title: " Article ", description: "Changed", publishedAt: "2026-01-03T12:00:00.000Z" });
    expect(changes.map((change) => change.field)).toEqual(["description", "publishedAt"]);
    expect(normalizeWebsiteText(" a \n b ")).toBe("a b");
  });
});

describe("bounded paragraph diff", () => {
  it("reports added, removed and unchanged paragraphs in order", () => {
    const result = diffParagraphs("Intro\n\nOld middle\n\nShared ending", "Intro\n\nNew middle\n\nShared ending");
    expect(result.stats).toMatchObject({ paragraphsAdded: 1, paragraphsRemoved: 1, paragraphsUnchanged: 2, truncated: false });
    expect(result.segments.map((segment) => segment.type)).toEqual(["unchanged", "removed", "added", "unchanged"]);
    expect(result.segments[1]!.text).toBe("Old middle");
    expect(result.segments[2]!.text).toBe("New middle");
  });

  it("bounds very large documents and flags truncation", () => {
    const before = Array.from({ length: 900 }, (_, index) => `Old ${index}`).join("\n\n");
    const after = Array.from({ length: 900 }, (_, index) => `New ${index}`).join("\n\n");
    const result = diffParagraphs(before, after);
    expect(result.stats.truncated).toBe(true);
    expect(result.stats.paragraphsAdded).toBe(800);
    expect(result.stats.paragraphsRemoved).toBe(800);
  });

  it("handles empty text without claiming changed content", () => {
    expect(diffParagraphs("", "")).toEqual({
      segments: [],
      stats: { paragraphsAdded: 0, paragraphsRemoved: 0, paragraphsUnchanged: 0, truncated: false }
    });
  });
});
