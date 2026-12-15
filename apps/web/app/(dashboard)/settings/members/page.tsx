import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AdminOnlyNote } from "@/components/admin-only-note";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import { prisma } from "@paper-viewer/db";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { CopyLinkButton } from "@/components/copy-link-button";
import { MembersManager } from "@/components/members-manager";

export default async function MembersPage({
  searchParams
}: {
  searchParams: Promise<{ invitation?: string }>;
}) {
  const user = await requireCurrentUser();
  const t = await getTranslations("settingsMembers");
  const { invitation } = await searchParams;

  if (!canManageWorkspaceSettings(user.role)) {
    redirect("/settings/general");
  }

  // Build full URL from request headers
  const headersList = await headers();
  const host = headersList.get("host") ?? "localhost:3000";
  const proto = headersList.get("x-forwarded-proto") ?? "http";
  const baseUrl = `${proto}://${host}`;
  const inviteUrl = invitation ? `${baseUrl}/invite/${invitation}` : null;

  const [memberships, invitations] = await Promise.all([
    prisma.workspaceMembership.findMany({
      where: { workspaceId: user.workspaceId },
      include: { user: true },
      orderBy: { createdAt: "asc" }
    }),
    prisma.invitation.findMany({
      where: {
        workspaceId: user.workspaceId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() }
      },
      orderBy: { createdAt: "desc" }
    })
  ]);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Page title first; the invite form is one card under it, not the page's own h1. */}
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <Link className="rounded border border-border px-3 py-1.5 text-xs text-muted hover:text-ink" href={`/w/${user.workspaceId}/settings`}>
          {t("workspaceSettings")}
        </Link>
      </div>
      <AdminOnlyNote />
      {/* items-start: the two columns are independent cards, not a table row.
          Stretched to a common height, the invite form — itself a grid — spread
          its four rows over whatever the member list happened to be, so every
          member added grew the empty space inside it and stretched the email
          field into a box. */}
      <div className="mt-4 grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
      <form className="grid min-w-0 gap-3 rounded border border-border bg-white shadow-card p-4" action="/api/members/invitations" method="post">
        <h2 className="text-lg font-semibold">{t("inviteTitle")}</h2>
        <input className="w-full min-w-0 rounded border border-control px-3 py-2" name="email" placeholder={t("emailPlaceholder")} aria-label={t("emailPlaceholder")} type="email" required />
        <select aria-label={t("roleSelectLabel")} className="w-full min-w-0 rounded border border-control px-3 py-2" name="role" defaultValue="member">
          <option value="member">{t("roleMember")}</option>
          <option value="admin">{t("roleAdmin")}</option>
        </select>
        <button className="w-full rounded bg-accent px-3 py-2 font-medium text-white sm:w-auto" type="submit">{t("createInvitation")}</button>
        {inviteUrl ? (
          <div className="rounded bg-surface p-3">
            <div className="text-xs font-medium text-accent">{t("invitationCreated")}</div>
            <p className="mt-1 break-all text-xs text-muted">{inviteUrl}</p>
            <CopyLinkButton url={inviteUrl} />
          </div>
        ) : null}
      </form>

      <MembersManager
        workspaceId={user.workspaceId}
        canManageInvitations={canManageWorkspaceSettings(user.role)}
        canManageRoles={user.role === "owner"}
        currentUserId={user.id}
        initialMembers={memberships.map((membership) => ({
          userId: membership.userId,
          email: membership.user.email,
          name: membership.user.name,
          role: membership.role as "owner" | "admin" | "member",
          status: membership.status
        }))}
        initialInvitations={invitations.map((invitation) => ({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role
        }))}
      />
      </div>

    </div>
  );
}
