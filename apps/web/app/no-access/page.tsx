import Link from "next/link";
import { getTranslations } from "next-intl/server";

/** Non-members get 404 semantics from APIs; deep links land here without revealing existence. */
export default async function NoAccessPage() {
  const t = await getTranslations("noAccess");
  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6 py-12">
      <div className="w-full rounded border border-border bg-white p-8 shadow-card">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{t("body")}</p>
        <div className="mt-6 flex gap-3 text-sm">
          <Link className="text-accent underline" href="/onboarding">{t("createSwitch")}</Link>
          <Link className="text-accent underline" href="/login">{t("signIn")}</Link>
        </div>
      </div>
    </main>
  );
}
