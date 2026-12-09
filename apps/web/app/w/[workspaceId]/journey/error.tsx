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
    <div role="alert" className="rounded border border-danger-border bg-danger-surface p-6">
      <h1 className="text-lg font-semibold text-danger-deep">{t("loadErrorTitle")}</h1>
      <p className="mt-1 text-sm text-danger-deep">{t("loadErrorBody")}</p>
      <button
        className="mt-3 rounded border border-danger-border bg-white px-3 py-1.5 text-sm font-medium text-danger-deep"
        onClick={reset}
        type="button"
      >
        {t("retry")}
      </button>
    </div>
  );
}
