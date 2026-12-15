"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isLanguagePreference, writeLocaleCookie, type LanguagePreference } from "@/lib/locale-cookie";

export type { LanguagePreference } from "@/lib/locale-cookie";

/** Option labels stay in their own language; only descriptions are translated. */
const NATIVE_LANGUAGE_NAME = {
  zh: "中文",
  en: "English",
  fa: "فارسی",
  ar: "العربية",
  fr: "Français",
  de: "Deutsch"
} as const;

export function LanguageSettingsForm({ current }: { current: LanguagePreference }) {
  const t = useTranslations("settingsGeneral");
  const locale = useLocale();
  const router = useRouter();
  const [preference, setPreference] = useState<LanguagePreference>(current);

  function handleSelect(next: LanguagePreference) {
    if (next === preference) return;
    setPreference(next);
    writeLocaleCookie(next);
    // Persist the account preference alongside the browser cookie so a new
    // session or device inherits the selected language.
    void fetch("/api/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preferredLocale: next === "system" ? null : next })
    }).catch(() => undefined);
    router.refresh();
  }

  const options: Array<{ value: LanguagePreference; label: string; description: string }> = [
    { value: "system", label: t("languageSystemLabel"), description: t("languageSystemDescription") },
    { value: "en", label: NATIVE_LANGUAGE_NAME.en, description: t("languageEnDescription") },
    { value: "fa", label: NATIVE_LANGUAGE_NAME.fa, description: t("languageFaDescription") },
    { value: "zh", label: NATIVE_LANGUAGE_NAME.zh, description: t("languageZhDescription") },
    { value: "ar", label: NATIVE_LANGUAGE_NAME.ar, description: t("languageArDescription") },
    { value: "fr", label: NATIVE_LANGUAGE_NAME.fr, description: t("languageFrDescription") },
    { value: "de", label: NATIVE_LANGUAGE_NAME.de, description: t("languageDeDescription") }
  ];

  const resolvedName = isLanguagePreference(locale)
    ? locale === "system"
      ? NATIVE_LANGUAGE_NAME.en
      : NATIVE_LANGUAGE_NAME[locale]
    : NATIVE_LANGUAGE_NAME.en;

  return (
    <section className="mt-6 grid gap-4">
      <div>
        <h2 className="text-lg font-medium">{t("languageHeading")}</h2>
        <p className="mt-1 text-sm text-muted">{t("languageDescription")}</p>
      </div>

      <div className="grid gap-2" data-testid="language-options" role="radiogroup" aria-label={t("languageHeading")}>
        {options.map((option) => {
          const isSelected = preference === option.value;
          return (
            <label
              className={
                isSelected
                  ? "flex cursor-pointer items-start gap-3 rounded border border-accent bg-surface px-4 py-3"
                  : "flex cursor-pointer items-start gap-3 rounded border border-border px-4 py-3 hover:bg-surface"
              }
              key={option.value}
            >
              <input
                checked={isSelected}
                className="mt-1"
                data-testid={`language-option-${option.value}`}
                name="language-preference"
                onChange={() => handleSelect(option.value)}
                type="radio"
                value={option.value}
              />
              <span dir="auto">
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="block text-xs text-muted">{option.description}</span>
              </span>
            </label>
          );
        })}
      </div>

      <p className="text-sm text-muted" data-testid="language-current">
        {t("languageCurrent", { language: resolvedName })}
      </p>
    </section>
  );
}
