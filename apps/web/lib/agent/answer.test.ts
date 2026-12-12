import { describe, expect, it } from "vitest";
import { extractHandleOrder, extractStructuredBlock, normalizeHandleMarkers } from "./answer";

describe("M9-B answer parsing", () => {
  it("extracts handle order without duplicates", () => {
    expect(extractHandleOrder("Fact [E2]. Another [E1][E2]. [E10]")).toEqual(["E2", "E1", "E10"]);
    expect(extractHandleOrder("No citations here [E] [e1]")).toEqual([]);
  });

  it("accepts parenthesized handles that local models emit", () => {
    expect(extractHandleOrder("Fact (E1) and [E2].")).toEqual(["E1", "E2"]);
    expect(normalizeHandleMarkers("Fact (E3). Also (not a handle).")).toBe(
      "Fact [E3]. Also (not a handle)."
    );
    // Bare or lowercase forms stay plain text; they are never citations.
    expect(extractHandleOrder("see E1 and (e2)")).toEqual([]);
  });

  it("extracts and removes a valid researchflow block", () => {
    const raw = [
      "The answer cites [E1].",
      "",
      "```researchflow",
      JSON.stringify({
        findings: [{ text: "A finding", evidence: ["E1"] }],
        limitations: ["Small sample"],
        confidence: "medium",
        nextSteps: ["Read more"]
      }),
      "```"
    ].join("\n");
    const result = extractStructuredBlock(raw);
    expect(result.malformedBlock).toBe(false);
    expect(result.text).toContain("The answer cites [E1].");
    expect(result.text).not.toContain("researchflow");
    expect((result.structuredJson as { confidence: string }).confidence).toBe("medium");
  });

  it("preserves the raw answer when the block is malformed", () => {
    const raw = "Answer [E1].\n\n```researchflow\n{not json}\n```";
    const result = extractStructuredBlock(raw);
    expect(result.malformedBlock).toBe(true);
    expect(result.structuredJson).toBeNull();
    expect(result.text).toBe("Answer [E1].");
  });

  it("leaves text without a block untouched", () => {
    const raw = "A plain answer [E1].";
    expect(extractStructuredBlock(raw)).toEqual({
      text: raw,
      structuredJson: null,
      malformedBlock: false
    });
  });
});
