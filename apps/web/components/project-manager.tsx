"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { canManageProjects, type WorkspaceRole } from "@paper-viewer/core/permissions";
import type { ProjectListPage, ProjectListRowDto } from "@/lib/projects";
import { emitProjectChanged } from "@/lib/project-events";
import { ConfirmDialog } from "./confirm-dialog";

/**
 * Project Manager V1 — Workspace-authoritative Project list.
 *
 * The list is bounded/cursor-paginated, search is server-side, and every
 * mutation goes through the canonical Project route. A Project Lead is shown as
 * a responsibility; only OWNER/ADMIN see management actions and the API
 * re-checks every action.
 */
export function ProjectManager({
  workspaceId,
  role,
  writable,
  initialPage
}: {
  workspaceId: string;
  role: WorkspaceRole;
  writable: boolean;
  initialPage: ProjectListPage;
}) {
  const t = useTranslations("projects");
  const router = useRouter();
  const canManage = canManageProjects(role);

  const [page, setPage] = useState<ProjectListPage>(initialPage);
  const [query, setQuery] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectListRowDto | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(
    reset: boolean,
    cursor?: string,
    overrides?: { q?: string; includeArchived?: boolean }
  ) {
    if (reset) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    setError(null);
    try {
      const effectiveQuery = overrides?.q ?? query;
      const effectiveArchived = overrides?.includeArchived ?? includeArchived;
      const params = new URLSearchParams({ limit: "25" });
      if (effectiveQuery) params.set("q", effectiveQuery);
      if (effectiveArchived) params.set("includeArchived", "true");
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/projects?${params.toString()}`
      );
      if (!response.ok) throw new Error("list failed");
      const next = (await response.json()) as ProjectListPage;
      setPage((current) =>
        reset
          ? next
          : {
              ...next,
              projects: [...current.projects, ...next.projects]
            }
      );
    } catch {
      setError(t("loadFailed"));
    } finally {
      if (reset) setLoading(false);
      else setLoadingMore(false);
    }
  }

  async function mutate(path: string, init: RequestInit): Promise<{ project?: ProjectListRowDto } | null> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/projects${path}`, init);
      const body = (await response.json().catch(() => ({}))) as {
        project?: ProjectListRowDto;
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
    const body = await mutate("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        description: description.trim() === "" ? null : description
      })
    });
    if (!body?.project) return;
    setPage((current) => ({ ...current, projects: [...current.projects, body.project!] }));
    emitProjectChanged({ workspaceId, projectId: body.project.id });
    setName("");
    setDescription("");
  }

  async function saveEdit(project: ProjectListRowDto) {
    if (busy || editName.trim() === "") return;
    const body = await mutate(`/${encodeURIComponent(project.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName,
        description: editDescription.trim() === "" ? null : editDescription
      })
    });
    if (!body?.project) return;
    setPage((current) => ({
      ...current,
      projects: current.projects.map((row) => (row.id === project.id ? body.project! : row))
    }));
    emitProjectChanged({ workspaceId, projectId: project.id });
    setEditingId(null);
  }

  async function setArchived(project: ProjectListRowDto, archived: boolean) {
    if (busy) return;
    const body = await mutate(`/${encodeURIComponent(project.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived })
    });
    if (!body?.project) return;
    setPage((current) => {
      // The default list is the active list. Archiving a Project must remove
      // the row immediately; mutating it in place would leave an archived card
      // visible until a reload. When archived Projects are explicitly included,
      // keep the row and let the canonical response update its badge/lead data.
      if (!includeArchived && body.project!.archived) {
        return {
          ...current,
          projects: current.projects.filter((row) => row.id !== project.id)
        };
      }
      return {
        ...current,
        projects: current.projects.map((row) => (row.id === project.id ? body.project! : row))
      };
    });
    emitProjectChanged({ workspaceId, projectId: project.id });
  }

  async function remove(project: ProjectListRowDto) {
    if (busy) return;
    const result = await mutate(`/${encodeURIComponent(project.id)}`, { method: "DELETE" });
    if (result === null) return;
    setPage((current) => ({
      ...current,
      projects: current.projects.filter((row) => row.id !== project.id)
    }));
    emitProjectChanged({ workspaceId, projectId: project.id });
    setDeleteTarget(null);
  }

  function leadLabel(project: ProjectListRowDto): string {
    if (!project.lead) return t("leadUnassigned");
    return project.lead.state === "FORMER"
      ? t("leadFormer", { name: project.lead.name })
      : project.lead.name;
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
            <label className="flex min-w-0 flex-1 basis-full flex-col gap-1 text-xs text-muted sm:min-w-48 sm:basis-auto">
              {t("nameLabel")}
              <input
                className="w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={1_000}
                required
              />
            </label>
            <label className="flex min-w-0 flex-1 basis-full flex-col gap-1 text-xs text-muted sm:min-w-48 sm:basis-auto">
              {t("descriptionLabel")}
              <input
                className="w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={2_000}
              />
            </label>
            <button
              className="shrink-0 rounded bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
              type="submit"
              disabled={busy || name.trim() === ""}
            >
              {t("createAction")}
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-wrap items-end gap-2 rounded border border-border bg-white p-3 shadow-card">
        <form
          className="flex min-w-0 flex-1 basis-full items-end gap-2 sm:basis-auto"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(searchDraft.trim());
            void load(true, undefined, { q: searchDraft.trim() });
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted">
            {t("searchLabel")}
            <input
              className="w-full rounded border border-border px-2 py-1.5 text-sm text-ink"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              maxLength={200}
            />
          </label>
          <button className="shrink-0 rounded border border-border px-3 py-1.5 text-sm" type="submit">
            {t("searchAction")}
          </button>
        </form>
        <label className="flex items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => {
              const value = event.target.checked;
              setIncludeArchived(value);
              setQuery(searchDraft.trim());
              void load(true, undefined, {
                includeArchived: value,
                q: searchDraft.trim()
              });
            }}
          />
          {t("includeArchived")}
        </label>
      </div>

      <div className="overflow-x-auto rounded border border-border bg-white shadow-card">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-border bg-surface text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnProject")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnLead")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnStatus")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnTasks")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnPapers")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnUpdated")}</th>
              <th className="px-3 py-2 font-medium" scope="col">{t("columnActions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td className="px-3 py-6 text-muted" colSpan={7} role="status">
                  {t("loading")}
                </td>
              </tr>
            ) : page.projects.length === 0 ? (
              <tr>
                <td className="px-3 py-6 text-muted" colSpan={7}>
                  {query ? (
                    <span className="flex flex-wrap items-center gap-2">
                      {t("emptySearch")}
                      <button
                        type="button"
                        className="text-accent underline underline-offset-2"
                        onClick={() => {
                          setSearchDraft("");
                          setQuery("");
                          void load(true, undefined, { q: "" });
                        }}
                      >
                        {t("clearSearch")}
                      </button>
                    </span>
                  ) : (
                    t("empty")
                  )}
                </td>
              </tr>
            ) : (
              page.projects.map((project) => (
                <tr key={project.id} className="align-top">
                  <td className="px-3 py-2">
                    {editingId === project.id ? (
                      <div className="flex min-w-56 flex-col gap-1">
                        <input
                          aria-label={t("nameLabel")}
                          className="rounded border border-border px-2 py-1 text-sm text-ink"
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          maxLength={1_000}
                        />
                        <input
                          aria-label={t("descriptionLabel")}
                          className="rounded border border-border px-2 py-1 text-sm text-ink"
                          value={editDescription}
                          onChange={(event) => setEditDescription(event.target.value)}
                          maxLength={2_000}
                        />
                        <div className="flex gap-1">
                          <button
                            className="rounded bg-accent px-2 py-1 text-xs text-white disabled:opacity-50"
                            type="button"
                            disabled={busy || editName.trim() === ""}
                            onClick={() => void saveEdit(project)}
                          >
                            {t("saveAction")}
                          </button>
                          <button
                            className="rounded border border-border px-2 py-1 text-xs"
                            type="button"
                            onClick={() => setEditingId(null)}
                          >
                            {t("cancelAction")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Link
                          className="font-medium text-accent hover:underline"
                          href={`/w/${workspaceId}/projects/${project.id}`}
                        >
                          {project.name}
                        </Link>
                        {project.description ? (
                          <p className="mt-1 max-w-md text-xs text-muted">{project.description}</p>
                        ) : null}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    <span className={project.lead?.state === "FORMER" ? "text-muted" : ""}>
                      {leadLabel(project)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                      {project.archived ? t("archivedBadge") : t("activeBadge")}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">
                    {t("taskSummary", {
                      active: project.taskCounts.active,
                      total: project.taskCounts.total
                    })}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">{project.paperCount}</td>
                  <td className="px-3 py-2 text-xs text-muted">
                    {project.updatedAt.slice(0, 10)}
                  </td>
                  <td className="px-3 py-2">
                    {canManage && writable && editingId !== project.id ? (
                      <div className="flex flex-wrap items-center gap-1">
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
                        {project.canDelete ? (
                          <button
                            className="rounded border border-border px-2 py-1 text-xs text-danger"
                            type="button"
                            disabled={busy}
                            onClick={() => setDeleteTarget(project)}
                          >
                            {t("deleteAction")}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {page.nextCursor ? (
        <button
          className="rounded border border-border bg-white px-3 py-1.5 text-sm disabled:opacity-50"
          type="button"
          disabled={loadingMore}
          onClick={() => void load(false, page.nextCursor ?? undefined)}
        >
          {loadingMore ? t("loading") : t("loadMore")}
        </button>
      ) : null}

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
