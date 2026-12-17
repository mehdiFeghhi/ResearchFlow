import { describe, expect, it } from "vitest";
import { ALL_RELATIONSHIP_TYPES } from "@/lib/galaxy/model";
import { GALAXY_THEMES, galaxyRelationshipColor, galaxyTheme } from "./galaxy-theme";

describe("Galaxy theme adapter", () => {
  it("defines distinct night and day palettes with identical semantic channels", () => {
    const night = galaxyTheme("dark");
    const day = galaxyTheme("light");
    expect(night.theme).toBe("dark");
    expect(day.theme).toBe("light");
    expect(night.sky.stops).not.toEqual(day.sky.stops);
    expect(night.clearColor).not.toBe(day.clearColor);
    expect(night.fogColor).not.toBe(day.fogColor);
    expect(night.labelPlate.text).not.toBe(day.labelPlate.text);
    expect(night.lights.keyColor).not.toBe(day.lights.keyColor);
    expect(night.stars.blending).toBe("additive");
    expect(day.stars.blending).toBe("normal");
    expect(Object.keys(night.relationshipColors).sort()).toEqual(
      Object.keys(day.relationshipColors).sort()
    );
    expect(Object.keys(GALAXY_THEMES.light.relationshipColors).sort()).toEqual(
      [...ALL_RELATIONSHIP_TYPES].sort()
    );
  });

  it("keeps all eight relationship types distinguishable in both themes", () => {
    for (const theme of ["dark", "light"] as const) {
      const colors = ALL_RELATIONSHIP_TYPES.map((type) => galaxyRelationshipColor(type, theme));
      expect(new Set(colors).size).toBe(ALL_RELATIONSHIP_TYPES.length);
      for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    // Day Mode deepens the same hue families rather than reusing pastel lines
    // that would disappear against the light vellum sky.
    expect(galaxyRelationshipColor("CITES", "light")).not.toBe(
      galaxyRelationshipColor("CITES", "dark")
    );
  });

  it("keeps dark glyph plaques so sprite tinting does not wash out light mode", () => {
    expect(GALAXY_THEMES.light.glyphPlate.bg).toContain("36, 32, 26");
    expect(GALAXY_THEMES.dark.glyphPlate.bg).toContain("4, 9, 18");
  });
});
