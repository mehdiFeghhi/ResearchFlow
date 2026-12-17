import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_PREFERENCE,
  isResolvedTheme,
  isThemePreference,
  normalizeThemePreference,
  resolveServerTheme,
  resolveThemePreference,
  THEME_INIT_SCRIPT,
  themeColorFor
} from "./theme";

describe("theme preference resolution", () => {
  it("normalizes absent or invalid preferences to System", () => {
    expect(DEFAULT_THEME_PREFERENCE).toBe("system");
    expect(normalizeThemePreference(undefined)).toBe("system");
    expect(normalizeThemePreference(null)).toBe("system");
    expect(normalizeThemePreference("sepia")).toBe("system");
    expect(normalizeThemePreference("light")).toBe("light");
    expect(normalizeThemePreference("dark")).toBe("dark");
    expect(normalizeThemePreference("system")).toBe("system");
    expect(isThemePreference("system")).toBe(true);
    expect(isThemePreference("auto")).toBe(false);
    expect(isResolvedTheme("light")).toBe(true);
    expect(isResolvedTheme("system")).toBe(false);
  });

  it("resolves explicit Light and Dark regardless of the OS preference", () => {
    expect(resolveThemePreference("light", false)).toBe("light");
    expect(resolveThemePreference("light", true)).toBe("light");
    expect(resolveThemePreference("dark", true)).toBe("dark");
    expect(resolveThemePreference("dark", false)).toBe("dark");
  });

  it("resolves System from the operating system preference", () => {
    expect(resolveThemePreference("system", true)).toBe("light");
    expect(resolveThemePreference("system", false)).toBe("dark");
  });

  it("uses a deterministic server resolution and matching theme colours", () => {
    expect(resolveServerTheme("light")).toBe("light");
    expect(resolveServerTheme("dark")).toBe("dark");
    expect(resolveServerTheme("system")).toBe("dark");
    expect(themeColorFor("light")).toBe("#f2ecdf");
    expect(themeColorFor("dark")).toBe("#070c15");
  });

  it("ships an early init script that resolves System before paint", () => {
    expect(THEME_INIT_SCRIPT).toContain("prefers-color-scheme: light");
    expect(THEME_INIT_SCRIPT).toContain("data-theme");
    expect(THEME_INIT_SCRIPT).toContain("colorScheme");
  });
});
