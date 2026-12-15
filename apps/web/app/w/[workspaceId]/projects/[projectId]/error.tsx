"use client";

import { useTranslations } from "next-intl";

export default function ProjectDetailError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("projects");
  return (
    <div role="alert" className="space-y-3 rounded border border-border bg-white p-4 text-sm">
      <h1 className="text-lg font-semibold">{t("detailLoadErrorTitle")}</h1>
      <p className="text-muted">{t("loadErrorBody")}</p>
      <button
        type="button"
        className="rounded border border-border px-3 py-1.5"
        onClick={() => reset()}
      >
        {t("retry")}
      </button>
    </div>
  );
}
