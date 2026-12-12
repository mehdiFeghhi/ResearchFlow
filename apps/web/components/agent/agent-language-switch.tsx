"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { isAppLocale } from "@/i18n/config";
import { writeLocaleCookie, type LanguagePreference } from "@/lib/locale-cookie";

const LABELS: Record<LanguagePreference, string> = {
  system: "System",
  en: "English",
  fa: "فارسی",
  zh: "中文",
  ar: "العربية",
  fr: "Français",
  de: "Deutsch"
};

/**
 * M9-B.1 — compact interface-language switch on the Agent page.
 *
 * It writes the same `NEXT_LOCALE` cookie as Settings → General and refreshes
 * the server components, so the root `<html dir>` and every server-rendered
 * label change together. It never affects another user or the AI output
 * language.
 */
export function AgentLanguageSwitch() {
  const locale = useLocale();
  const t = useTranslations("agent");
  const router = useRouter();
  const value: LanguagePreference = isAppLocale(locale) ? locale : "system";

  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      <span className="sr-only">{t("languageLabel")}</span>
      <select
        aria-label={t("languageLabel")}
        className="rounded-md border border-border bg-background px-2 py-1 text-sm"
        data-testid="agent-language-select"
        onChange={(event) => {
          writeLocaleCookie(event.target.value as LanguagePreference);
          router.refresh();
        }}
        value={value}
      >
        {(["en", "fa", "zh", "ar", "fr", "de"] as const).map((option) => (
          <option key={option} value={option}>
            {LABELS[option]}
          </option>
        ))}
      </select>
    </label>
  );
}
