/**
 * M2-3 — shared appearance configuration.
 *
 * Safe to import from server and client code. The preference is the user's
 * explicit choice (`light`, `dark`, `system`); the resolved theme is the active
 * visual environment (`light` or `dark`). They are intentionally separate:
 * System is a preference mode, never a third visual theme.
 */

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export const RESOLVED_THEMES = ["light", "dark"] as const;
export type ResolvedTheme = (typeof RESOLVED_THEMES)[number];

/** Local browser cookie read by the root layout and early head script. */
export const THEME_COOKIE_NAME = "RF_THEME";
export const THEME_COOKIE_MAX_AGE_SECONDS = 31_536_000;

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "system";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function isResolvedTheme(value: unknown): value is ResolvedTheme {
  return value === "light" || value === "dark";
}

/** Normalizes an absent/invalid value to the product default (System). */
export function normalizeThemePreference(value: string | null | undefined): ThemePreference {
  return isThemePreference(value) ? value : DEFAULT_THEME_PREFERENCE;
}

/** Resolves the active visual theme from a preference and OS color scheme. */
export function resolveThemePreference(
  preference: ThemePreference,
  systemPrefersLight: boolean
): ResolvedTheme {
  if (preference === "light") return "light";
  if (preference === "dark") return "dark";
  return systemPrefersLight ? "light" : "dark";
}

/**
 * Deterministic server-side resolution used for the initial HTML attributes.
 * The head script corrects System mode from `matchMedia` before first paint;
 * explicit Light/Dark values are already exact here.
 */
export function resolveServerTheme(preference: ThemePreference): ResolvedTheme {
  return preference === "light" ? "light" : "dark";
}

/** Persist the preference for this browser (the server layout reads it). */
export function writeThemeCookie(preference: ThemePreference): void {
  if (typeof document === "undefined") return;
  document.cookie = `${THEME_COOKIE_NAME}=${preference}; path=/; max-age=${THEME_COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
}

export function themeColorFor(theme: ResolvedTheme): string {
  return theme === "light" ? "#f2ecdf" : "#070c15";
}

/**
 * Runs synchronously in <head> before first paint. It resolves System mode
 * from the OS preference, stamps `data-theme` on the document element and
 * updates the browser color scheme + theme-color meta tag. Wrapped in try/catch
 * so a restricted environment falls back to the server-rendered attributes.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var p=d.getAttribute("data-theme-preference")||"system";var r=p==="light"||p==="dark"?p:(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark");d.setAttribute("data-theme",r);d.setAttribute("data-theme-preference",p);d.style.colorScheme=r;var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute("content",r==="light"?"#f2ecdf":"#070c15");}}catch(e){}})();`;
