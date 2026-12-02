"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";

export type ProjectOption = { id: string; name: string; archived: boolean };

/**
 * P2/T2-2 — file this paper into one project (or the library root). A paper
 * belongs to at most one project (ADR-004); the empty option unfiles it.
 */
export function ProjectPicker({
  workspaceId,
  paperId,
  currentProjectId,
  currentProject,
  options,
  enabled
}: {
  workspaceId: string;
  paperId: string;
  currentProjectId: string | null;
  currentProject: ProjectOption | null;
  options: ProjectOption[];
  enabled: boolean;
}) {
  const t = useTranslations("workspace");
  const router = useRouter();
  const [value, setValue] = useState(currentProjectId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const allOptions = [...options];
  if (currentProject && !allOptions.some((project) => project.id === currentProject.id)) {
    allOptions.unshift(currentProject);
  }

  async function change(next: string) {
    if (!enabled || saving) return;
    setValue(next);
    setSaving(true);
    setError(false);
    try {
      const response = await fetch(`/api/w/${workspaceId}/papers/${paperId}/project`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: next === "" ? null : next })
      });
      if (!response.ok) throw new Error("failed");
      router.refresh();
    } catch {
      setValue(currentProjectId ?? "");
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  // The route workspace lives in the URL; the paper's own server payload is
  // authoritative, but passing it explicitly keeps this component independent
  // of a global workspace cookie.
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="flex items-center gap-1.5">
        <span className="text-muted">{t("projectLabel")}</span>
        <select
          className="max-w-56 rounded-md border border-border bg-white px-2 py-1 text-sm disabled:opacity-60"
          value={value}
          disabled={!enabled || saving}
          onChange={(event) => void change(event.target.value)}
          aria-label={t("projectLabel")}
        >
          <option value="">{t("projectRoot")}</option>
          {allOptions.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
              {project.archived ? ` (${t("projectArchivedSuffix")})` : ""}
            </option>
          ))}
        </select>
      </label>
      {saving ? <span className="text-xs text-muted">{t("projectSaving")}</span> : null}
      {error ? (
        <span role="alert" className="text-xs text-red-600">
          {t("projectSaveFailed")}
        </span>
      ) : null}
      <Link className="text-xs text-accent hover:underline" href="/projects">
        {t("manageProjects")}
      </Link>
    </div>
  );
}
