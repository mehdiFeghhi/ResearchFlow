"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/toast";

type Member = {
  userId: string;
  email: string;
  name: string | null;
  role: "owner" | "admin" | "member";
  status: string;
};
type Invitation = { id: string; email: string; role: string };

/** P1/D-01: role changes and member removal with server-enforced last-OWNER rule. */
export function MembersManager({
  workspaceId,
  canManage,
  currentUserId
}: {
  workspaceId: string;
  canManage: boolean;
  currentUserId: string;
}) {
  const t = useTranslations("settingsMembers");
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/members`);
    if (!response.ok) return;
    const data = (await response.json()) as { members: Member[]; invitations: Invitation[] };
    setMembers(data.members);
    setInvitations(data.invitations);
  }, [workspaceId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const changeRole = async (userId: string, role: "admin" | "member") => {
    setBusy(userId);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role })
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "failed");
      }
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "failed");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (userId: string) => {
    if (!window.confirm("Remove this member? Their annotations and comments will be kept.")) return;
    setBusy(userId);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "failed");
      }
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "failed");
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (id: string) => {
    setBusy(id);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      if (!response.ok) throw new Error("failed");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded border border-border bg-white p-4 shadow-card">
      <h2 className="text-base font-semibold">{t("membersHeading")}</h2>
      <ul className="mt-3 divide-y divide-border">
        {members.map((member) => (
          <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span className="min-w-0 truncate">
              <span className="font-medium">{member.name ?? member.email}</span>
              {member.name ? <span className="ml-2 text-muted">{member.email}</span> : null}
            </span>
            <span className="flex items-center gap-2">
              {member.role === "owner" ? (
                <span className="text-xs font-semibold text-accent">{t("roleOwner")}</span>
              ) : canManage ? (
                <select
                  aria-label={t("roleSelectLabel")}
                  value={member.role}
                  disabled={busy === member.userId}
                  onChange={(event) => void changeRole(member.userId, event.target.value as "admin" | "member")}
                  className="rounded border border-control px-2 py-1 text-xs"
                >
                  <option value="admin">{t("roleAdmin")}</option>
                  <option value="member">{t("roleMember")}</option>
                </select>
              ) : (
                <span className="text-xs text-muted">{member.role}</span>
              )}
              {canManage && member.role !== "owner" && member.userId !== currentUserId ? (
                <button
                  type="button"
                  disabled={busy === member.userId}
                  onClick={() => void remove(member.userId)}
                  className="rounded px-2 py-1 text-xs text-danger-deep transition-colors duration-150 hover:bg-danger-surface disabled:opacity-60"
                >
                  Remove
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {invitations.length > 0 ? (
        <>
          <h3 className="mt-5 text-sm font-semibold">{t("invitationsHeading")}</h3>
          <ul className="mt-2 divide-y divide-border">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 truncate">{invitation.email}</span>
                {canManage ? (
                  <button
                    type="button"
                    disabled={busy === invitation.id}
                    onClick={() => void revoke(invitation.id)}
                    className="rounded px-2 py-1 text-xs text-danger-deep transition-colors duration-150 hover:bg-danger-surface disabled:opacity-60"
                  >
                    Revoke
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
