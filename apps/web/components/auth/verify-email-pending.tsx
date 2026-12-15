"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

export function VerifyEmailPending({
  signedIn,
  email
}: {
  signedIn: boolean;
  email?: string | null;
}) {
  const t = useTranslations("auth");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"sent" | "cooldown" | "verified" | "error" | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function resend() {
    if (busy || cooldown > 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/auth/resend-verification", { method: "POST" });
      const data = (await response.json().catch(() => null)) as { status?: string; retryAfterSeconds?: number } | null;
      if (data?.status === "already_verified") {
        setMessage("verified");
      } else if (response.status === 429) {
        setMessage("cooldown");
        setCooldown(data?.retryAfterSeconds ?? 60);
      } else if (response.ok) {
        setMessage("sent");
        setCooldown(60);
      } else {
        setMessage("error");
      }
    } catch {
      setMessage("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 grid gap-4">
      {signedIn ? (
        <div className="rounded-lg border border-border bg-white p-4">
          <p className="text-sm font-medium">{email ?? t("verifyPendingTitle")}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t("verifyPendingBody")}</p>
          <button
            className="mt-4 rounded bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
            data-testid="resend-verification"
            disabled={busy || cooldown > 0}
            onClick={() => void resend()}
            type="button"
          >
            {busy
              ? t("verifyResending")
              : cooldown > 0
                ? t("verifyResendCooldown", { seconds: cooldown })
                : t("verifyResend")}
          </button>
          {message === "sent" ? <p className="mt-3 text-sm text-success" role="status">{t("verifyResent")}</p> : null}
          {message === "cooldown" ? <p className="mt-3 text-sm text-muted" role="status">{t("verifyCooldownNotice")}</p> : null}
          {message === "verified" ? (
            <p className="mt-3 text-sm text-success" role="status">
              {t("verifyAlreadyVerified")} <Link className="text-accent hover:underline" href="/today">{t("verifyContinue")}</Link>
            </p>
          ) : null}
          {message === "error" ? <p className="mt-3 text-sm text-danger" role="alert">{t("verifyResendFailed")}</p> : null}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-muted">{t("verifyCheckInbox")}</p>
      )}
      {signedIn ? (
        <form action="/api/auth/logout" method="post">
          <button className="text-sm text-accent hover:underline" type="submit">{t("verifySignOut")}</button>
        </form>
      ) : (
        <Link className="text-sm text-accent hover:underline" href="/login">{t("backToSignIn")}</Link>
      )}
    </div>
  );
}
