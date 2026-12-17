import type { JourneyColorKeyValue, JourneyNodeStatusValue } from "@paper-viewer/core/journey";
import type { ResolvedTheme } from "@/lib/theme";
import { PATH_COLORS_LIGHT, pathColor } from "./journey-model";

/**
 * Research Journey visualization theme adapter.
 *
 * Night keeps the deep lapis living carpet. Day is a daylit Persian garden
 * carpet: warm ivory/parchment woven field, pale turquoise/cream medallion,
 * deep turquoise and lapis ornament, muted antique gold, and warm daylight
 * lighting. Both share the same geometry, layout, borders, motifs and paths.
 */
export type ArtDirection = "tabriz" | "isfahan" | "kashan";

export type Palette = {
  mode: ResolvedTheme;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  fog: string;
  fieldCenter: string;
  fieldMid: string;
  fieldOuter: string;
  fieldDeep: string;
  royal: string;
  indigo: string;
  lapis: string;
  gold: string;
  goldDark: string;
  ivory: string;
  turquoise: string;
  turquoiseLight: string;
  amethyst: string;
  emerald: string;
  accent: string;
  medallion: string;
  medallionAlt: string;
};

const DARK_PALETTES: Record<ArtDirection, Palette> = {
  tabriz: {
    mode: "dark",
    skyTop: "#06101e",
    skyMid: "#0b1c32",
    skyHorizon: "#1a3450",
    fog: "#0c1d32",
    fieldCenter: "#123250",
    fieldMid: "#0d2741",
    fieldOuter: "#091d33",
    fieldDeep: "#071525",
    royal: "#1f486f",
    indigo: "#12243f",
    lapis: "#133254",
    gold: "#c2a167",
    goldDark: "#7c6138",
    ivory: "#ece2c8",
    turquoise: "#3fd0c2",
    turquoiseLight: "#8be8dc",
    amethyst: "#a294d0",
    emerald: "#62bca9",
    accent: "#a85a66",
    medallion: "#112c4d",
    medallionAlt: "#0d223d"
  },
  isfahan: {
    mode: "dark",
    skyTop: "#071426",
    skyMid: "#0d2440",
    skyHorizon: "#20425f",
    fog: "#10273f",
    fieldCenter: "#173b5d",
    fieldMid: "#112d4b",
    fieldOuter: "#0c223b",
    fieldDeep: "#08182b",
    royal: "#27557f",
    indigo: "#142747",
    lapis: "#163a5c",
    gold: "#cbb27a",
    goldDark: "#826c43",
    ivory: "#f0e7d0",
    turquoise: "#52d9ce",
    turquoiseLight: "#a4f1e7",
    amethyst: "#ada1d8",
    emerald: "#70c9b9",
    accent: "#6f96c8",
    medallion: "#1a456a",
    medallionAlt: "#143557"
  },
  kashan: {
    mode: "dark",
    skyTop: "#06111f",
    skyMid: "#0a1c32",
    skyHorizon: "#193650",
    fog: "#0c1f36",
    fieldCenter: "#11304d",
    fieldMid: "#0c253e",
    fieldOuter: "#081c30",
    fieldDeep: "#061322",
    royal: "#1d456b",
    indigo: "#101f3b",
    lapis: "#11304f",
    gold: "#c6a263",
    goldDark: "#6f5731",
    ivory: "#eee4ca",
    turquoise: "#34bdb5",
    turquoiseLight: "#84e3d7",
    amethyst: "#958bcb",
    emerald: "#55ad9d",
    accent: "#a04a5c",
    medallion: "#10294a",
    medallionAlt: "#0c203a"
  }
};

