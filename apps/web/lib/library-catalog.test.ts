import { describe, expect, it } from "vitest";
import {
  LIBRARY_RESOURCE_CATEGORIES,
  buildLibraryHref,
  libraryCatalogReadWhere,
  parseLibraryCategory,
  parseLibraryPage,
  parseLibraryShelf
} from "./library-catalog";

describe("L1a-05 library catalog", () => {
  it("accepts only the approved resource categories", () => {
    for (const category of LIBRARY_RESOURCE_CATEGORIES) {
      expect(parseLibraryCategory(category)).toBe(category);
    }
    expect(parseLibraryCategory("paper")).toBeUndefined();
    expect(parseLibraryCategory("__all__")).toBeUndefined();
    expect(parseLibraryCategory(undefined)).toBeUndefined();
  });

  it("defaults to the Active shelf and keeps valid shelf values", () => {
    expect(parseLibraryShelf(undefined)).toBe("ACTIVE");
    expect(parseLibraryShelf("garbage")).toBe("ACTIVE");
    expect(parseLibraryShelf("ACTIVE")).toBe("ACTIVE");
    expect(parseLibraryShelf("ARCHIVED")).toBe("ARCHIVED");
    expect(parseLibraryShelf("ALL")).toBe("ALL");
  });

  it("clamps an invalid page to the first page", () => {
    expect(parseLibraryPage(undefined)).toBe(1);
    expect(parseLibraryPage("0")).toBe(1);
    expect(parseLibraryPage("-4")).toBe(1);
    expect(parseLibraryPage("abc")).toBe(1);
    expect(parseLibraryPage("3")).toBe(3);
  });

  it("composes the release scope with the authoritative read predicate", () => {
    const where = libraryCatalogReadWhere("user-1");
    expect(where.AND).toEqual([
      {
        OR: [
          { accessScope: "WORKSPACE" },
          { accessScope: "PRIVATE", ownerId: "user-1" }
        ]
      },
      { accessScope: { in: ["WORKSPACE"] } }
    ]);
  });

  it("builds filter links while resetting page and preserving other params", () => {
    const href = buildLibraryHref(
      {
        q: "graph",
        category: "PAPER",
        source: "conf:SOSP:2026",
        resourceState: "ALL",
        page: "4"
      },
      { category: "BOOK" }
    );
    const url = new URL(href, "https://example.test");
    expect(url.pathname).toBe("/library");
    expect(url.searchParams.get("q")).toBe("graph");
    expect(url.searchParams.get("category")).toBe("BOOK");
    expect(url.searchParams.get("source")).toBe("conf:SOSP:2026");
    expect(url.searchParams.get("resourceState")).toBe("ALL");
    expect(url.searchParams.has("page")).toBe(false);
  });

  it("keeps an explicit page and removes cleared filters", () => {
    const href = buildLibraryHref(
      { q: "graph", category: "PAPER", page: "2" },
      { q: null, page: "3" }
    );
    const url = new URL(href, "https://example.test");
    expect(url.searchParams.get("category")).toBe("PAPER");
    expect(url.searchParams.get("page")).toBe("3");
    expect(url.searchParams.has("q")).toBe(false);
  });
});
