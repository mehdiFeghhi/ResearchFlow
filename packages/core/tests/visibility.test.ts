import { describe, expect, it } from "vitest";
import {
  effectiveCommentVisibility,
  visibleAnnotationWhere,
  visibleCommentWhere
} from "../src/visibility";

describe("P3-T02 central visibility predicates", () => {
  it("allows every WORKSPACE annotation and only the author's PERSONAL ones", () => {
    expect(visibleAnnotationWhere("u-1")).toEqual({
      OR: [{ visibility: "WORKSPACE" }, { authorId: "u-1" }]
    });
  });

  it("does not encode any role override", () => {
    // D-02a: ownership and role never widen a personal read. The predicate has
    // exactly one input — the viewer's id — so there is no privilege argument.
    expect(visibleAnnotationWhere.length).toBe(1);
    expect(visibleCommentWhere.length).toBe(1);
  });

  it("keeps paper-level comment threads visible and derives thread visibility from the annotation", () => {
    expect(visibleCommentWhere("u-1")).toEqual({
      OR: [
        { annotationId: null },
        { annotation: { OR: [{ visibility: "WORKSPACE" }, { authorId: "u-1" }] } }
      ]
    });
  });

  it("uses a different author scope per viewer", () => {
    expect(visibleAnnotationWhere("u-1")).not.toEqual(visibleAnnotationWhere("u-2"));
    expect(visibleCommentWhere("u-1")).not.toEqual(visibleCommentWhere("u-2"));
  });
});

describe("P3-T03 effective comment visibility for write authorization", () => {
  it("treats paper-level threads as WORKSPACE", () => {
    expect(effectiveCommentVisibility({ annotationId: null, annotation: null })).toBe("WORKSPACE");
  });

  it("inherits the annotation thread's visibility, including PERSONAL", () => {
    expect(
      effectiveCommentVisibility({
        annotationId: "a-1",
        annotation: { visibility: "PERSONAL" }
      })
    ).toBe("PERSONAL");
    expect(
      effectiveCommentVisibility({
        annotationId: "a-1",
        annotation: { visibility: "WORKSPACE" }
      })
    ).toBe("WORKSPACE");
  });

  it("fails closed when a thread's annotation relation is missing", () => {
    // A missing relation must never widen moderation rights.
    expect(effectiveCommentVisibility({ annotationId: "a-1", annotation: null })).toBe("PERSONAL");
  });
});
