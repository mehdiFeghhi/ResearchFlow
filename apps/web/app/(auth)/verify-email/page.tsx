import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { VerifyEmailPending } from "@/components/auth/verify-email-pending";
import { verifyEmailToken } from "@/lib/email-verification";
import { getSessionPayload } from "@/lib/session";

export default async function VerifyEmailPage({
  searchParams
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const t = await getTranslations("auth");
  const { token } = await searchParams;
  const session = await getSessionPayload();

  if (token) {
    const result = await verifyEmailToken(token);
    if (result.status === "invalid") {
      return (
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
          <h1 className="mt-2 text-2xl font-semibold">{t("verifyInvalidTitle")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">{t("verifyInvalidBody")}</p>
          <div className="mt-6">
            <VerifyEmailPending email={null} signedIn={Boolean(session?.userId)} />
          </div>
        </main>
      );
    }
    if (session?.userId === result.user.id) {
      // Same browser as signup/login: continue directly into onboarding or Today.
      redirect("/onboarding");
    }
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
        <h1 className="mt-2 text-2xl font-semibold">{t("verifySuccessTitle")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t("verifySuccessBody")}</p>
        <Link className="mt-6 w-fit rounded bg-accent px-4 py-2 text-sm font-medium text-white" href="/login?verified=1">
          {t("signInSubmit")}
        </Link>
      </main>
    );
  }

  if (session?.userId) {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { email: true, emailVerifiedAt: true }
    });
    if (user?.emailVerifiedAt) redirect("/onboarding");
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
        <h1 className="mt-2 text-2xl font-semibold">{t("verifyPendingTitle")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t("verifyPendingBody")}</p>
        <VerifyEmailPending email={user?.email ?? null} signedIn />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
      <h1 className="mt-2 text-2xl font-semibold">{t("verifyPendingTitle")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">{t("verifyPendingBody")}</p>
      <VerifyEmailPending signedIn={false} />
    </main>
  );
}
