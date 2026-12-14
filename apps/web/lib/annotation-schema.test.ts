import { describe, expect, it } from "vitest";
import { createAnnotationSchema } from "./annotation-schema";

const rect = { x1: 0, y1: 0, x2: 10, y2: 10, width: 10, height: 10 };
const base = {
  type: "highlight" as const,
  pageNumber: 1,
  position: { boundingRect: rect, rects: [rect], pageNumber: 1 },
  quotedText: "text"
};

describe("annotation request bounds", () => {
  it("accepts the maximum permitted number of rects", () => {
    const input = { ...base, position: { ...base.position, rects: Array(500).fill(rect) } };
    expect(createAnnotationSchema.safeParse(input).success).toBe(true);
  });

  it("rejects more than 500 rects without enumerating every failure", () => {
    const input = { ...base, position: { ...base.position, rects: Array(501).fill(rect) } };
    const result = createAnnotationSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.length).toBeLessThan(10);
  });

  it("rejects non-finite coordinates", () => {
    const bad = { ...rect, x1: Number.POSITIVE_INFINITY };
    const input = { ...base, position: { ...base.position, rects: [bad] } };
    expect(createAnnotationSchema.safeParse(input).success).toBe(false);
  });
});
