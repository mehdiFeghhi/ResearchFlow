import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

type Channels = [number, number, number];

function parseBlock(source: string, startMarker: string, endMarker: string): Record<string, Channels> {
  const start = source.indexOf(startMarker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = source.indexOf("{", start);
  const bodyEnd = source.indexOf(endMarker, bodyStart);
  expect(bodyEnd).toBeGreaterThan(bodyStart);
  const body = source.slice(bodyStart, bodyEnd);
  const tokens: Record<string, Channels> = {};
  for (const match of body.matchAll(/--rf-([a-z0-9-]+):\s*(\d+)\s+(\d+)\s+(\d+)\s*;/g)) {
    tokens[match[1]!] = [Number(match[2]), Number(match[3]), Number(match[4])];
  }
  return tokens;
}

function luminance([r, g, b]: Channels): number {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Channels, b: Channels): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
const dark = parseBlock(css, ':root,\n[data-theme="dark"] {', "\n}\n\n[data-theme=\"light\"]");
const light = parseBlock(css, '[data-theme="light"] {', "\n}\n\nbody {");

describe("semantic theme tokens", () => {
  it("defines matching dark and light token sets with color-scheme in both", () => {
    expect(Object.keys(dark).length).toBeGreaterThan(40);
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    expect(css).toContain('color-scheme: dark;');
    expect(css).toContain('color-scheme: light;');
  });

  it("keeps light and dark values distinct for every semantic surface and text role", () => {
    for (const key of ["canvas", "surface", "raised", "ink", "muted", "accent", "border", "gold", "danger", "success", "warning"]) {
      expect(light[key], `light ${key}`).toBeDefined();
      expect(light[key], `light/dark ${key}`).not.toEqual(dark[key]);
    }
  });

  it("meets WCAG AA text and control contrast independently in both themes", () => {
    const textPairs: Array<[string, string]> = [
      ["ink", "raised"],
      ["ink", "surface"],
      ["ink", "canvas"],
      ["heading", "raised"],
      ["muted", "raised"],
      ["muted", "surface"],
      ["meta", "raised"],
      ["accent", "raised"],
      ["accent", "surface"],
      ["accent-contrast", "accent"],
      ["danger", "raised"],
      ["danger-contrast", "danger"],
      ["success", "raised"],
      ["success-contrast", "success"],
      ["warning", "raised"],
      ["warning-contrast", "warning"],
      ["gold-bright", "raised"],
      ["lapis", "raised"],
      ["inverse-ink", "inverse"]
    ];
    for (const [themeName, tokens] of [["dark", dark], ["light", light]] as const) {
      for (const [fg, bg] of textPairs) {
        const ratio = contrast(tokens[fg]!, tokens[bg]!);
        expect(ratio, `${themeName}: ${fg} on ${bg} (${ratio.toFixed(2)})`).toBeGreaterThanOrEqual(4.5);
      }
      for (const bg of ["surface", "raised", "canvas"]) {
        const controlRatio = contrast(tokens.control!, tokens[bg]!);
        expect(
          controlRatio,
          `${themeName}: control border on ${bg} (${controlRatio.toFixed(2)})`
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
