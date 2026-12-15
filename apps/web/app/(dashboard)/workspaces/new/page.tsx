import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CreateWorkspaceForm } from "@/components/create-workspace-form";

/**
 * Workspace creation for an already-active researcher. Zero-workspace users
 * still use the focused /onboarding page; this route lives inside the
 * Workstation shell so the distinction between a Workspace, a Journey and the
 * current Project is visible while creating a new one.
 */
export default async function CreateWorkspacePage() {
  const t = await getTranslations("onboarding");
  const tWorkspace = await getTranslations("workspace");
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">{t("createEyebrow")}</p>
        <h1 className="mt-1 text-2xl font-semibold">{t("createTitle")}</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">{t("createSubtitle")}</p>
      </header>
      <section className="rounded-xl border border-border bg-white p-5 shadow-card">
        <h2 className="text-base font-semibold">{t("title")}</h2>
        <p className="mb-5 mt-1 text-sm text-muted">{t("subtitle")}</p>
        <CreateWorkspaceForm />
        <dl className="mt-6 grid gap-2 border-t border-border pt-4 text-xs text-muted sm:grid-cols-2">
          <div>
            <dt className="font-medium text-ink">{t("conceptWorkspace")}</dt>
            <dd className="mt-0.5">{t("conceptWorkspaceBody")}</dd>
          </div>
          <div>
            <dt className="font-medium text-ink">{t("conceptJourney")}</dt>
            <dd className="mt-0.5">{t("conceptJourneyBody")}</dd>
          </div>
        </dl>
      </section>
      <Link className="text-sm text-accent hover:underline" href="/settings/general">{tWorkspace("backToSettings")}</Link>
    </div>
  );
}
