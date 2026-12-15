"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

type InvitationRow = {
  id: string;
  email: string;
  role: string;
  workspaceName: string;
  state: string;
  createdAt: string;
  expiresAt: string;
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function create() {
    if (busy) return;
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (busy) return;
    if (!window.confirm(t("revokeInvitationConfirm"))) return;
    setBusy(true);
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
      setBusy(false);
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
              <option value="member">member</option>
              <option value="admin">admin</option>
            </select>
          </label>
        </div>
        <button className="mt-3 rounded bg-accent px-3 py-1.5 text-sm font-medium text-[#04121a] disabled:opacity-50" data-testid="admin-create-invitation" disabled={busy || !workspaceId || !email.trim()} onClick={() => void create()} type="button">
          {busy ? t("working") : t("createInvitation")}
        </button>
        {message ? <p className={message.kind === "ok" ? "mt-3 text-xs text-success" : "mt-3 text-xs text-danger"} role="status">{message.text}</p> : null}
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-white p-4 shadow-card">
        {invitations.length === 0 ? <p className="text-sm text-muted">{t("noInvitations")}</p> : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-start text-xs" data-testid="admin-invitations-table">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="py-2 pe-3 text-start font-medium">{t("email")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("workspace")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("role")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("status")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("delivery")}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t("expires")}</th>
                  <th className="py-2 text-end font-medium">{t("actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invitations.map((invitation) => (
                  <tr key={invitation.id}>
                    <td className="py-2 pe-3 font-medium" dir="ltr">{invitation.email}</td>
                    <td className="py-2 pe-3">{invitation.workspaceName}</td>
                    <td className="py-2 pe-3">{invitation.role}</td>
                    <td className="py-2 pe-3">{t(`state_${invitation.state}` as "state_pending")}</td>
                    <td className="py-2 pe-3">{invitation.delivery ? `${invitation.delivery.status} (${invitation.delivery.provider})` : "—"}</td>
                    <td className="whitespace-nowrap py-2 pe-3">{new Date(invitation.expiresAt).toLocaleDateString()}</td>
                    <td className="py-2 text-end">
                      {invitation.state === "pending" ? (
                        <button className="rounded border border-danger-border px-2 py-1 text-[11px] text-danger hover:bg-danger-surface disabled:opacity-50" disabled={busy} onClick={() => void revoke(invitation.id)} type="button">{t("revoke")}</button>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
