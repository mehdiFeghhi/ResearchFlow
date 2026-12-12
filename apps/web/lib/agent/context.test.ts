import { describe, expect, it } from "vitest";
import { buildRunInstructions } from "./context";

describe("M9-B.3 run instructions", () => {
  it("keeps the mandatory provenance and citation rules", () => {
    const text = buildRunInstructions();
    expect(text).toContain("Identity, Workspace membership");
    expect(text).toContain("[E1]");
    expect(text).toContain("Never fabricate a paper");
  });

  it("does not add a language directive for English questions", () => {
    expect(buildRunInstructions("What does the Transformer use?")).not.toContain(
      "wrote in Persian"
    );
  });

  it("adds a Persian answer directive when the user writes in Persian", () => {
    const text = buildRunInstructions("روش بازیابی ترکیبی چگونه کار می‌کند؟");
    expect(text).toContain("The user wrote in Persian");
    expect(text).toContain("Write the entire answer in Persian");
  });
});
