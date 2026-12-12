/**
 * M9-B.1 — shared, framework-free locale configuration.
 *
 * This module is safe to import from both server and client components. The
 * request-time loader in `request.ts` adds the server-only cookie/header
 * resolution on top of it.
 */
export const locales = ["zh", "en", "fa", "ar", "fr", "de"] as const;
export type AppLocale = (typeof locales)[number];

export const defaultLocale: AppLocale = "en";
export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

/** Locales rendered right-to-left. */
export const RTL_LOCALES: ReadonlySet<AppLocale> = new Set<AppLocale>(["fa", "ar"]);

export function isAppLocale(value: string | undefined): value is AppLocale {
  return value === "zh" || value === "en" || value === "fa" || value === "ar" || value === "fr" || value === "de";
}

export function isRtlLocale(locale: string): boolean {
  return isAppLocale(locale) && RTL_LOCALES.has(locale);
}

/**
 * Picks the first supported locale from an `Accept-Language` header,
 * honouring the quality values used to order the client's preferences.
 * `fa-IR`, `fa-AF` and bare `fa` all resolve to Persian.
 */
export function matchAcceptLanguage(acceptLanguage: string): AppLocale {
  const preferences = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag = "", ...params] = part.trim().split(";");
      const quality = params
        .map((param) => param.trim())
        .find((param) => param.startsWith("q="));
      return {
        language: tag.trim().toLowerCase(),
        quality: quality ? Number.parseFloat(quality.slice(2)) : 1
      };
    })
    .filter((preference) => preference.language.length > 0 && !Number.isNaN(preference.quality))
    .sort((a, b) => b.quality - a.quality);

  for (const { language } of preferences) {
    if (language === "*") return defaultLocale;
    const base = language.split("-")[0];
    if (isAppLocale(base)) return base;
  }

  return defaultLocale;
}
