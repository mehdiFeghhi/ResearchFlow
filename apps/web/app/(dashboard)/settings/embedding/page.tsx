import { getTranslations } from "next-intl/server";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { requireCurrentUser } from "@/lib/auth";
import { AdminOnlyNote } from "@/components/admin-only-note";
import { EmbeddingSettingsForm } from "@/components/embedding-settings-form";

export default async function EmbeddingSettingsPage() {
  const user = await requireCurrentUser();
  const t = await getTranslations("settingsEmbedding");
  const allowed = canManageWorkspaceSettings(user.role);

  return (
    <div className="max-w-3xl">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
        {t("sourceLabel")}
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{t("title")}</h1>
      <AdminOnlyNote />
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{t("description")}</p>

      {allowed ? (
        <EmbeddingSettingsForm />
      ) : (
        <p className="mt-6 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">
          {t("adminOnly")}
        </p>
      )}
    </div>
  );
}
