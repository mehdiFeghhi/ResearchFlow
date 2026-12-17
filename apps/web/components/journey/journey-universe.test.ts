import { describe, expect, it } from "vitest";
import { createSeededRandom } from "./journey-universe";

describe("deterministic Journey atmosphere", () => {
  it("produces the same sequence for the same seed and different sequences for different seeds", () => {
    const first = createSeededRandom(0x5eeda11);
    const second = createSeededRandom(0x5eeda11);
    const other = createSeededRandom(0x5eeda12);
    const a = Array.from({ length: 12 }, () => first());
    const b = Array.from({ length: 12 }, () => second());
    const c = Array.from({ length: 12 }, () => other());
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const value of a) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
