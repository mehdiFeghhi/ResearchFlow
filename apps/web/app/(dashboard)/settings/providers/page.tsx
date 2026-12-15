import { getTranslations } from "next-intl/server";
import { ProvidersPanel } from "@/components/providers-panel";

export default async function ProvidersSettingsPage() {
  const t = await getTranslations("providers");
  return (
    <div className="max-w-4xl">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">ResearchFlow</p>
      <h1 className="mt-1 text-2xl font-semibold">{t("title")}</h1>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{t("subtitle")}</p>
      <div className="mt-5">
        <ProvidersPanel />
      </div>
    </div>
  );
}
