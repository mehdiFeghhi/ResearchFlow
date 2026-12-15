import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function LoginPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string; reset?: string; verified?: string }>;
}) {
  const t = await getTranslations("auth");
  const { error, reset, verified } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
      <h1 className="text-2xl font-semibold">{t("signInTitle")}</h1>
      {reset === "done" ? (
        <p
          role="status"
          className="mt-4 rounded border border-border bg-surface px-3 py-2 text-sm text-muted"
        >
          {t("resetDone")}
        </p>
      ) : null}
      {verified === "1" ? (
        <p
          role="status"
          className="mt-4 rounded border border-border bg-surface px-3 py-2 text-sm text-muted"
        >
          {t("verifySuccessTitle")}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger-deep"
        >
          {t("loginError")}
        </p>
      ) : null}
      <form className="mt-6 grid gap-4" method="post" action="/api/auth/login">
        <input className="rounded border border-control px-3 py-2" name="email" placeholder={t("emailPlaceholder")} aria-label={t("emailPlaceholder")} type="email" required />
        <input className="rounded border border-control px-3 py-2" name="password" placeholder={t("passwordPlaceholder")} aria-label={t("passwordPlaceholder")} type="password" required />
        <button className="rounded bg-accent px-3 py-2 font-medium text-white" type="submit">{t("signInSubmit")}</button>
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <Link className="text-accent hover:underline" href="/forgot-password">
          {t("forgotLink")}
        </Link>
        <Link className="text-accent hover:underline" href="/signup">
          {t("signupLink")}
        </Link>
      </div>
    </main>
  );
}
