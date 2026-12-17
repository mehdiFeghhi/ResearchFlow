"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { locales } from "@/i18n/config";
import { useAuthTransition } from "./auth-experience";
import { PasswordField } from "./password-field";

const NATIVE_LOCALE: Record<(typeof locales)[number], string> = {
  en: "English",
  zh: "简体中文",
  fa: "فارسی",
  ar: "العربية",
  fr: "Français",
  de: "Deutsch"
};

export function SignupForm() {
  const t = useTranslations("auth");
  const currentLocale = useLocale();
  const router = useRouter();
  const { celebrate } = useAuthTransition();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [locale, setLocale] = useState<string>(() =>
    (locales as readonly string[]).includes(currentLocale) ? currentLocale : "en"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password, locale })
      });
      await response.json().catch(() => null);
      if (!response.ok) {
        setError(response.status === 429 ? t("rateLimitError") : t("signupFailed"));
        setBusy(false);
        return;
      }
      try {
        await celebrate();
      } finally {
        router.push("/verify-email");
        router.refresh();
      }
    } catch {
      setError(t("signupFailed"));
      setBusy(false);
    }
  }

  return (
    <div className="rf-auth-form-shell" data-testid="signup-form">
      <header className="rf-auth-header">
        <p className="rf-auth-eyebrow">{t("signupEyebrow")}</p>
        <h1 className="rf-auth-title" id="signup-title">
          {t("signupTitle")}
        </h1>
        <p className="rf-auth-subtitle">{t("signupSubtitle")}</p>
      </header>

      <form className="rf-auth-form" onSubmit={(event) => void submit(event)}>
        <div className="rf-auth-field">
          <label className="rf-auth-label" htmlFor="signup-name">
            {t("namePlaceholder")}
          </label>
          <input
            aria-describedby={error ? "signup-error" : undefined}
            aria-invalid={error ? true : undefined}
            autoComplete="name"
            className="rf-auth-input"
            dir="auto"
            id="signup-name"
            maxLength={80}
            name="name"
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
        </div>

        <div className="rf-auth-field">
          <label className="rf-auth-label" htmlFor="signup-email">
            {t("emailPlaceholder")}
          </label>
          <input
            aria-describedby={error ? "signup-error" : undefined}
            aria-invalid={error ? true : undefined}
            autoCapitalize="none"
            autoComplete="email"
            className="rf-auth-input"
            dir="ltr"
            id="signup-email"
            maxLength={320}
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            spellCheck={false}
            type="email"
            value={email}
          />
        </div>

        <PasswordField
          autoComplete="new-password"
          describedBy={error ? "signup-error signup-password-rule" : "signup-password-rule"}
          id="signup-password"
          invalid={Boolean(error)}
          label={t("passwordPlaceholder")}
          minLength={8}
          name="password"
          onChange={setPassword}
          value={password}
        />
        <p className="rf-auth-field-hint" id="signup-password-rule">
          {t("passwordRule", { min: 8 })}
        </p>

        <div className="rf-auth-field">
          <label className="rf-auth-label" htmlFor="signup-locale">
            {t("signupLanguageLabel")}
          </label>
          <div className="rf-auth-select-wrap">
            <select
              className="rf-auth-input rf-auth-select"
              id="signup-locale"
              name="locale"
              onChange={(event) => setLocale(event.target.value)}
              value={locale}
            >
              {locales.map((code) => (
                <option key={code} value={code}>
                  {NATIVE_LOCALE[code]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error ? (
          <p className="rf-auth-alert" id="signup-error" role="alert">
            <span aria-hidden="true" className="rf-auth-alert-mark">
              !
            </span>
            <span>{error}</span>
          </p>
        ) : null}

        <button
          aria-busy={busy ? true : undefined}
          className="rf-auth-submit"
          disabled={busy}
          type="submit"
        >
          <span>{busy ? t("signupSubmitting") : t("signupSubmit")}</span>
          <span aria-hidden="true" className="rf-auth-submit-mark">
            ✦
          </span>
        </button>
      </form>

      <div className="rf-auth-alt">
        <span>{t("signupHaveAccount")}</span>
        <Link className="rf-auth-alt-link" href="/login">
          <span>{t("signInSubmit")}</span>
          <span aria-hidden="true" className="rf-directional rf-auth-arrow">
            →
          </span>
        </Link>
      </div>
    </div>
  );
}
