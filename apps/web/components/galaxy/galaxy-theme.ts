import type { GalaxyRelationshipTypeValue } from "@/lib/galaxy/relationships";
import type { ResolvedTheme } from "@/lib/theme";

/**
 * Galaxy visualization theme adapter.
 *
 * Night keeps the deep interstellar atlas; Day is a daylit vellum celestial
 * atlas (warm parchment sky, lapis/gold cartography and deeper ink lines).
 * Both share the same document geometry, layout, relationship semantics and
 * camera behavior — only material/atmosphere values change.
 */
export type GalaxyThemePalette = {
  readonly theme: ResolvedTheme;
  readonly sky: {
    readonly stops: readonly [string, string, string, string];
    readonly washes: readonly [
      { readonly color: string; readonly alpha: string },
      { readonly color: string; readonly alpha: string },
      { readonly color: string; readonly alpha: string }
    ];
    readonly cartographyGold: string;
    readonly cartographyCool: string;
    readonly vignette: readonly [string, string];
  };
  readonly stars: {
    readonly blending: "additive" | "normal";
    readonly far: { readonly color: string; readonly opacity: number };
    readonly mid: { readonly color: string; readonly opacity: number };
    readonly near: { readonly color: string; readonly opacity: number };
  };
  readonly clearColor: string;
  readonly fogColor: string;
  readonly fogDensity: number;
  readonly exposure: number;
  readonly lights: {
    readonly hemisphereSky: string;
    readonly hemisphereGround: string;
    readonly hemisphereIntensity: number;
    readonly keyColor: string;
    readonly keyIntensity: number;
    readonly fillColor: string;
    readonly fillIntensity: number;
    readonly rimColor: string;
    readonly rimIntensity: number;
  };
  readonly relationshipColors: Record<GalaxyRelationshipTypeValue, string>;
  readonly labelPlate: {
    readonly bgTop: string;
    readonly bgBottom: string;
    readonly border: string;
    readonly text: string;
  };
  readonly glyphPlate: {
    readonly bg: string;
    readonly border: string;
  };
  readonly frames: {
    readonly focus: string;
    readonly hover: string;
    readonly arrow: string;
  };
  readonly leafEmissive: string;
  readonly leafEmissiveIntensity: number;
};

export const GALAXY_THEMES: Record<ResolvedTheme, GalaxyThemePalette> = {
  dark: {
    theme: "dark",
    sky: {
      stops: ["#030711", "#071120", "#0b1b33", "#06101f"],
      washes: [
        { color: "45, 212, 191", alpha: "0.075" },
        { color: "96, 165, 250", alpha: "0.085" },
        { color: "59, 82, 148", alpha: "0.11" }
      ],
      cartographyGold: "rgba(196, 178, 138, 0.075)",
      cartographyCool: "rgba(184, 205, 235, 0.055)",
      vignette: ["rgba(4, 8, 18, 0)", "rgba(2, 5, 12, 0.62)"]
    },
    stars: {
      blending: "additive",
      far: { color: "#dbe7ff", opacity: 0.78 },
      mid: { color: "#a9cbff", opacity: 0.5 },
      near: { color: "#f2e3c2", opacity: 0.32 }
    },
    clearColor: "#040812",
    fogColor: "#050b18",
    fogDensity: 0.011,
    exposure: 1.06,
    lights: {
      hemisphereSky: "#fff1d8",
      hemisphereGround: "#0d1729",
      hemisphereIntensity: 0.85,
      keyColor: "#ffe9c4",
      keyIntensity: 2.15,
      fillColor: "#8ab8ff",
      fillIntensity: 0.72,
      rimColor: "#5eead4",
      rimIntensity: 0.42
    },
    relationshipColors: {
      CITES: "#60a5fa",
      RELATED: "#7dd3fc",
      SEMANTIC_SIMILARITY: "#c4b5fd",
      BIBLIOGRAPHIC_COUPLING: "#5eead4",
      CO_CITATION: "#fcd34d",
      SHARED_AUTHOR: "#86efac",
      SHARED_TOPIC: "#f9a8d4",
      SHARED_VENUE: "#94a3b8"
    },
    labelPlate: {
      bgTop: "rgba(8, 16, 30, 0.92)",
      bgBottom: "rgba(4, 9, 18, 0.88)",
      border: "rgba(184, 149, 90, 0.55)",
      text: "#f6f0e2"
    },
    glyphPlate: {
      bg: "rgba(4, 9, 18, 0.72)",
      border: "rgba(246, 240, 226, 0.28)"
    },
    frames: {
      focus: "#e6c98f",
      hover: "#5eead4",
      arrow: "#60a5fa"
    },
    leafEmissive: "#1c1408",
    leafEmissiveIntensity: 0.2
  },
  light: {
    theme: "light",
    sky: {
      stops: ["#f8f2e4", "#efe6d2", "#e7dcc2", "#dfd2b6"],
      washes: [
        { color: "15, 118, 110", alpha: "0.11" },
        { color: "31, 95, 158", alpha: "0.09" },
        { color: "154, 119, 56", alpha: "0.13" }
      ],
      cartographyGold: "rgba(138, 106, 48, 0.26)",
      cartographyCool: "rgba(31, 95, 158, 0.2)",
      vignette: ["rgba(58, 47, 36, 0)", "rgba(58, 47, 36, 0.2)"]
    },
    stars: {
      blending: "normal",
      far: { color: "#2b4b6b", opacity: 0.42 },
      mid: { color: "#1f5f9e", opacity: 0.34 },
      near: { color: "#8a6a30", opacity: 0.26 }
    },
    clearColor: "#efe6d2",
    fogColor: "#e8dcc4",
    fogDensity: 0.009,
    exposure: 1.0,
    lights: {
      hemisphereSky: "#fff8ea",
      hemisphereGround: "#b9a98a",
      hemisphereIntensity: 1.15,
      keyColor: "#fff0d0",
      keyIntensity: 2.3,
      fillColor: "#8ab8ff",
      fillIntensity: 0.6,
      rimColor: "#2a9d8f",
      rimIntensity: 0.34
    },
    relationshipColors: {
      CITES: "#2563eb",
      RELATED: "#0284c7",
      SEMANTIC_SIMILARITY: "#6d28d9",
      BIBLIOGRAPHIC_COUPLING: "#0f766e",
      CO_CITATION: "#b45309",
      SHARED_AUTHOR: "#15803d",
      SHARED_TOPIC: "#be185d",
      SHARED_VENUE: "#475569"
    },
    labelPlate: {
      bgTop: "rgba(255, 252, 245, 0.96)",
      bgBottom: "rgba(246, 239, 226, 0.93)",
      border: "rgba(154, 119, 56, 0.6)",
      text: "#2a2520"
    },
    glyphPlate: {
      // Glyph sprites are tinted by material colour; a dark ink plaque keeps
      // the coloured glyph legible on the light sky instead of tinting the
      // whole plate into a saturated blob.
      bg: "rgba(36, 32, 26, 0.84)",
      border: "rgba(246, 240, 226, 0.34)"
    },
    frames: {
      focus: "#8a6a30",
      hover: "#0f766e",
      arrow: "#2563eb"
    },
    leafEmissive: "#3a2f1c",
    leafEmissiveIntensity: 0.08
  }
};

export function galaxyTheme(theme: ResolvedTheme): GalaxyThemePalette {
  return GALAXY_THEMES[theme] ?? GALAXY_THEMES.dark;
}

export function galaxyRelationshipColor(
  type: GalaxyRelationshipTypeValue,
  theme: ResolvedTheme
): string {
  return galaxyTheme(theme).relationshipColors[type];
}
