"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

export default function JourneyError({
  error,
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("journey");
  useEffect(() => {
    // The server logs the actionable failure; the route only offers recovery.
    console.error(error);
  }, [error]);

  return (
    <div className="rf-journey-error" role="alert">
      <div className="rf-journey-error-card">
        <div aria-hidden="true" className="rf-journey-error-emblem">
          <span />
          <span />
          <span />
        </div>
        <h1 className="rf-journey-title text-xl font-semibold">{t("loadErrorTitle")}</h1>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">{t("loadErrorBody")}</p>
        <button
          className="rf-journey-error-retry mt-4 inline-flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
          onClick={reset}
          type="button"
        >
          {t("retry")}
        </button>
      </div>
    </div>
  );
}
