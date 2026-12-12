"use client";

import {
  isAppLocale,
  LOCALE_COOKIE_NAME,
  type AppLocale
} from "@/i18n/config";

const COOKIE_MAX_AGE_SECONDS = 31_536_000;

export type LanguagePreference = "system" | AppLocale;

export function isLanguagePreference(value: string | undefined): value is LanguagePreference {
  return value === "system" || isAppLocale(value);
}

/** Persist the interface-language preference for this browser only. */
export function writeLocaleCookie(preference: LanguagePreference): void {
  if (preference === "system") {
    document.cookie = `${LOCALE_COOKIE_NAME}=; path=/; max-age=0`;
    return;
  }
  document.cookie = `${LOCALE_COOKIE_NAME}=${preference}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; samesite=lax`;
}
