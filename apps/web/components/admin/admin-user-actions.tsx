"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

export function AdminUserActions({
  userId,
  suspended,
  isSelf
}: {
  userId: string;
  suspended: boolean;
  isSelf: boolean;
}) {
  const t = useTranslations("admin");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [reason, setReason] = useState("");

  async function revokeSessions() {
    if (busy) return;
    if (!window.confirm(t("revokeSessionsConfirm"))) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/users/${userId}/sessions/revoke`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setMessage({ kind: "error", text: body?.error ?? t("actionFailed") });
        return;
      }
      setMessage({ kind: "ok", text: t("sessionsRevoked") });
    } catch {
      setMessage({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusy(false);
    }
  }

  async function update(nextSuspended: boolean) {
    if (busy) return;
    if (nextSuspended && !window.confirm(t("suspendConfirm"))) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ suspended: nextSuspended, ...(reason.trim() ? { reason: reason.trim() } : {}) })
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setMessage({ kind: "error", text: body?.error ?? t("actionFailed") });
        return;
      }
      setMessage({ kind: "ok", text: nextSuspended ? t("userSuspended") : t("userReactivated") });
      setReason("");
      router.refresh();
    } catch {
      setMessage({ kind: "error", text: t("actionFailed") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {!suspended ? (
        <label className="grid min-w-0 gap-1 text-xs">
          <span className="font-medium">{t("suspendReason")}</span>
          <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" maxLength={300} onChange={(event) => setReason(event.target.value)} placeholder={t("suspendReasonPlaceholder")} value={reason} />
        </label>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          className={suspended ? "rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast disabled:opacity-50" : "rounded border border-danger-border px-3 py-1.5 text-sm text-danger hover:bg-danger-surface disabled:opacity-50"}
          data-testid={suspended ? "admin-reactivate-user" : "admin-suspend-user"}
          disabled={busy || (isSelf && !suspended)}
          onClick={() => void update(!suspended)}
          type="button"
        >
          {busy ? t("working") : suspended ? t("reactivateUser") : t("suspendUser")}
        </button>
        <button
          className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:bg-raised hover:text-ink disabled:opacity-50"
          data-testid="admin-revoke-sessions"
          disabled={busy || isSelf}
          onClick={() => void revokeSessions()}
          title={isSelf ? t("selfActionUnavailable") : t("revokeSessionsHint")}
          type="button"
        >
          {t("revokeSessions")}
        </button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted">
        {isSelf ? t("selfActionUnavailable") : t("revokeSessionsHint")}
      </p>
      {message ? <p className={message.kind === "ok" ? "text-xs text-success" : "text-xs text-danger"} role="status">{message.text}</p> : null}
    </div>
  );
}
