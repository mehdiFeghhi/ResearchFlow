"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { locales } from "@/i18n/config";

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
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [locale, setLocale] = useState<string>("en");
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
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(data?.error ?? t("signupFailed"));
        setBusy(false);
        return;
      }
      router.push("/verify-email");
      router.refresh();
    } catch {
      setError(t("signupFailed"));
      setBusy(false);
    }
  }

  return (
    <form className="mt-6 grid gap-4" onSubmit={(event) => void submit(event)}>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="signup-name">{t("namePlaceholder")}</label>
        <input
          autoComplete="name"
          className="rounded border border-control bg-surface px-3 py-2"
          id="signup-name"
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="signup-email">{t("emailPlaceholder")}</label>
        <input
          autoComplete="email"
          className="rounded border border-control bg-surface px-3 py-2"
          id="signup-email"
          maxLength={320}
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="signup-password">{t("passwordPlaceholder")}</label>
        <input
          aria-describedby="signup-password-rule"
          autoComplete="new-password"
          className="rounded border border-control bg-surface px-3 py-2"
          id="signup-password"
          minLength={8}
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        <span className="text-xs text-muted" id="signup-password-rule">{t("passwordRule", { min: 8 })}</span>
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-medium" htmlFor="signup-locale">{t("signupLanguageLabel")}</label>
        <select
          className="rounded border border-control bg-surface px-3 py-2"
          id="signup-locale"
          onChange={(event) => setLocale(event.target.value)}
          value={locale}
        >
          {locales.map((code) => (
            <option key={code} value={code}>{NATIVE_LOCALE[code]}</option>
          ))}
        </select>
      </div>
      {error ? (
        <p className="rounded border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger-deep" role="alert">
          {error}
        </p>
      ) : null}
      <button
        className="rounded bg-accent px-4 py-2.5 font-medium text-white disabled:opacity-60"
        disabled={busy}
        type="submit"
      >
        {busy ? t("signupSubmitting") : t("signupSubmit")}
      </button>
      <p className="text-sm text-muted">
        {t("signupHaveAccount")}{" "}
        <Link className="text-accent hover:underline" href="/login">{t("signInSubmit")}</Link>
      </p>
    </form>
  );
}
