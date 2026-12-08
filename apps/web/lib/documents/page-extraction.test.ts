import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { extractPageAwarePdf, UNPDF_ENGINE, UNPDF_ENGINE_VERSION } from "./page-extraction";

/**
 * T3-4a adapter test against the repository's existing multi-page PDF fixtures.
 * This is local, deterministic `unpdf` behavior: no network, model, OCR or
 * storage infrastructure is involved.
 */
const samplePath = new URL("../../tests/fixtures/sample-paper.pdf", import.meta.url);
const multipagePath = new URL("../../tests/fixtures/multipage-paper.pdf", import.meta.url);

describe("extractPageAwarePdf", () => {
  it("preserves page boundaries, dimensions and exact page text", async () => {
    const bytes = await readFile(samplePath);
    const result = await extractPageAwarePdf(new Uint8Array(bytes));

    expect(result.engine).toBe(UNPDF_ENGINE);
    expect(result.engineVersion).toBe(UNPDF_ENGINE_VERSION);
    expect(result.pageCount).toBe(2);
    expect(result.pages).toHaveLength(2);

    for (const page of result.pages) {
      expect(page.widthPt).toBe(612);
      expect(page.heightPt).toBe(792);
      expect(page.rotation).toBe(0);
      expect(page.text.length).toBeGreaterThan(0);
      expect(page.textSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(page.textSource).toBe("DIRECT_TEXT");
      expect(page.ocrConfidence).toBeNull();
      expect(page.ocrProvider).toBeNull();
      expect(page.ocrError).toBeNull();
      expect(page.blocks).toHaveLength(1);
      const block = page.blocks[0]!;
      expect(block.kind).toBe("PARAGRAPH");
      expect(block.text).toBe(page.text);
      expect(block.charStart).toBe(0);
      expect(block.charEnd).toBe(Array.from(page.text).length);
    }

    expect(result.pages[0]!.text).toContain("Annotation fixture page one");
    expect(result.pages[1]!.text).toContain("page two");
  });

  it("keeps every emitted bbox inside its page", async () => {
    const bytes = await readFile(multipagePath);
    const result = await extractPageAwarePdf(new Uint8Array(bytes));

    expect(result.pageCount).toBe(6);
    for (const page of result.pages) {
      expect(page.blocks).toHaveLength(1);
      const bbox = page.blocks[0]!.bbox;
      if (!bbox) continue;
      expect(bbox.x).toBeGreaterThanOrEqual(0);
      expect(bbox.y).toBeGreaterThanOrEqual(0);
      expect(bbox.w).toBeGreaterThan(0);
      expect(bbox.h).toBeGreaterThan(0);
      expect(bbox.x + bbox.w).toBeLessThanOrEqual(page.widthPt);
      expect(bbox.y + bbox.h).toBeLessThanOrEqual(page.heightPt);
    }
  });

  it("fails safely on corrupt or non-PDF bytes", async () => {
    await expect(extractPageAwarePdf(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow();
  });
});
