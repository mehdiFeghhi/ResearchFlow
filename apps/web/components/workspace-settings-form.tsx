"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

export function WorkspaceSettingsForm({
  workspaceId,
  initialName,
  status,
  role
}: {
  workspaceId: string;
  initialName: string;
  status: "ACTIVE" | "ARCHIVED";
  role: "owner" | "admin" | "member";
}) {
  const t = useTranslations("workspaceSettings");
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [savedName, setSavedName] = useState(initialName);
  const [currentStatus, setCurrentStatus] = useState(status);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const isOwner = role === "owner";
  const archived = currentStatus === "ARCHIVED";

  async function call(method: string, body: unknown, busyKey: string) {
    setBusy(busyKey);
    setMessage(null);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; workspace?: { name: string; status: "ACTIVE" | "ARCHIVED" } }
        | null;
      return { ok: response.ok, data };
    } catch {
      return { ok: false, data: null };
    } finally {
      setBusy(null);
    }
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner || busy) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed === savedName) return;
    const result = await call("PATCH", { name: trimmed }, "rename");
    if (!result.ok || !result.data?.workspace) {
      setMessage({ kind: "error", text: result.data?.error ?? t("renameFailed") });
      return;
    }
    setName(result.data.workspace.name);
    setSavedName(result.data.workspace.name);
    setMessage({ kind: "ok", text: t("renameSaved") });
    router.refresh();
  }

  async function changeStatus(next: "ACTIVE" | "ARCHIVED") {
    if (!isOwner || busy) return;
    const prompt = next === "ARCHIVED" ? t("archiveConfirm") : t("restoreConfirm");
    if (!window.confirm(prompt)) return;
    const result = await call("PATCH", { status: next }, "status");
    if (!result.ok || !result.data?.workspace) {
      setMessage({ kind: "error", text: result.data?.error ?? t("archiveFailed") });
      return;
    }
    setCurrentStatus(result.data.workspace.status);
    setMessage(null);
    router.refresh();
  }

  async function removeWorkspace() {
    if (!isOwner || busy) return;
    if (confirmation !== savedName) {
      setMessage({ kind: "error", text: t("deleteFailed") });
      return;
    }
    if (!window.confirm(t("deleteConfirm"))) return;
    const result = await call("DELETE", { confirmation }, "delete");
    if (!result.ok) {
      setMessage({ kind: "error", text: result.data?.error ?? t("deleteFailed") });
      return;
    }
    router.push("/today");
    router.refresh();
  }

  return (
    <div className="max-w-3xl space-y-5" data-testid="workspace-settings">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className="rounded border border-border px-3 py-1.5 text-xs text-muted hover:text-ink"
            href={`/w/${workspaceId}/journey`}
          >
            {t("backToWorkspace")}
          </Link>
          {isOwner && !archived ? (
            <Link
              className="rounded border border-border px-3 py-1.5 text-xs text-muted hover:text-ink"
              href="/settings/members"
            >
              {t("membersLink")}
            </Link>
          ) : null}
        </div>
      </header>

      {archived ? (
        <p className="rounded-lg border border-warning-border bg-warning-surface px-3 py-2 text-sm text-warning">
          {t("archivedNotice")}
        </p>
      ) : null}

      <section className="rounded-xl border border-border bg-white p-4 shadow-card">
        <h2 className="text-base font-semibold">{t("overviewTitle")}</h2>
        <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted">{t("nameLabel")}</dt>
            <dd className="mt-0.5 font-medium">{savedName}</dd>
          </div>
          <div>
            <dt className="text-muted">{t("statusLabel")}</dt>
            <dd className="mt-0.5 font-medium">
              {archived ? t("statusArchived") : t("statusActive")}
            </dd>
          </div>
          <div>
            <dt className="text-muted">{t("roleLabel")}</dt>
            <dd className="mt-0.5 font-medium">
              {role === "owner"
                ? t("roleOwner")
                : role === "admin"
                  ? t("roleAdmin")
                  : t("roleMember")}
            </dd>
          </div>
        </dl>
      </section>

      {isOwner ? (
        <>
          <section className="rounded-xl border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("renameTitle")}</h2>
            <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => void rename(event)}>
              <label className="grid min-w-0 flex-1 gap-1 text-xs">
                <span className="font-medium">{t("nameLabel")}</span>
                <input
                  className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm"
                  data-testid="workspace-name-input"
                  disabled={archived || Boolean(busy)}
                  maxLength={200}
                  onChange={(event) => setName(event.target.value)}
                  value={name}
                />
              </label>
              <button
                className="rounded bg-accent px-3 py-2 text-sm font-medium text-accent-contrast disabled:opacity-50"
                data-testid="workspace-rename-submit"
                disabled={archived || Boolean(busy) || !name.trim() || name.trim() === savedName}
                type="submit"
              >
                {busy === "rename" ? t("renaming") : t("renameAction")}
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold">{t("lifecycleTitle")}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{t("lifecycleHint")}</p>
            <div className="mt-3">
              <button
                className="rounded border border-border px-3 py-1.5 text-sm text-muted hover:bg-raised hover:text-ink disabled:opacity-50"
                data-testid={archived ? "workspace-restore" : "workspace-archive"}
                disabled={Boolean(busy)}
                onClick={() => void changeStatus(archived ? "ACTIVE" : "ARCHIVED")}
                type="button"
              >
                {archived ? t("restoreAction") : t("archiveAction")}
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-danger-border/60 bg-white p-4 shadow-card">
            <h2 className="text-base font-semibold text-danger">{t("deleteTitle")}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{t("deleteHint")}</p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-1 text-xs">
                <span className="font-medium">{t("deleteConfirmationLabel", { name: savedName })}</span>
                <input
                  className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm"
                  data-testid="workspace-delete-confirmation"
                  disabled={Boolean(busy)}
                  onChange={(event) => setConfirmation(event.target.value)}
                  value={confirmation}
                />
              </label>
              <button
                className="rounded border border-danger-border px-3 py-2 text-sm text-danger hover:bg-danger-surface disabled:opacity-50"
                data-testid="workspace-delete-submit"
                disabled={Boolean(busy) || confirmation !== savedName}
                onClick={() => void removeWorkspace()}
                type="button"
              >
                {t("deleteAction")}
              </button>
            </div>
          </section>
        </>
      ) : (
        <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">
          {t("ownerOnly")}
        </p>
      )}

      {message ? (
        <p
          className={message.kind === "ok" ? "text-sm text-success" : "text-sm text-danger"}
          role={message.kind === "error" ? "alert" : "status"}
          data-testid="workspace-settings-message"
        >
          {message.text}
        </p>
      ) : null}

      {!archived ? (
        <p className="text-xs text-muted">
          <Link className="text-accent hover:underline" href="/settings/general">
            {t("generalLink")}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
