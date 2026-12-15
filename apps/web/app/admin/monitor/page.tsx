import { getTranslations } from "next-intl/server";
import { LiveMonitor } from "@/components/admin/live-monitor";

export default async function AdminMonitorPage() {
  const t = await getTranslations("admin");
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold">{t("monitorTitle")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("monitorSubtitle")}</p>
      </header>
      <LiveMonitor />
    </div>
  );
}