const LIGHT_PALETTES: Record<ArtDirection, Palette> = {
  tabriz: {
    mode: "light",
    skyTop: "#dfe5dc",
    skyMid: "#ece5d4",
    skyHorizon: "#f7f0e0",
    fog: "#e8dfcb",
    fieldCenter: "#e5d5b2",
    fieldMid: "#dcc9a2",
    fieldOuter: "#d0bb92",
    fieldDeep: "#c2aa7e",
    royal: "#1f6f86",
    indigo: "#2b4b6b",
    lapis: "#2f5f8f",
    gold: "#947033",
    goldDark: "#6a5024",
    ivory: "#584527",
    turquoise: "#0d726a",
    turquoiseLight: "#23968b",
    amethyst: "#6d5aa8",
    emerald: "#2f7d5c",
    accent: "#9c4650",
    medallion: "#cfe2d8",
    medallionAlt: "#f1e7cf"
  },
  isfahan: {
    mode: "light",
    skyTop: "#e3e9e2",
    skyMid: "#f1ebdc",
    skyHorizon: "#faf4e6",
    fog: "#ede4d2",
    fieldCenter: "#ebdec0",
    fieldMid: "#e1d1ad",
    fieldOuter: "#d5c39b",
    fieldDeep: "#c7b287",
    royal: "#2b6f8f",
    indigo: "#31506f",
    lapis: "#356596",
    gold: "#9c7838",
    goldDark: "#715728",
    ivory: "#5d4b2d",
    turquoise: "#117d75",
    turquoiseLight: "#34a79b",
    amethyst: "#7a68b3",
    emerald: "#3b8a6a",
    accent: "#667ba9",
    medallion: "#d3e5dd",
    medallionAlt: "#f4ead4"
  },
  kashan: {
    mode: "light",
    skyTop: "#dce2da",
    skyMid: "#eae2d0",
    skyHorizon: "#f4ecda",
    fog: "#e4dbc7",
    fieldCenter: "#dfceaa",
    fieldMid: "#d5c197",
    fieldOuter: "#c8b286",
    fieldDeep: "#b9a174",
    royal: "#1d6278",
    indigo: "#27445f",
    lapis: "#2a5784",
    gold: "#8f6b2e",
    goldDark: "#634b22",
    ivory: "#534023",
    turquoise: "#0b6b64",
    turquoiseLight: "#1f9085",
    amethyst: "#6352a0",
    emerald: "#2b7455",
    accent: "#96414b",
    medallion: "#c9ded5",
    medallionAlt: "#eee3c9"
  }
};

export function journeyPalette(direction: ArtDirection, theme: ResolvedTheme): Palette {
  const table = theme === "light" ? LIGHT_PALETTES : DARK_PALETTES;
  return table[direction] ?? table.tabriz;
}

export type JourneyNodeTheme = {
  readonly theme: ResolvedTheme;
  readonly ivory: string;
  readonly gold: string;
  readonly muted: string;
  readonly frameEmissive: string;
  readonly frameEmissiveIntensity: number;
  readonly gemEmissive: string;
  readonly gemEmissiveIntensity: number;
  readonly silkEmissive: string;
  readonly silkEmissiveIntensity: number;
  readonly frameTint: {
    readonly archived: string;
    readonly completed: string;
    readonly active: string;
    readonly blocked: string;
    readonly abandoned: string;
    readonly fallback: string;
  };
  readonly topicInner: string;
  readonly reportCrownA: string;
  readonly reportCrownB: string;
  readonly paperTint: string;
  readonly taskCompleted: string;
  readonly taskOther: string;
  readonly websiteInner: string;
  readonly websiteStudA: string;
  readonly websiteStudB: string;
  readonly statusAccent: Record<JourneyNodeStatusValue, string>;
  readonly plinthHaloColor: string;
  readonly plinthHaloOpacity: number;
  readonly threadUnderlayColor: string;
  readonly threadUnderlayOpacity: number;
  readonly selection: {
    readonly ring: string;
    readonly outer: string;
    readonly beam: string;
    readonly glyph: string;
    readonly halo: string;
    readonly hover: string;
    readonly blending: "additive" | "normal";
  };
};

