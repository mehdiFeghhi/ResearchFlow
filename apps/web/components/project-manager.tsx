"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { canManageProjects, type WorkspaceRole } from "@paper-viewer/core/permissions";
import { ConfirmDialog } from "./confirm-dialog";

export type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  sortOrder: number;
  paperCount: number;
};

/**
 * P2/T2-2 — small project CRUD surface. Project access is workspace
 * membership (ADR-005); only OWNER/ADMIN see the management actions and the
 * API enforces the same rule. Deletion is restricted to empty projects; a
 * project with papers is archived instead so filings are never lost silently.
 */
export function ProjectManager({
  workspaceId,
  role,
  writable,
  initialProjects
}: {
  workspaceId: string;
  role: WorkspaceRole;
  writable: boolean;
  initialProjects: ProjectRow[];
}) {
  const t = useTranslations("projects");
  const router = useRouter();
  const canManage = canManageProjects(role);
  const [projects, setProjects] = useState<ProjectRow[]>(initialProjects);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);

  async function call(url: string, init: RequestInit): Promise<unknown | null> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, init);
      const body = (await response.json().catch(() => ({}))) as {
        project?: ProjectRow;
        error?: string;
      };
      if (!response.ok) {
        setError(body.error ?? t("saveFailed"));
        return null;
      }
      router.refresh();
      return body;
    } catch {
      setError(t("saveFailed"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || name.trim() === "") return;
    const body = (await call(`/api/w/${workspaceId}/projects`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        description: description.trim() === "" ? null : description
      })
    })) as { project?: ProjectRow } | null;
    if (!body?.project) return;
    setProjects((current) => [...current, body.project!]);
    setName("");
    setDescription("");
  }

  async function saveEdit(project: ProjectRow) {
    if (busy || editName.trim() === "") return;
    const body = (await call(`/api/w/${workspaceId}/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName,
        description: editDescription.trim() === "" ? null : editDescription
      })
    })) as { project?: ProjectRow } | null;
    if (!body?.project) return;
    setProjects((current) =>
      current.map((row) => (row.id === project.id ? body.project! : row))
    );
    setEditingId(null);
  }

  async function setArchived(project: ProjectRow, archived: boolean) {
    if (busy) return;
    const body = (await call(`/api/w/${workspaceId}/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived })
    })) as { project?: ProjectRow } | null;
    if (!body?.project) return;
    setProjects((current) =>
      current.map((row) => (row.id === project.id ? body.project! : row))
    );
  }

  async function remove(project: ProjectRow) {
    if (busy) return;
    const body = await call(`/api/w/${workspaceId}/projects/${project.id}`, {
      method: "DELETE"
    });
    if (body === null) return;
    setProjects((current) => current.filter((row) => row.id !== project.id));
    setDeleteTarget(null);
  }

  return (
    <div className="space-y-4">
      {!writable ? (
        <p role="status" className="rounded border border-border bg-white px-3 py-2 text-sm text-muted">
          {t("archivedWorkspace")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded border border-border bg-white px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {canManage && writable ? (
        <form
          className="rounded border border-border bg-white p-4 shadow-card"
          onSubmit={(event) => void create(event)}
        >
          <h2 className="text-sm font-semibold">{t("createHeading")}</h2>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
              {t("nameLabel")}
              <input
                className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={1_000}
                required
              />
            </label>
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
              {t("descriptionLabel")}
              <input
                className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={2_000}
              />
            </label>
            <button
              className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
              type="submit"
              disabled={busy || name.trim() === ""}
            >
              {t("createAction")}
            </button>
          </div>
        </form>
      ) : null}

      <div className="divide-y divide-border rounded border border-border bg-white shadow-card">
        {projects.length === 0 ? (
          <p className="px-4 py-8 text-sm text-muted">{t("empty")}</p>
        ) : (
          projects.map((project) => (
            <div key={project.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
              {editingId === project.id ? (
                <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
                  <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
                    {t("nameLabel")}
                    <input
                      className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                      maxLength={1_000}
                    />
                  </label>
                  <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
                    {t("descriptionLabel")}
                    <input
                      className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                      value={editDescription}
                      onChange={(event) => setEditDescription(event.target.value)}
                      maxLength={2_000}
                    />
                  </label>
                  <button
                    className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
                    type="button"
                    disabled={busy || editName.trim() === ""}
                    onClick={() => void saveEdit(project)}
                  >
                    {t("saveAction")}
                  </button>
                  <button
                    className="rounded border border-border px-3 py-1.5 text-sm"
                    type="button"
                    disabled={busy}
                    onClick={() => setEditingId(null)}
                  >
                    {t("cancelAction")}
                  </button>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      className="font-medium text-accent hover:underline"
                      href={`/library?project=${encodeURIComponent(project.id)}`}
                    >
                      {project.name}
                    </Link>
                    {project.archived ? (
                      <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                        {t("archivedBadge")}
                      </span>
                    ) : null}
                    <span className="text-xs text-muted">
                      {t("paperCount", { count: project.paperCount })}
                    </span>
                  </div>
                  {project.description ? (
                    <p className="mt-1 text-sm text-muted">{project.description}</p>
                  ) : null}
                </div>
              )}

              {canManage && writable && editingId !== project.id ? (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    className="rounded border border-border px-2 py-1 text-xs text-muted hover:text-ink"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setEditingId(project.id);
                      setEditName(project.name);
                      setEditDescription(project.description ?? "");
                    }}
                  >
                    {t("editAction")}
                  </button>
                  <button
                    className="rounded border border-border px-2 py-1 text-xs text-muted hover:text-ink"
                    type="button"
                    disabled={busy}
                    onClick={() => void setArchived(project, !project.archived)}
                  >
                    {project.archived ? t("restoreAction") : t("archiveAction")}
                  </button>
                  {project.paperCount === 0 ? (
                    <button
                      className="rounded border border-border px-2 py-1 text-xs text-danger hover:border-danger-border"
                      type="button"
                      disabled={busy}
                      onClick={() => setDeleteTarget(project)}
                    >
                      {t("deleteAction")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        message={t("deleteConfirm", { name: deleteTarget?.name ?? "" })}
        confirmLabel={t("deleteAction")}
        busy={busy}
        onConfirm={() => {
          if (deleteTarget) void remove(deleteTarget);
        }}
        onCancel={() => {
          if (!busy) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
