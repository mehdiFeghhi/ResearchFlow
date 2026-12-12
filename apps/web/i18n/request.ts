import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";
import {
  defaultLocale,
  isAppLocale,
  LOCALE_COOKIE_NAME,
  matchAcceptLanguage,
  type AppLocale
} from "./config";

export {
  locales,
  defaultLocale,
  LOCALE_COOKIE_NAME,
  RTL_LOCALES,
  isAppLocale,
  isRtlLocale,
  matchAcceptLanguage,
  type AppLocale
} from "./config";

type MessageTree = Record<string, unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Shallow-by-namespace deep merge. English is the complete fallback catalog, so
 * a partial locale (Persian currently covers the Agent surface and the app
 * shell) never renders a raw message key; untranslated namespaces stay in
 * English until they are translated. Translations always win over the base.
 */
function mergeMessages(base: MessageTree, override: MessageTree): MessageTree {
  const result: MessageTree = { ...base };
  for (const [namespace, value] of Object.entries(override)) {
    const existing = result[namespace];
    if (isPlainObject(existing) && isPlainObject(value)) {
      result[namespace] = { ...existing, ...value };
    } else {
      result[namespace] = value;
    }
  }
  return result;
}

/** Cookie wins over the browser preference; "system" (or absent) follows the browser. */
export async function resolveLocale(): Promise<AppLocale> {
  const cookieValue = (await cookies()).get(LOCALE_COOKIE_NAME)?.value;
  if (isAppLocale(cookieValue)) return cookieValue;

  const acceptLanguage = (await headers()).get("accept-language") ?? "";
  return matchAcceptLanguage(acceptLanguage);
}

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  const messages = (await import(`../messages/${locale}.json`)).default as MessageTree;
  if (locale === defaultLocale) return { locale, messages };
  const fallback = (await import(`../messages/${defaultLocale}.json`)).default as MessageTree;
  return { locale, messages: mergeMessages(fallback, messages) };
});
