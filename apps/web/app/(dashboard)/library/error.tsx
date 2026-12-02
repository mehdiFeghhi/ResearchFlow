"use client";

import { useTranslations } from "next-intl";

/**
 * Library-level error boundary. A failed catalog query must render a useful
 * state instead of the application shell's generic failure page.
 */
export default function LibraryError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("library");

  return (
    <section
      role="alert"
      className="rounded border border-border bg-white px-4 py-8 shadow-card"
    >
      <h1 className="text-lg font-semibold">{t("errorTitle")}</h1>
      <p className="mt-2 max-w-xl text-sm text-muted">{t("errorBody")}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-4 rounded border border-border bg-white px-3 py-1.5 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink"
      >
        {t("retry")}
      </button>
    </section>
  );
}
