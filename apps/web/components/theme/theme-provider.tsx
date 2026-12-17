"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import {
  resolveThemePreference,
  themeColorFor,
  writeThemeCookie,
  type ResolvedTheme,
  type ThemePreference
} from "@/lib/theme";

type ThemeContextValue = {
  readonly preference: ThemePreference;
  readonly resolvedTheme: ResolvedTheme;
  readonly setPreference: (next: ThemePreference) => void;
};

const DEFAULT_THEME_CONTEXT: ThemeContextValue = {
  preference: "system",
  resolvedTheme: "dark",
  setPreference: () => undefined
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_THEME_CONTEXT);

function systemPrefersLight(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-color-scheme: light)").matches;
  } catch {
    return false;
  }
}

function applyDocumentTheme(preference: ThemePreference, resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", resolved);
  root.setAttribute("data-theme-preference", preference);
  root.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", themeColorFor(resolved));
}

/**
 * M2-3 appearance provider.
 *
 * The server renders the initial preference/resolved pair so hydration matches;
 * the first effect synchronizes System mode with the real OS preference and
 * listens for OS changes only while System is selected. Explicit Light/Dark
 * choices are never overridden by the operating system.
 */
export function ThemeProvider({
  initialPreference,
  initialResolvedTheme,
  children
}: {
  initialPreference: ThemePreference;
  initialResolvedTheme: ResolvedTheme;
  children: ReactNode;
}) {
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(initialResolvedTheme);

  useEffect(() => {
    applyDocumentTheme(preference, resolvedTheme);
  }, [preference, resolvedTheme]);

  useEffect(() => {
    document.documentElement.dataset.rfHydrated = "true";
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const update = () => {
      setResolvedTheme(resolveThemePreference(preference, media.matches));
    };
    update();
    if (preference !== "system") return;
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    media.addListener(update);
    return () => media.removeListener(update);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    const resolved = resolveThemePreference(next, systemPrefersLight());
    setPreferenceState(next);
    setResolvedTheme(resolved);
    applyDocumentTheme(next, resolved);
    writeThemeCookie(next);
    // Synchronize the account preference through the existing profile API.
    // Unauthenticated surfaces still keep the local cookie; a 401 is ignored.
    void fetch("/api/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preferredTheme: next === "system" ? null : next })
    }).catch(() => undefined);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ preference, resolvedTheme, setPreference }),
    [preference, resolvedTheme, setPreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

export function useResolvedTheme(): ResolvedTheme {
  return useContext(ThemeContext).resolvedTheme;
}
