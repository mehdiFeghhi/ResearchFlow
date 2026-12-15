import { notFound } from "next/navigation";
import { WorkspaceSettingsForm } from "@/components/workspace-settings-form";
import { getWorkspaceContext } from "@/lib/workspace-context";

export default async function WorkspaceSettingsPage({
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

  return (
    <WorkspaceSettingsForm
      initialName={context.workspace.name}
      role={context.role}
      status={context.workspace.status}
      workspaceId={workspaceId}
    />
  );
}
