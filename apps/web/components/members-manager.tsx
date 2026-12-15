"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/toast";

export type MemberRow = {
  userId: string;
  email: string;
  name: string | null;
  role: "owner" | "admin" | "member";
  status: string;
};

export type InvitationRow = { id: string; email: string; role: string };

/**
 * Workspace membership management. The server page passes the initial
 * membership and invitation rows so the list is rendered in the first HTML
 * response; mutations refresh from the canonical, authorization-checked API.
 *
 * Role changes and member removal require the Workspace owner role; OWNER and
 * ADMIN may manage invitations. The UI mirrors those server rules instead of
 * showing controls that would always be refused.
 */
export function MembersManager({
  workspaceId,
  canManageInvitations,
  canManageRoles,
  currentUserId,
  initialMembers,
  initialInvitations
}: {
  workspaceId: string;
  canManageInvitations: boolean;
  canManageRoles: boolean;
  currentUserId: string;
  initialMembers: MemberRow[];
  initialInvitations: InvitationRow[];
}) {
  const t = useTranslations("settingsMembers");
  const [members, setMembers] = useState<MemberRow[]>(initialMembers);
  const [invitations, setInvitations] = useState<InvitationRow[]>(initialInvitations);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setMembers(initialMembers);
    setInvitations(initialInvitations);
  }, [initialMembers, initialInvitations]);

  const reload = useCallback(async () => {
    const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/members`, {
      cache: "no-store"
    });
    if (!response.ok) return;
    const data = (await response.json()) as { members: MemberRow[]; invitations: InvitationRow[] };
    setMembers(data.members);
    setInvitations(data.invitations);
  }, [workspaceId]);

  const changeRole = async (userId: string, role: "admin" | "member") => {
    setBusy(userId);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ role })
        }
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? t("roleChangeFailed"));
      }
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("roleChangeFailed"));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (userId: string) => {
    if (!window.confirm(t("removeConfirm"))) return;
    setBusy(userId);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? t("removeFailed"));
      }
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("removeFailed"));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (id: string) => {
    if (!window.confirm(t("revokeConfirm"))) return;
    setBusy(id);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? t("revokeFailed"));
      }
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("revokeFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="grid min-w-0 gap-4">
      <div className="rounded border border-border bg-white shadow-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="font-semibold">{t("membersHeading")}</h2>
        </div>
        <div className="divide-y divide-border">
          {members.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted">{t("noMembers")}</p>
          ) : null}
          {members.map((member) => (
            <div
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
              key={member.userId}
            >
              <span className="min-w-0 break-words">
                {member.name && member.name !== member.email ? (
                  <>
                    <span className="font-medium">{member.name}</span>
                    <span className="ms-2 break-all text-muted">{member.email}</span>
                  </>
                ) : (
                  <span className="font-medium break-all">{member.email}</span>
                )}
              </span>
              <span className="flex items-center gap-2">
                {member.role === "owner" ? (
                  <span className="text-xs font-semibold text-accent">{t("roleOwner")}</span>
                ) : canManageRoles ? (
                  <select
                    aria-label={t("roleSelectLabel")}
                    className="rounded border border-control px-2 py-1 text-xs"
                    disabled={busy === member.userId}
                    onChange={(event) =>
                      void changeRole(member.userId, event.target.value as "admin" | "member")
                    }
                    value={member.role}
                  >
                    <option value="admin">{t("roleAdmin")}</option>
                    <option value="member">{t("roleMember")}</option>
                  </select>
                ) : (
                  <span className="text-xs text-muted">
                    {member.role === "admin" ? t("roleAdmin") : t("roleMember")}
                  </span>
                )}
                {canManageRoles && member.role !== "owner" && member.userId !== currentUserId ? (
                  <button
                    className="rounded px-2 py-1 text-xs text-danger-deep transition-colors duration-150 hover:bg-danger-surface disabled:opacity-60"
                    disabled={busy === member.userId}
                    onClick={() => void remove(member.userId)}
                    type="button"
                  >
                    {busy === member.userId ? t("removing") : t("remove")}
                  </button>
                ) : null}
              </span>
            </div>
          ))}
        </div>
        {!canManageRoles ? (
          <p className="border-t border-border px-4 py-2 text-[11px] text-muted">
            {t("ownerOnlyHint")}
          </p>
        ) : null}
      </div>

      {invitations.length > 0 ? (
        <div className="rounded border border-border bg-white shadow-card">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-semibold">{t("invitationsHeading")}</h2>
          </div>
          <div className="divide-y divide-border">
            {invitations.map((invitation) => (
              <div
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                key={invitation.id}
              >
                <span className="min-w-0 break-all">
                  <span className="font-medium">{invitation.email}</span>
                  <span className="ms-2 text-xs text-muted">
                    {invitation.role === "admin" ? t("roleAdmin") : t("roleMember")}
                  </span>
                </span>
                {canManageInvitations ? (
                  <button
                    className="rounded px-2 py-1 text-xs text-danger-deep transition-colors duration-150 hover:bg-danger-surface disabled:opacity-60"
                    disabled={busy === invitation.id}
                    onClick={() => void revoke(invitation.id)}
                    type="button"
                  >
                    {busy === invitation.id ? t("revoking") : t("revoke")}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
