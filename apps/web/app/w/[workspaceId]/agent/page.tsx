import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AgentConsole } from "@/components/agent/agent-console";
import { AgentLanguageSwitch } from "@/components/agent/agent-language-switch";
import { AgentMemoryPanel } from "@/components/agent/agent-memory-panel";
import { getAgentConfig } from "@/lib/agent/config";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * M9-A — minimal Personal Agent operational surface.
 *
 * The route Workspace is resolved server-side with no session fallback. The
 * browser only talks to ResearchFlow routes; Hermes and its API server are
 * never exposed to the client.
 */
export default async function WorkspaceAgentPage({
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

  const t = await getTranslations("agent");
  const enabled = getAgentConfig().enabled;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{t("description")}</p>
        </div>
        <AgentLanguageSwitch />
      </div>
      <AgentConsole workspaceId={workspaceId} enabled={enabled} />
      {enabled ? <AgentMemoryPanel workspaceId={workspaceId} /> : null}
    </div>
  );
}
