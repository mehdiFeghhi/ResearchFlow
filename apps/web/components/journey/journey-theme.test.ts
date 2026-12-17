import { describe, expect, it } from "vitest";
import { JOURNEY_COLOR_KEYS } from "@paper-viewer/core/journey";
import { PATH_COLORS, PATH_COLORS_LIGHT } from "./journey-model";
import {
  JOURNEY_NODE_THEMES,
  journeyNodeTheme,
  journeyPalette,
  journeyPathColor
} from "./journey-theme";

describe("Research Journey theme adapter", () => {
  it("provides light and dark palettes for all three carpet art directions", () => {
    for (const direction of ["tabriz", "isfahan", "kashan"] as const) {
      const night = journeyPalette(direction, "dark");
      const day = journeyPalette(direction, "light");
      expect(night.mode).toBe("dark");
      expect(day.mode).toBe("light");
      expect(night.fieldCenter).not.toBe(day.fieldCenter);
      expect(night.skyHorizon).not.toBe(day.skyHorizon);
      expect(night.medallion).not.toBe(day.medallion);
      expect(day.fieldCenter).toMatch(/^#[0-9a-f]{6}$/i);
      expect(day.gold).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(journeyPalette("isfahan", "light").fieldCenter).not.toBe(
      journeyPalette("kashan", "light").fieldCenter
    );
  });

  it("keeps eight distinguishable ownership colours in both themes without changing keys", () => {
    expect(Object.keys(PATH_COLORS).sort()).toEqual([...JOURNEY_COLOR_KEYS].sort());
    expect(Object.keys(PATH_COLORS_LIGHT).sort()).toEqual([...JOURNEY_COLOR_KEYS].sort());
    for (const theme of ["dark", "light"] as const) {
      const colors = JOURNEY_COLOR_KEYS.map((key) => journeyPathColor(key, theme));
      expect(new Set(colors).size).toBe(JOURNEY_COLOR_KEYS.length);
      for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const key of JOURNEY_COLOR_KEYS) {
      expect(journeyPathColor(key, "dark")).toBe(PATH_COLORS[key]);
      expect(journeyPathColor(key, "light")).toBe(PATH_COLORS_LIGHT[key]);
    }
  });

  it("defines node/status/selection themes for both environments", () => {
    const night = journeyNodeTheme("dark");
    const day = journeyNodeTheme("light");
    expect(night.theme).toBe("dark");
    expect(day.theme).toBe("light");
    expect(night.frameTint.active).not.toBe(day.frameTint.active);
    expect(night.selection.blending).toBe("additive");
    expect(day.selection.blending).toBe("normal");
    for (const status of ["ACTIVE", "PLANNED", "BLOCKED", "COMPLETED", "ABANDONED"] as const) {
      expect(night.statusAccent[status]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(day.statusAccent[status]).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(Object.values(day.statusAccent)).size).toBe(5);
    expect(JOURNEY_NODE_THEMES.light.threadUnderlayColor).not.toBe(
      JOURNEY_NODE_THEMES.dark.threadUnderlayColor
    );
  });
});
