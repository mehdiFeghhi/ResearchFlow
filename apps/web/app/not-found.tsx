import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFoundPage() {
  const t = await getTranslations("notFound");
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6 py-12">
      <div className="w-full rounded-xl border border-border bg-white p-8 shadow-card">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{t("body")}</p>
        <Link className="mt-6 inline-block rounded bg-accent px-4 py-2 text-sm font-medium text-accent-contrast" href="/today">
          {t("action")}
        </Link>
      </div>
    </main>
  );
}
