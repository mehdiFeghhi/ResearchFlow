"use client";

import { useTranslations } from "next-intl";
import { useTheme } from "@/components/theme/theme-provider";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme";

function AppearanceIcon({ mode }: { mode: ThemePreference }) {
  if (mode === "light") {
    return (
      <svg aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
      </svg>
    );
  }
  if (mode === "dark") {
    return (
      <svg aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.2 14.6A8.4 8.4 0 0 1 9.4 3.8a8.5 8.5 0 1 0 10.8 10.8Z" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <rect height="12.5" rx="2" width="18" x="3" y="4" />
      <path d="M8.5 20.5h7M12 16.5v4" />
    </svg>
  );
}

/**
 * Single authoritative appearance control (Settings → General). Selecting an
 * option updates the ThemeProvider immediately (no reload), writes the local
 * cookie for first-paint initialization and synchronizes the account
 * preference through the existing profile API.
 */
export function AppearanceSettingsForm() {
  const t = useTranslations("settingsGeneral");
  const { preference, resolvedTheme, setPreference } = useTheme();

  const options: Array<{
    value: ThemePreference;
    label: string;
    description: string;
  }> = [
    {
      value: "system",
      label: t("appearanceSystemLabel"),
      description: t("appearanceSystemDescription")
    },
    {
      value: "light",
      label: t("appearanceLightLabel"),
      description: t("appearanceLightDescription")
    },
    {
      value: "dark",
      label: t("appearanceDarkLabel"),
      description: t("appearanceDarkDescription")
    }
  ];

  const resolvedName =
    resolvedTheme === "light" ? t("appearanceLightLabel") : t("appearanceDarkLabel");

  return (
    <section className="mt-6 grid gap-4" data-testid="appearance-settings">
      <div>
        <h2 className="text-lg font-medium">{t("appearanceHeading")}</h2>
        <p className="mt-1 text-sm text-muted">{t("appearanceDescription")}</p>
      </div>

      <div
        aria-label={t("appearanceHeading")}
        className="grid gap-2"
        data-testid="appearance-options"
        role="radiogroup"
      >
        {THEME_PREFERENCES.map((value) => {
          const option = options.find((item) => item.value === value)!;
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
                data-testid={`appearance-option-${option.value}`}
                name="appearance-preference"
                onChange={() => setPreference(option.value)}
                type="radio"
                value={option.value}
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <AppearanceIcon mode={option.value} />
                  {option.label}
                </span>
                <span className="mt-0.5 block text-xs text-muted">{option.description}</span>
              </span>
            </label>
          );
        })}
      </div>

      <p className="text-sm text-muted" data-testid="appearance-current">
        {t("appearanceCurrent", { theme: resolvedName })}
      </p>
    </section>
  );
}
