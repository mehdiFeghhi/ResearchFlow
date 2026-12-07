import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { JourneyWorkstation } from "@/components/journey-workstation";
import { listJourneySnapshot } from "@/lib/journey";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function JourneyPage({
  params
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const context = await getWorkspaceContext({
    routeWorkspaceId: workspaceId,
    allowSessionDefault: false
  });
  if (!context.ok) notFound();

  const t = await getTranslations("journey");
  const snapshot = await listJourneySnapshot({
    workspaceId,
    viewer: { id: context.user.id, role: context.role },
    workspaceWritable: context.writable
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("description")}</p>
      </div>
      <JourneyWorkstation initialSnapshot={snapshot} />
    </div>
  );
}
