"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common");
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6 py-12">
      <div role="alert" className="w-full rounded-xl border border-border bg-white p-8 shadow-card">
        <h1 className="text-xl font-semibold">{t("pageErrorTitle")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{t("pageErrorBody")}</p>
        <div className="mt-6 flex flex-wrap gap-2 text-sm">
          <button
            className="rounded bg-accent px-4 py-2 font-medium text-accent-contrast"
            onClick={() => reset()}
            type="button"
          >
            {t("pageErrorRetry")}
          </button>
          <Link className="rounded border border-border px-4 py-2 text-muted hover:text-ink" href="/today">
            {t("pageErrorHome")}
          </Link>
        </div>
      </div>
    </main>
  );
}
