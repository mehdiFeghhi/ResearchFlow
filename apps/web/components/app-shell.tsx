import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ActivityProvider } from "@/components/activity/activity-provider";
import { ShellFrame, type ShellNavGroup } from "@/components/shell/shell-frame";
import type { CurrentUser } from "@/lib/auth";

type WorkspaceBadge = { id: string; name: string; status: string };

/**
 * Workstation shell composition.
 *
 * Navigation is Workspace-authoritative wherever the canonical route exists.
 * The session-default legacy routes remain only as the no-workspace fallback;
 * the dashboard layout always resolves an active Workspace, so researchers
 * always see the explicit tenant context.
 */
export async function AppShell({
  user,
  workspace,
  children
}: {
  user: CurrentUser;
  workspace?: WorkspaceBadge;
  children: ReactNode;
}) {
  const t = await getTranslations("nav");
  const tShell = await getTranslations("shell");

  if (!workspace) {
    return <div className="min-h-screen">{children}</div>;
  }

  const groups: ShellNavGroup[] = [
    {
      label: tShell("groupResearch"),
      items: [
        { href: "/today", label: t("today"), icon: "today" },
        { href: "/library", label: t("library"), icon: "library" },
        { href: `/w/${workspace.id}/galaxy`, label: t("galaxy"), icon: "galaxy" },
        { href: `/w/${workspace.id}/websites`, label: t("websites"), icon: "external" },
        { href: `/w/${workspace.id}/projects`, label: t("projects"), icon: "projects" },
        { href: "/topics", label: t("topics"), icon: "topics" },
        { href: "/search", label: t("search"), icon: "search" }
      ]
    },
    {
      label: tShell("groupExecute"),
      items: [
        {
          href: `/w/${workspace.id}/work/tasks`,
          label: t("tasks"),
          icon: "tasks"
        },
        { href: `/w/${workspace.id}/agent`, label: t("agent"), icon: "agent" },
        { href: `/reports?workspaceId=${encodeURIComponent(workspace.id)}`, label: t("reports"), icon: "reports" },
        { href: `/w/${workspace.id}/activity`, label: t("activity"), icon: "activity" }
      ]
    },
    {
      label: tShell("groupNetwork"),
      items: [
        { href: "/conferences", label: t("conferences"), icon: "conferences" },
        { href: "/researchers", label: t("researchers"), icon: "researchers" },
        { href: "/contributions", label: t("contributions"), icon: "spark" }
      ]
    },
    {
      label: tShell("groupWorkspace"),
      items: [{ href: "/settings", label: t("settings"), icon: "settings" }]
    }
  ];

  return (
    <ActivityProvider workspaceId={workspace.id}>
    <ShellFrame
      groups={groups}
      journeyHref={`/w/${workspace.id}/journey`}
      user={{
        name: user.name,
        email: user.email,
        role: user.role
      }}
      workspace={workspace}
      workspaceWritable={workspace.status === "ACTIVE"}
    >
      {children}
    </ShellFrame>
    </ActivityProvider>
  );
}
