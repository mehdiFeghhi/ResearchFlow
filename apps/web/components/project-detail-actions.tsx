"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ProjectOverviewDto } from "@/lib/projects";
import { emitProjectChanged } from "@/lib/project-events";
import { ConfirmDialog } from "./confirm-dialog";

export type ProjectLeadCandidate = {
  membershipId: string;
  userId: string;
  name: string;
  role: string;
};

/**
 * Project Manager V1 — OWNER/ADMIN Project management and Project Lead control.
 *
 * The server remains authoritative: this component only offers actions the
 * caller is allowed to attempt, and every mutation re-checks role, Workspace,
 * archive state and membership status.
 */
export function ProjectDetailActions({
  workspaceId,
  project,
  canManage,
  canAssignLead,
  writable,
  members
}: {
  workspaceId: string;
  project: ProjectOverviewDto;
  canManage: boolean;
  canAssignLead: boolean;
  writable: boolean;
  members: ProjectLeadCandidate[];
}) {
  const t = useTranslations("projects");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [lead, setLead] = useState(project.lead?.membershipId ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const archived = project.archived;

  async function call(body: unknown, method = "PATCH"): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(project.id)}`,
        {
          method,
          headers: { "Content-Type": "application/json" },
          ...(method === "DELETE" ? {} : { body: JSON.stringify(body) })
        }
      );
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error ?? t("saveFailed"));
        return false;
      }
      // The server has committed the mutation (and any Activity event). Let
      // the separately mounted Project Activity island re-read the feed. No
      // optimistic entry is created here.
      emitProjectChanged({ workspaceId, projectId: project.id });
      router.refresh();
      return true;
    } catch {
      setError(t("saveFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveMetadata() {
    if (name.trim() === "") return;
    if (await call({ name, description: description.trim() === "" ? null : description })) {
      setEditing(false);
    }
  }

  async function changeLead(value: string) {
    setLead(value);
    await call({ leadMembershipId: value === "" ? null : value });
  }

  async function remove() {
    if (await call(null, "DELETE")) setConfirmDelete(false);
  }

  const leadOptions = [...members];
  if (project.lead && !leadOptions.some((member) => member.membershipId === project.lead!.membershipId)) {
    leadOptions.unshift({
      membershipId: project.lead.membershipId ?? "",
      userId: project.lead.userId ?? "",
      name: project.lead.name,
      role: ""
    });
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded border border-border bg-white px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <section className="space-y-2 rounded border border-border bg-white p-3 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">{t("leadHeading")}</h2>
          {project.lead?.state === "FORMER" ? (
            <span className="text-[11px] text-muted">{t("leadFormerHint")}</span>
          ) : null}
        </div>
        <p className="text-sm text-ink">
          {project.lead
            ? project.lead.state === "FORMER"
              ? t("leadFormer", { name: project.lead.name })
              : project.lead.name
            : t("leadUnassigned")}
        </p>
        {canAssignLead && writable && !archived ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("leadSelectLabel")}
            <select
              className="max-w-sm rounded border border-border bg-white px-2 py-1.5 text-sm text-ink disabled:opacity-60"
              value={lead}
              disabled={busy}
              onChange={(event) => void changeLead(event.target.value)}
            >
              <option value="">{t("leadUnassigned")}</option>
              {leadOptions
                .filter((member) => member.membershipId !== "")
                .map((member) => (
                  <option key={member.membershipId} value={member.membershipId}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <p className="text-[11px] text-muted">{t("leadBoundaryHint")}</p>
      </section>

      {canManage && writable ? (
        <section className="space-y-2 rounded border border-border bg-white p-3 shadow-card">
          <h2 className="text-sm font-semibold text-ink">{t("managementHeading")}</h2>
          {editing ? (
            <div className="space-y-2">
              <label className="flex flex-col gap-1 text-xs text-muted">
                {t("nameLabel")}
                <input
                  className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={1_000}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                {t("descriptionLabel")}
                <input
                  className="rounded border border-border px-2 py-1.5 text-sm text-ink"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={2_000}
                />
              </label>
              <div className="flex gap-2">
                <button
                  className="rounded bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
                  type="button"
                  disabled={busy || name.trim() === ""}
                  onClick={() => void saveMetadata()}
                >
                  {t("saveAction")}
                </button>
                <button
                  className="rounded border border-border px-3 py-1.5 text-sm"
                  type="button"
                  onClick={() => setEditing(false)}
                >
                  {t("cancelAction")}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded border border-border px-3 py-1.5 text-sm"
                type="button"
                disabled={busy}
                onClick={() => setEditing(true)}
              >
                {t("editAction")}
              </button>
              <button
                className="rounded border border-border px-3 py-1.5 text-sm"
                type="button"
                disabled={busy}
                onClick={() => void call({ archived: !archived })}
              >
                {archived ? t("restoreAction") : t("archiveAction")}
              </button>
              {project.permissions.canDelete ? (
                <button
                  className="rounded border border-border px-3 py-1.5 text-sm text-danger"
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  {t("deleteAction")}
                </button>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        message={t("deleteConfirm", { name: project.name })}
        confirmLabel={t("deleteAction")}
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => {
          if (!busy) setConfirmDelete(false);
        }}
      />
    </div>
  );
}
