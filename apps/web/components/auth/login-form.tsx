"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { useAuthTransition } from "./auth-experience";
import { PasswordField } from "./password-field";

type LoginError = "" | "invalid" | "rate" | "generic";

/**
 * Progressive-enhancement sign-in form. Without JavaScript it submits the
 * original native POST to `/api/auth/login`; with JavaScript it keeps the same
 * request contract, confirms success before playing the threshold transition,
 * and preserves the server's error/redirect semantics.
 */
export function LoginForm({
  initialError,
  resetDone,
  verified
}: {
  initialError: boolean;
  resetDone: boolean;
  verified: boolean;
}) {
  const t = useTranslations("auth");
  const router = useRouter();
  const { celebrate } = useAuthTransition();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<LoginError>(initialError ? "invalid" : "");

  const errorMessage =
    error === "rate" ? t("rateLimitError") : error ? t("loginError") : "";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        body: new FormData(form),
        credentials: "same-origin",
        headers: { accept: "text/html,application/xhtml+xml" }
      });
      const finalUrl = new URL(response.url, window.location.origin);
      // Release the followed redirect body before client navigation; otherwise
      // the unconsumed response stream can keep the network busy.
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 429) {
        setError("rate");
        setBusy(false);
        return;
      }
      if (!response.ok) {
        setError("generic");
        setBusy(false);
        return;
      }
      if (finalUrl.pathname === "/login" || finalUrl.pathname === "/api/auth/login") {
        if (finalUrl.pathname === "/login" && finalUrl.searchParams.has("error")) {
          window.history.replaceState(
            null,
            "",
            `${finalUrl.pathname}${finalUrl.search}${finalUrl.hash}`
          );
          setError("invalid");
        } else {
          setError("generic");
        }
        setBusy(false);
        return;
      }
      try {
        await celebrate();
      } finally {
        const destination = `${finalUrl.pathname}${finalUrl.search}${finalUrl.hash}`;
        router.replace(destination || "/");
      }
    } catch {
      setError("generic");
      setBusy(false);
    }
  }

  return (
    <div className="rf-auth-form-shell" data-testid="login-form">
      <header className="rf-auth-header">
        <p className="rf-auth-eyebrow">{t("signInEyebrow")}</p>
        <h1 className="rf-auth-title" id="login-title">
          {t("signInTitle")}
        </h1>
        <p className="rf-auth-subtitle">{t("signInSubtitle")}</p>
      </header>

      {resetDone || verified ? (
        <div aria-live="polite" className="rf-auth-notices">
          {resetDone ? (
            <p className="rf-auth-notice rf-auth-notice--success" role="status">
              {t("resetDone")}
            </p>
          ) : null}
          {verified ? (
            <div className="rf-auth-notice rf-auth-notice--success" role="status">
              <p className="font-semibold">{t("verifySuccessTitle")}</p>
              <p className="mt-0.5 text-[13px] leading-relaxed opacity-90">
                {t("verifySuccessBody")}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <form
        action="/api/auth/login"
        className="rf-auth-form"
        method="post"
        onSubmit={(event) => void submit(event)}
      >
        <div className="rf-auth-field">
          <label className="rf-auth-label" htmlFor="login-email">
            {t("emailPlaceholder")}
          </label>
          <input
            aria-describedby={error ? "login-error" : undefined}
            aria-invalid={error ? true : undefined}
            autoCapitalize="none"
            autoComplete="email"
            className="rf-auth-input"
            dir="ltr"
            id="login-email"
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            placeholder={t("emailPlaceholder")}
            required
            spellCheck={false}
            type="email"
            value={email}
          />
        </div>

        <PasswordField
          autoComplete="current-password"
          describedBy={error ? "login-error" : undefined}
          id="login-password"
          invalid={Boolean(error)}
          label={t("passwordPlaceholder")}
          labelAccessory={
            <Link className="rf-auth-inline-link" href="/forgot-password">
              {t("forgotLink")}
            </Link>
          }
          name="password"
          onChange={setPassword}
          placeholder={t("passwordPlaceholder")}
          value={password}
        />

        {errorMessage ? (
          <p className="rf-auth-alert" id="login-error" role="alert">
            <span aria-hidden="true" className="rf-auth-alert-mark">
              !
            </span>
            <span>{errorMessage}</span>
          </p>
        ) : null}

        <button
          aria-busy={busy ? true : undefined}
          className="rf-auth-submit"
          disabled={busy}
          type="submit"
        >
          <span>{busy ? t("signInSubmitting") : t("signInSubmit")}</span>
          <span aria-hidden="true" className="rf-auth-submit-mark">
            ✦
          </span>
        </button>
      </form>

      <div className="rf-auth-alt">
        <span>{t("signupPrompt")}</span>
        <Link className="rf-auth-alt-link" href="/signup">
          <span>{t("signupLink")}</span>
          <span aria-hidden="true" className="rf-directional rf-auth-arrow">
            →
          </span>
        </Link>
      </div>
    </div>
  );
}
