"use client";

import { useTranslations } from "next-intl";

export default function WorkspaceTasksError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("researchTasks");

  return (
    <div role="alert" className="rounded border border-border bg-white p-6 shadow-card">
      <h1 className="text-lg font-semibold">{t("loadErrorTitle")}</h1>
      <p className="mt-1 text-sm text-muted">{t("loadErrorDescription")}</p>
      <button
        type="button"
        onClick={reset}
        className="mt-3 rounded border border-control bg-white px-3 py-1.5 text-sm text-ink"
      >
        {t("retry")}
      </button>
    </div>
  );
}
