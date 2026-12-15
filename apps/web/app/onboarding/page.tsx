import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { prisma } from "@paper-viewer/db";
import { CreateWorkspaceForm } from "@/components/create-workspace-form";
import { getSessionPayload } from "@/lib/session";
import { listWorkspacesForUser } from "@/lib/workspace-management";

/** Zero-workspace onboarding: no resolved workspace context is required here. */
export default async function OnboardingPage() {
  const session = await getSessionPayload();
  if (!session?.userId) {
    redirect("/login");
  }
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { emailVerifiedAt: true }
  });
  if (!user) redirect("/login");
  if (!user.emailVerifiedAt) {
    redirect("/verify-email");
  }
  const workspaces = await listWorkspacesForUser(session.userId);
  if (workspaces.length > 0) {
    redirect("/today");
  }
  const t = await getTranslations("onboarding");

  return (
    <main className="mx-auto flex min-h-screen max-w-lg items-center px-6 py-12">
      <div className="w-full rounded border border-border bg-white p-8 shadow-card">
        <h1 className="font-serif text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">{t("subtitle")}</p>
        <div className="mt-8">
          <CreateWorkspaceForm />
        </div>
        <p className="mt-8 border-t border-border pt-5 text-sm text-muted">{t("join")}</p>
      </div>
    </main>
  );
}
