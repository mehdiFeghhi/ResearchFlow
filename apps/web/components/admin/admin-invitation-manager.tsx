"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AdminTableScroll } from "@/components/admin/admin-table-scroll";
import { useState } from "react";

type InvitationRow = {
  id: string;
  email: string;
  role: string;
  workspaceName: string;
  state: string;
  expiresAtLabel: string;
  delivery: { status: string; provider: string } | null;
};

export function AdminInvitationManager({
  workspaces,
  invitations
}: {
  workspaces: Array<{ id: string; name: string; status: string }>;
  invitations: InvitationRow[];
}) {
  const t = useTranslations("admin");
  const router = useRouter();
  const activeWorkspaces = workspaces.filter((workspace) => workspace.status === "ACTIVE");
  const [workspaceId, setWorkspaceId] = useState(activeWorkspaces[0]?.id ?? "");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function create() {
    if (busy) return;
    setBusy("create");
    setMessage(null);
    try {
      const response = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workspaceId, email: email.trim(), role })
      });
      const body = (await response.json().catch(() => null)) as { error?: string; invitation?: { deliveryStatus: string } } | null;
      if (!response.ok) {
        setMessage({ kind: "error", text: body?.error ?? t("actionFailed") });
        return;
      }
      setMessage({ kind: "ok", text: t("invitationCreated", { status: body?.invitation?.deliveryStatus ?? "PENDING" }) });
      setEmail("");
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusy(null);
    }
  }

  async function resend(id: string) {
    if (busy) return;
    if (!window.confirm(t("resendInvitationConfirm"))) return;
    setBusy(`resend:${id}`);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/invitations/${id}/resend`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as
        | { error?: string; invitation?: { deliveryStatus: string } }
        | null;
      if (!response.ok) {
        setMessage({ kind: "error", text: body?.error ?? t("actionFailed") });
        return;
      }
      setMessage({
        kind: "ok",
        text: t("invitationResent", { status: body?.invitation?.deliveryStatus ?? "PENDING" })
      });
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusy(null);
    }
  }

  async function revoke(id: string) {
    if (busy) return;
    if (!window.confirm(t("revokeInvitationConfirm"))) return;
    setBusy(`revoke:${id}`);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/invitations/${id}`, { method: "DELETE" });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setMessage({ kind: "error", text: body?.error ?? t("actionFailed") });
        return;
      }
      setMessage({ kind: "ok", text: t("invitationRevoked") });
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("createInvitationTitle")}</h2>
        <p className="mt-1 text-xs text-muted">{t("createInvitationHint")}</p>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-4">
          <label className="grid min-w-0 gap-1 text-xs sm:col-span-2">
            <span className="font-medium">{t("workspace")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setWorkspaceId(event.target.value)} value={workspaceId}>
              {activeWorkspaces.length === 0 ? <option value="">{t("noActiveWorkspaces")}</option> : null}
              {activeWorkspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("email")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setEmail(event.target.value)} placeholder="name@example.com" type="email" value={email} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("role")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setRole(event.target.value as "admin" | "member")} value={role}>
              <option value="member">{t("inviteRoleMember")}</option>
              <option value="admin">{t("inviteRoleAdmin")}</option>
            </select>
          </label>
        </div>
        <button className="mt-3 rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast disabled:opacity-50" data-testid="admin-create-invitation" disabled={Boolean(busy) || !workspaceId || !email.trim()} onClick={() => void create()} type="button">
          {busy === "create" ? t("working") : t("createInvitation")}
        </button>
        {message ? <p className={message.kind === "ok" ? "mt-3 text-xs text-success" : "mt-3 text-xs text-danger"} role="status">{message.text}</p> : null}
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        {invitations.length === 0 ? <p className="text-sm text-muted">{t("noInvitations")}</p> : (
          <AdminTableScroll label={t("invitationsTitle")} className="">
            <table aria-label={t("invitationsTitle")} className="min-w-full text-start text-xs" data-testid="admin-invitations-table">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("email")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("workspace")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("role")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("status")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("delivery")}</th>
                  <th scope="col" className="py-2 pe-3 text-start font-medium">{t("expires")}</th>
                  <th scope="col" className="py-2 text-end font-medium">{t("actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invitations.map((invitation) => (
                  <tr key={invitation.id}>
                    <td className="py-2 pe-3 font-medium" dir="ltr">{invitation.email}</td>
                    <td className="py-2 pe-3">{invitation.workspaceName}</td>
                    <td className="py-2 pe-3">{invitation.role === "admin" ? t("inviteRoleAdmin") : t("inviteRoleMember")}</td>
                    <td className="py-2 pe-3">{t(`state_${invitation.state}` as "state_pending")}</td>
                    <td className="py-2 pe-3">{invitation.delivery ? `${invitation.delivery.status} (${invitation.delivery.provider})` : "—"}</td>
                    <td className="whitespace-nowrap py-2 pe-3">{invitation.expiresAtLabel}</td>
                    <td className="py-2 text-end">
                      {invitation.state === "pending" || invitation.state === "expired" ? (
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          <button
                            className="rounded border border-border px-2 py-1 text-[11px] text-muted hover:bg-raised hover:text-ink disabled:opacity-50"
                            data-testid="admin-resend-invitation"
                            disabled={Boolean(busy)}
                            onClick={() => void resend(invitation.id)}
                            type="button"
                          >
                            {busy === `resend:${invitation.id}` ? t("resending") : t("resend")}
                          </button>
                          {invitation.state === "pending" ? (
                            <button className="rounded border border-danger-border px-2 py-1 text-[11px] text-danger hover:bg-danger-surface disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void revoke(invitation.id)} type="button">{t("revoke")}</button>
                          ) : null}
                        </span>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableScroll>
        )}
      </section>
    </div>
  );
}
