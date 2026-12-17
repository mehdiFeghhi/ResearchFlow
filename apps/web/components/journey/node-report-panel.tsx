"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  NODE_REPORT_SECTION_MAX,
  nodeReportTemplate,
  reportCompletion,
  type NodeReportSectionKey,
  type NodeReportSections
} from "@paper-viewer/core/node-reports";
import type { JourneyEntityTypeValue } from "@paper-viewer/core/journey";
import type { ReadingReportDto } from "@/lib/research-outputs";
import type { AtlasNode } from "@/components/journey/journey-model";
import { ShellIcon } from "@/components/shell/icons";

type NodeReport = ReadingReportDto & {
  permissions: { canEdit: boolean; canPublish: boolean; canManage: boolean };
};

type Bundle = {
  entityType: JourneyEntityTypeValue;
  entityId: string;
  canCreate: boolean;
  reports: NodeReport[];
};

/**
 * Per-Node report surface backed by the canonical ReadingReport model.
 *
 * The component only renders and calls the authorization-scoped report
 * endpoints; permissions, visibility and attribution are decided server-side.
 */
export function NodeReportPanel({
  workspaceId,
  node,
  currentUserId,
  role
}: {
  workspaceId: string;
  node: AtlasNode;
  currentUserId: string;
  role: WorkspaceRole;
}) {
  const t = useTranslations("journeyReport");
  const tSections = useTranslations("journeyReportSections");
  const locale = useLocale();
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [title, setTitle] = useState("");
  const [sections, setSections] = useState<NodeReportSections>({});
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<"WORKSPACE" | "PERSONAL">("WORKSPACE");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const template = useMemo(() => nodeReportTemplate(node.entityType), [node.entityType]);
  const selectedReport = useMemo(
    () => bundle?.reports.find((report) => report.id === selectedId) ?? null,
    [bundle, selectedId]
  );
  const showEditor = creating || Boolean(selectedReport);
  const canCreate = Boolean(bundle?.canCreate) && node.entityType !== "REPORT";

  const load = useCallback(
    async (preferId?: string | null) => {
      setStatus("loading");
      setLoadError(null);
      try {
        const params = new URLSearchParams({
          entityType: node.entityType,
          entityId: node.entityId
        });
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/node-reports?${params.toString()}`,
          { headers: { accept: "application/json" }, cache: "no-store" }
        );
        if (!response.ok) throw new Error(t("loadError"));
        const data = (await response.json()) as Bundle;
        setBundle(data);
        const nextId =
          preferId && data.reports.some((report) => report.id === preferId)
            ? preferId
            : (data.reports[0]?.id ?? null);
        setSelectedId(nextId);
        if (data.reports.length === 0 && node.entityType !== "REPORT") {
          setCreating(true);
          setTitle((current) => current || `${node.title} — ${t("defaultTitleSuffix")}`);
        } else {
          setCreating(false);
        }
        setStatus("ready");
      } catch (error) {
        setStatus("error");
        setLoadError(error instanceof Error ? error.message : t("loadError"));
      }
    },
    [node.entityId, node.entityType, node.title, t, workspaceId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Hydrate the editor when the selected report changes.
  useEffect(() => {
    if (!selectedReport || creating) return;
    setTitle(selectedReport.title);
    setBody(selectedReport.body);
    const existing = selectedReport.sections ?? {};
    const nextSections: NodeReportSections = {};
    for (const key of template) {
      const value = existing[key];
      if (value) nextSections[key] = value;
    }
    if (Object.keys(nextSections).length === 0 && selectedReport.body.trim()) {
      nextSections.summary = selectedReport.body;
    }
    setSections(nextSections);
    setDirty(false);
    setSaveState("idle");
    setActionError(null);
  }, [creating, selectedReport, template]);

  function startNew() {
    setCreating(true);
    setSelectedId(null);
    setTitle(`${node.title} — ${t("defaultTitleSuffix")}`);
    setSections({});
    setBody("");
    setVisibility("WORKSPACE");
    setDirty(true);
    setSaveState("idle");
    setActionError(null);
  }

  function selectReport(id: string) {
    setCreating(false);
    setSelectedId(id);
  }

  function updateSection(key: NodeReportSectionKey, value: string) {
    setSections((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setSaveState("idle");
  }

  void currentUserId;
  const canEditSelected = role !== null && selectedReport?.permissions.canEdit === true;
  const canEdit = creating ? Boolean(bundle?.canCreate) : canEditSelected;

  async function save() {
    if (!canEdit) return;
    if (title.trim().length === 0) {
      setActionError(t("titleRequired"));
      setSaveState("error");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      if (creating) {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/reports`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              subjectType: node.entityType,
              subjectId: node.entityId,
              sections,
              visibility
            })
          }
        );
        const payload = (await response.json().catch(() => null)) as
          | { report?: ReadingReportDto; error?: string }
          | null;
        if (!response.ok || !payload?.report) {
          throw new Error(payload?.error ?? t("saveError"));
        }
        await load(payload.report.id);
      } else if (selectedReport) {
        const response = await fetch(
          `/api/w/${encodeURIComponent(workspaceId)}/reports/${encodeURIComponent(selectedReport.id)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              sections,
              ...(node.entityType === "REPORT" ? { body } : {})
            })
          }
        );
        const payload = (await response.json().catch(() => null)) as
          | { report?: ReadingReportDto; error?: string }
          | null;
        if (!response.ok || !payload?.report) {
          throw new Error(payload?.error ?? t("saveError"));
        }
        await load(selectedReport.id);
      }
      setDirty(false);
      setSaveState("saved");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("saveError"));
      setSaveState("error");
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!selectedReport || !selectedReport.permissions.canPublish) return;
    setPublishing(true);
    setActionError(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/reports/${encodeURIComponent(selectedReport.id)}/publish`,
        { method: "POST" }
      );
      const payload = (await response.json().catch(() => null)) as
        | { report?: ReadingReportDto; error?: string }
        | null;
      if (!response.ok || !payload?.report) {
        throw new Error(payload?.error ?? t("publishError"));
      }
      await load(selectedReport.id);
      setSaveState("saved");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("publishError"));
      setSaveState("error");
    } finally {
      setPublishing(false);
    }
  }

  const completion = reportCompletion(node.entityType, sections);
  const updatedLabel = selectedReport
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(selectedReport.updatedAt)
      )
    : null;

  return (
    <div className="p-4" data-testid="node-report-panel" data-node-key={node.key}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
            {t("eyebrow")}
          </p>
          <h2 className="mt-1 text-sm font-semibold leading-snug text-ink">{node.title}</h2>
        </div>
        {bundle && node.entityType !== "REPORT" && bundle.canCreate ? (
          <button
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/70 px-2 py-1 text-[10px] text-muted transition-colors hover:border-accent/40 hover:text-accent"
            data-testid="node-report-new"
            onClick={startNew}
            type="button"
          >
            <ShellIcon name="plus" size={12} />
            {t("newReport")}
          </button>
        ) : null}
      </div>

      {status === "loading" ? (
        <p className="mt-4 text-xs text-muted" role="status">
          {t("loading")}
        </p>
      ) : status === "error" ? (
        <div className="mt-4 space-y-2 text-xs text-danger" role="alert">
          <p>{loadError ?? t("loadError")}</p>
          <button
            className="rounded-md border border-border/70 px-2 py-1 text-muted hover:text-ink"
            onClick={() => void load()}
            type="button"
          >
            {t("retry")}
          </button>
        </div>
      ) : (
        <>
          {bundle && bundle.reports.length > 1 ? (
            <div className="mt-3">
              <label className="block text-[10px] uppercase tracking-[0.14em] text-muted">
                {t("reportsLabel")}
                <select
                  className="mt-1 h-8 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink"
                  onChange={(event) => selectReport(event.target.value)}
                  value={creating ? "" : (selectedId ?? "")}
                >
                  {creating ? <option value="">{t("newReport")}</option> : null}
                  {bundle.reports.map((report) => (
                    <option key={report.id} value={report.id}>
                      {report.title} · {report.author.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          {!selectedReport && !creating ? (
            <div className="mt-4 rounded-md border border-dashed border-border/70 p-3">
              <p className="text-xs leading-relaxed text-muted">{t("empty")}</p>
              {bundle?.canCreate && node.entityType !== "REPORT" ? (
                <button
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-contrast hover:opacity-90"
                  data-testid="node-report-create-empty"
                  onClick={startNew}
                  type="button"
                >
                  <ShellIcon name="reports" size={13} />
                  {t("createReport")}
                </button>
              ) : null}
            </div>
          ) : null}

          {showEditor ? (
            <div className="mt-3 space-y-3">
              {selectedReport ? (
                <div className="rounded-md border border-border/60 bg-surface/50 px-2.5 py-2 text-[10px] text-muted">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 font-medium ${
                        selectedReport.status === "PUBLISHED"
                          ? "bg-success-surface text-success"
                          : "bg-warning-surface text-warning"
                      }`}
                      data-testid="node-report-status"
                    >
                      {selectedReport.status === "PUBLISHED" ? t("statusPublished") : t("statusDraft")}
                    </span>
                    <span className="rounded bg-surface px-1.5 py-0.5">
                      {selectedReport.visibility === "PERSONAL"
                        ? t("visibilityPersonal")
                        : t("visibilityShared")}
                    </span>
                    <span className="ms-auto">{t("completion", { percent: completion.percent })}</span>
                  </div>
                  <p className="mt-1.5">
                    {t("byline", { name: selectedReport.author.name })} ·{" "}
                    {t("updatedAt", { time: updatedLabel ?? "" })}
                  </p>
                  {!canEditSelected ? (
                    <p className="mt-1 text-warning">{t("readOnly")}</p>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-md border border-border/60 bg-surface/50 px-2.5 py-2 text-[10px] text-muted">
                  <p>{t("createHint")}</p>
                </div>
              )}

              <label className="block text-[11px] text-muted">
                {t("titleLabel")}
                <input
                  className="mt-1 h-9 w-full rounded-md border border-control/60 bg-surface/70 px-2 text-xs text-ink disabled:opacity-70"
                  data-testid="node-report-title"
                  disabled={!canEdit}
                  maxLength={300}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setDirty(true);
                    setSaveState("idle");
                  }}
                  value={title}
                />
              </label>

              {creating ? (
                <label className="block text-[11px] text-muted">
                  {t("visibilityLabel")}
                  <select
                    className="mt-1 h-9 w-full rounded-md border border-control/60 bg-surface/70 px-2 text-xs text-ink"
                    onChange={(event) =>
                      setVisibility(event.target.value as "WORKSPACE" | "PERSONAL")
                    }
                    value={visibility}
                  >
                    <option value="WORKSPACE">{t("visibilityShared")}</option>
                    <option value="PERSONAL">{t("visibilityPersonal")}</option>
                  </select>
                </label>
              ) : null}

              {node.entityType === "REPORT" ? (
                <label className="block text-[11px] text-muted">
                  {t("narrativeLabel")}
                  <textarea
                    className="mt-1 min-h-[92px] w-full resize-y rounded-md border border-control/60 bg-surface/70 px-2 py-1.5 text-xs leading-relaxed text-ink disabled:opacity-70"
                    disabled={!canEdit}
                    onChange={(event) => {
                      setBody(event.target.value);
                      setDirty(true);
                      setSaveState("idle");
                    }}
                    value={body}
                  />
                </label>
              ) : null}

              <div className="space-y-2.5">
                {template.map((key) => (
                  <label className="block text-[11px] text-muted" key={key}>
                    <span className="flex items-center justify-between gap-2">
                      <span>{tSections(key)}</span>
                      <span className="text-[9px] text-muted/60">
                        {(sections[key]?.length ?? 0) > 0
                          ? t("sectionFilled")
                          : t("sectionEmpty")}
                      </span>
                    </span>
                    <textarea
                      className="mt-1 min-h-[70px] w-full resize-y rounded-md border border-control/60 bg-surface/70 px-2 py-1.5 text-xs leading-relaxed text-ink placeholder:text-muted/60 disabled:opacity-70"
                      data-testid={`node-report-section-${key}`}
                      disabled={!canEdit}
                      maxLength={NODE_REPORT_SECTION_MAX}
                      onChange={(event) => updateSection(key, event.target.value)}
                      placeholder={t("sectionPlaceholder", { section: tSections(key) })}
                      value={sections[key] ?? ""}
                    />
                  </label>
                ))}
              </div>

              {actionError ? (
                <p className="text-xs text-danger" role="alert">
                  {actionError}
                </p>
              ) : null}

              <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 border-t border-border/60 bg-surface/95 px-1 pt-3 backdrop-blur">
                {canEdit ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-contrast hover:opacity-90 disabled:opacity-50"
                    data-testid="node-report-save"
                    disabled={saving || !dirty}
                    onClick={() => void save()}
                    type="button"
                  >
                    <ShellIcon name="reports" size={13} />
                    {saving ? t("saving") : creating ? t("createAction") : t("saveAction")}
                  </button>
                ) : null}
                {selectedReport?.permissions.canPublish ? (
                  <button
                    className="rounded-md border border-success/40 px-2.5 py-1.5 text-[11px] font-medium text-success hover:bg-success-surface disabled:opacity-50"
                    data-testid="node-report-publish"
                    disabled={publishing || saving || dirty}
                    onClick={() => void publish()}
                    title={dirty ? t("publishNeedsSave") : undefined}
                    type="button"
                  >
                    {publishing ? t("publishing") : t("publishAction")}
                  </button>
                ) : null}
                <span className="ms-auto text-[10px] text-muted" role="status">
                  {saveState === "saved"
                    ? t("saved")
                    : saveState === "error"
                      ? t("saveError")
                      : dirty
                        ? t("unsaved")
                        : ""}
                </span>
              </div>
              <p className="text-[9px] leading-relaxed text-muted/75">
                {selectedReport
                  ? t("permissionNote", { name: selectedReport.author.name })
                  : t("permissionNoteNew")}
              </p>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