export const JOURNEY_NODE_THEMES: Record<ResolvedTheme, JourneyNodeTheme> = {
  dark: {
    theme: "dark",
    ivory: "#f1e8d0",
    gold: "#c3a05e",
    muted: "#55677f",
    frameEmissive: "#2a2113",
    frameEmissiveIntensity: 0.38,
    gemEmissive: "#10243a",
    gemEmissiveIntensity: 0.88,
    silkEmissive: "#17283d",
    silkEmissiveIntensity: 0.46,
    frameTint: {
      archived: "#77808c",
      completed: "#dcc48d",
      active: "#d2c5a5",
      blocked: "#b9a8a2",
      abandoned: "#7d858f",
      fallback: "#b9b2a2"
    },
    topicInner: "#efe5cb",
    reportCrownA: "#e8d7af",
    reportCrownB: "#c3a05e",
    paperTint: "#cdb681",
    taskCompleted: "#e4cd96",
    taskOther: "#d6c7a5",
    websiteInner: "#e8d8b2",
    websiteStudA: "#f0e7d0",
    websiteStudB: "#3fd0c2",
    statusAccent: {
      ACTIVE: "#73e2d6",
      PLANNED: "#89a9e8",
      BLOCKED: "#ef8ea0",
      COMPLETED: "#e3c383",
      ABANDONED: "#738096"
    },
    plinthHaloColor: "#020814",
    plinthHaloOpacity: 0.68,
    threadUnderlayColor: "#03101f",
    threadUnderlayOpacity: 0.62,
    selection: {
      ring: "#5eead4",
      outer: "#f6f0e2",
      beam: "#5eead4",
      glyph: "#2dd4bf",
      halo: "#5eead4",
      hover: "#d9cba8",
      blending: "additive"
    }
  },
  light: {
    theme: "light",
    ivory: "#6b5530",
    gold: "#9a7738",
    muted: "#7a8088",
    frameEmissive: "#3a2f1c",
    frameEmissiveIntensity: 0.12,
    gemEmissive: "#3a2f1c",
    gemEmissiveIntensity: 0.18,
    silkEmissive: "#3a2f1c",
    silkEmissiveIntensity: 0.12,
    frameTint: {
      archived: "#8b8477",
      completed: "#9a7738",
      active: "#1f6f86",
      blocked: "#a34d55",
      abandoned: "#7c8794",
      fallback: "#3f6a7a"
    },
    topicInner: "#f2e6ca",
    reportCrownA: "#e2c98f",
    reportCrownB: "#9a7738",
    paperTint: "#d9c08a",
    taskCompleted: "#b08a45",
    taskOther: "#e6d6b4",
    websiteInner: "#f0e2c0",
    websiteStudA: "#f7eed8",
    websiteStudB: "#0f766e",
    statusAccent: {
      ACTIVE: "#0f766e",
      PLANNED: "#1f5f9e",
      BLOCKED: "#a34d55",
      COMPLETED: "#9a7738",
      ABANDONED: "#6f7b86"
    },
    plinthHaloColor: "#3a2f24",
    plinthHaloOpacity: 0.42,
    threadUnderlayColor: "#2a2520",
    threadUnderlayOpacity: 0.36,
    selection: {
      ring: "#0f766e",
      outer: "#8a6a30",
      beam: "#0f766e",
      glyph: "#0f766e",
      halo: "#0f766e",
      hover: "#8a6a30",
      blending: "normal"
    }
  }
};

export function journeyNodeTheme(theme: ResolvedTheme): JourneyNodeTheme {
  return JOURNEY_NODE_THEMES[theme] ?? JOURNEY_NODE_THEMES.dark;
}

export function journeyPathColor(colorKey: JourneyColorKeyValue, theme: ResolvedTheme): string {
  return pathColor(colorKey, theme);
}

export { PATH_COLORS_LIGHT };
