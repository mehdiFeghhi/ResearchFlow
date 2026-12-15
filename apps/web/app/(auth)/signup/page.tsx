import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { SignupForm } from "@/components/auth/signup-form";
import { getSessionPayload } from "@/lib/session";

export default async function SignupPage() {
  const t = await getTranslations("auth");
  const session = await getSessionPayload();
  if (session?.userId) {
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { emailVerifiedAt: true }
    });
    if (user?.emailVerifiedAt) redirect("/");
    if (user) redirect("/verify-email");
  }
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
      <h1 className="mt-2 text-2xl font-semibold">{t("signupTitle")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted">{t("signupSubtitle")}</p>
      <SignupForm />
    </main>
  );
}
