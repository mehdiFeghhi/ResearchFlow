"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  canArchiveResearchOutput,
  canEditResearchOutput,
  canPublishResearchOutput,
  canShareResearchOutput
} from "@paper-viewer/core/research-outputs";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import {
  buildReadingReportQuery,
  buildResearchFindingQuery,
  mergeResearchOutputPages,
  type ReadingReportItem,
  type ResearchFindingItem,
  type ResearchOutputAnchorOptions,
  type ResearchOutputListFilters,
  type ResearchOutputPage
} from "@/lib/research-output-ui";
import { MarkdownBody } from "./markdown-body";
import { InspectButton } from "@/components/shell/inspector";
import { MarkdownEditor } from "./markdown-editor";
import { DiscussionThread } from "./discussion-thread";
import { toast } from "@/components/toast";

type LoadState = "loading" | "ready" | "error";
type EditMode = { kind: "report" | "finding"; id: string } | null;

/**
 * P5-T01 — first Phase 5 surface: reading reports, findings, explicit
 * publication/archive/share and the D-11 attribution. The component talks only
 * to `/api/w/[workspaceId]/reports` and `/findings`; the Workspace id comes
 * from the server page.
 */
export function ResearchOutputsPanel({
  workspaceId,
  currentUserId,
  role,
  workspaceActive,
  anchors
}: {
  workspaceId: string;
  currentUserId: string;
  role: WorkspaceRole;
  workspaceActive: boolean;
  anchors: ResearchOutputAnchorOptions;
}) {
  const t = useTranslations("researchOutputs");
  const tStatus = useTranslations("researchOutputStatus");
  const tProvenance = useTranslations("researchFindingProvenance");
  const tVisibility = useTranslations("visibility");

  const [filters, setFilters] = useState<ResearchOutputListFilters>({});
  const [reports, setReports] = useState<ReadingReportItem[]>([]);
  const [findings, setFindings] = useState<ResearchFindingItem[]>([]);
  const [reportCursor, setReportCursor] = useState<string | null>(null);
  const [findingCursor, setFindingCursor] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [loadingMoreReports, setLoadingMoreReports] = useState(false);
  const [loadingMoreFindings, setLoadingMoreFindings] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditMode>(null);
  const [editBody, setEditBody] = useState("");
  const [openDiscussion, setOpenDiscussion] = useState<string | null>(null);
  const requestId = useRef(0);

  const [reportTitle, setReportTitle] = useState("");
  const [reportBody, setReportBody] = useState("");
  const [reportPaperId, setReportPaperId] = useState("");
  const [reportVisibility, setReportVisibility] = useState<"PERSONAL" | "WORKSPACE">(
    "WORKSPACE"
  );
  const [creatingReport, setCreatingReport] = useState(false);
  const [reportFormError, setReportFormError] = useState(false);

  const [findingStatement, setFindingStatement] = useState("");
  const [findingDetail, setFindingDetail] = useState("");
  const [findingPaperId, setFindingPaperId] = useState("");
  const [findingReportId, setFindingReportId] = useState("");
  const [findingVisibility, setFindingVisibility] = useState<"PERSONAL" | "WORKSPACE">(
    "WORKSPACE"
  );
  const [creatingFinding, setCreatingFinding] = useState(false);
  const [findingFormError, setFindingFormError] = useState(false);

  const load = useCallback(
    async (nextFilters: ResearchOutputListFilters) => {
      const id = ++requestId.current;
      setState("loading");
      setReports([]);
      setFindings([]);
      setReportCursor(null);
      setFindingCursor(null);
      try {
        const [reportResponse, findingResponse] = await Promise.all([
          fetch(
            `/api/w/${encodeURIComponent(workspaceId)}/reports${buildReadingReportQuery(nextFilters)}`
          ),
          fetch(
            `/api/w/${encodeURIComponent(workspaceId)}/findings${buildResearchFindingQuery(nextFilters)}`
          )
        ]);
        if (id !== requestId.current) return;
        if (!reportResponse.ok || !findingResponse.ok) throw new Error("load failed");
        const reportPage = (await reportResponse.json()) as ResearchOutputPage<ReadingReportItem>;
        const findingPage =
          (await findingResponse.json()) as ResearchOutputPage<ResearchFindingItem>;
        if (id !== requestId.current) return;
        setReports(reportPage.items);
        setFindings(findingPage.items);
        setReportCursor(reportPage.nextCursor);
        setFindingCursor(findingPage.nextCursor);
        setState("ready");
      } catch {
        if (id !== requestId.current) return;
        setState("error");
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    void load(filters);
  }, [filters, load]);

  function setFilter<K extends keyof ResearchOutputListFilters>(
    key: K,
    value: ResearchOutputListFilters[K]
  ) {
    setFilters((previous) => ({ ...previous, [key]: value }));
  }

  function beginEditReport(report: ReadingReportItem) {
    setEditBody(report.body);
    setEdit({ kind: "report", id: report.id });
  }

  function beginEditFinding(finding: ResearchFindingItem) {
    setEditBody(finding.detail ?? "");
    setEdit({ kind: "finding", id: finding.id });
  }

  function cancelEdit() {
    setEdit(null);
    setEditBody("");
  }

  async function loadMore(kind: "report" | "finding") {
    const cursor = kind === "report" ? reportCursor : findingCursor;
    if (!cursor) return;
    if (kind === "report") setLoadingMoreReports(true);
    else setLoadingMoreFindings(true);
    try {
      const response = await fetch(
        kind === "report"
          ? `/api/w/${encodeURIComponent(workspaceId)}/reports${buildReadingReportQuery(filters, cursor)}`
          : `/api/w/${encodeURIComponent(workspaceId)}/findings${buildResearchFindingQuery(filters, cursor)}`
      );
      if (!response.ok) throw new Error("load more failed");
      if (kind === "report") {
        const page = (await response.json()) as ResearchOutputPage<ReadingReportItem>;
        setReports((previous) => mergeResearchOutputPages(previous, page.items));
        setReportCursor(page.nextCursor);
      } else {
        const page = (await response.json()) as ResearchOutputPage<ResearchFindingItem>;
        setFindings((previous) => mergeResearchOutputPages(previous, page.items));
        setFindingCursor(page.nextCursor);
      }
    } catch {
      setActionError(true);
    } finally {
      if (kind === "report") setLoadingMoreReports(false);
      else setLoadingMoreFindings(false);
    }
  }

  async function createReport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reportTitle.trim() === "" || creatingReport) return;
    setCreatingReport(true);
    setReportFormError(false);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: reportTitle,
          body: reportBody,
          paperId: reportPaperId || null,
          visibility: reportVisibility
        })
      });
      if (!response.ok) throw new Error("create failed");
      setReportTitle("");
      setReportBody("");
      setReportPaperId("");
      setReportVisibility("WORKSPACE");
      await load(filters);
    } catch {
      setReportFormError(true);
    } finally {
      setCreatingReport(false);
    }
  }

  async function createFinding(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (findingStatement.trim() === "" || creatingFinding) return;
    setCreatingFinding(true);
    setFindingFormError(false);
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/findings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statement: findingStatement,
          detail: findingDetail || null,
          paperId: findingPaperId || null,
          reportId: findingReportId || null,
          visibility: findingVisibility
        })
      });
      if (!response.ok) throw new Error("create failed");
      setFindingStatement("");
      setFindingDetail("");
      setFindingPaperId("");
      setFindingReportId("");
      setFindingVisibility("WORKSPACE");
      await load(filters);
    } catch {
      setFindingFormError(true);
    } finally {
      setCreatingFinding(false);
    }
  }

  async function mutate(
    kind: "report" | "finding",
    id: string,
    action: "publish" | "archive" | "share"
  ) {
    if (busyId !== null) return;
    setBusyId(id);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/${kind === "report" ? "reports" : "findings"}/${encodeURIComponent(id)}/${action}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }
      );
      if (!response.ok) throw new Error("mutation failed");
      const data = (await response.json()) as {
        report?: ReadingReportItem;
        finding?: ResearchFindingItem;
      };
      if (action === "archive") {
        await load(filters);
        return;
      }
      if (kind === "report") {
        if (!data.report) throw new Error("missing report");
        setReports((previous) =>
          previous.map((row) => (row.id === data.report!.id ? data.report! : row))
        );
      } else {
        if (!data.finding) throw new Error("missing finding");
        setFindings((previous) =>
          previous.map((row) => (row.id === data.finding!.id ? data.finding! : row))
        );
      }
    } catch {
      setActionError(true);
    } finally {
      setBusyId(null);
    }
  }

  async function saveReport(report: ReadingReportItem, event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyId !== null) return;
    const form = new FormData(event.currentTarget);
    setBusyId(report.id);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/reports/${encodeURIComponent(report.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: String(form.get("title") ?? ""),
            body: String(form.get("body") ?? ""),
            paperId: String(form.get("paperId") ?? "") || null
          })
        }
      );
      if (!response.ok) throw new Error("update failed");
      const data = (await response.json()) as { report?: ReadingReportItem };
      if (!data.report) throw new Error("missing report");
      setReports((previous) =>
        previous.map((row) => (row.id === data.report!.id ? data.report! : row))
      );
      setFindings((previous) =>
        previous.map((row) =>
          row.report?.id === data.report!.id
            ? { ...row, report: { id: data.report!.id, title: data.report!.title } }
            : row
        )
      );
      setEdit(null);
    } catch {
      setActionError(true);
    } finally {
      setBusyId(null);
    }
  }

  async function saveFinding(
    finding: ResearchFindingItem,
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();
    if (busyId !== null) return;
    const form = new FormData(event.currentTarget);
    setBusyId(finding.id);
    setActionError(false);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/findings/${encodeURIComponent(finding.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            statement: String(form.get("statement") ?? ""),
            detail: String(form.get("detail") ?? "") || null,
            paperId: String(form.get("paperId") ?? "") || null,
            reportId: String(form.get("reportId") ?? "") || null
          })
        }
      );
      if (!response.ok) throw new Error("update failed");
      const data = (await response.json()) as { finding?: ResearchFindingItem };
      if (!data.finding) throw new Error("missing finding");
      setFindings((previous) =>
        previous.map((row) => (row.id === data.finding!.id ? data.finding! : row))
      );
      setEdit(null);
    } catch {
      setActionError(true);
    } finally {
      setBusyId(null);
    }
  }

  function authorLabel(author: ResearchOutputItemAuthor) {
    return `${author.name}${author.formerMember ? ` (${t("formerMember")})` : ""}`;
  }

  function reportMarkdown(report: ReadingReportItem): string {
    const lines = [`# ${report.title}`, ""];
    if (report.body.trim()) {
      lines.push(report.body.trim(), "");
    }
    lines.push("---");
    lines.push(`${t("authoredBy", { name: authorLabel(report.author) })}`);
    lines.push(`Status: ${tStatus(report.status)}`);
    if (report.paper) lines.push(`Paper: ${report.paper.title}`);
    if (report.subjectType === "WEBSITE" && report.subjectId) {
      lines.push(`Website: ${report.subjectId}`);
      if (report.subjectSnapshotId) lines.push(`Snapshot: ${report.subjectSnapshotId}`);
    }
    return lines.join("\n");
  }

  async function copyReportMarkdown(report: ReadingReportItem) {
    try {
      await navigator.clipboard.writeText(reportMarkdown(report));
      toast.success(t("copiedMarkdown"));
    } catch {
      toast.error(t("copyMarkdownFailed"));
    }
  }

  function downloadReportMarkdown(report: ReadingReportItem) {
    const blob = new Blob([reportMarkdown(report)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    const slug = report.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "report";
    anchor.href = url;
    anchor.download = `${slug}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast.success(t("downloadStarted"));
  }

  function reportExportActions(report: ReadingReportItem) {
    return (
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="report-copy-markdown"
          onClick={() => void copyReportMarkdown(report)}
          className="rounded border border-control bg-white px-2 py-1 text-[11px]"
        >
          {t("copyMarkdown")}
        </button>
        <button
          type="button"
          data-testid="report-download-markdown"
          onClick={() => downloadReportMarkdown(report)}
          className="rounded border border-control bg-white px-2 py-1 text-[11px]"
        >
          {t("downloadMarkdown")}
        </button>
      </div>
    );
  }

  function paperLink(paper: { id: string; title: string } | null) {
    if (!paper) return null;
    return (
      <Link
        href={`/papers/${encodeURIComponent(paper.id)}?workspaceId=${encodeURIComponent(workspaceId)}`}
        className="underline"
      >
        {paper.title}
      </Link>
    );
  }

  function reportSubjectLink(report: ReadingReportItem) {
    if (report.subjectType !== "WEBSITE" || !report.subjectId) return null;
    return (
      <Link
        href={`/w/${encodeURIComponent(workspaceId)}/websites/${encodeURIComponent(report.subjectId)}`}
        className="underline"
      >
        {t("websiteAnchor")}
      </Link>
    );
  }

  function reportActions(report: ReadingReportItem) {
    if (!workspaceActive || report.archivedAt !== null) return null;
    const isAuthor = report.author.id === currentUserId;
    const canEdit = canEditResearchOutput(role, isAuthor, report.visibility);
    const canPublish =
      report.status === "DRAFT" && canPublishResearchOutput(role, isAuthor, report.visibility);
    const canArchive = canArchiveResearchOutput(role, isAuthor, report.visibility);
    const canShare =
      report.visibility === "PERSONAL" && canShareResearchOutput(role, isAuthor);
    return (
      <div className="mt-2 flex flex-wrap gap-1.5">
        {canEdit ? (
          <button
            type="button"
            onClick={() => beginEditReport(report)}
            className="rounded border border-control bg-white px-2 py-1 text-[11px]"
          >
            {t("edit")}
          </button>
        ) : null}
        {canPublish ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("report", report.id, "publish")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] disabled:opacity-60"
          >
            {t("publish")}
          </button>
        ) : null}
        {canShare ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("report", report.id, "share")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] disabled:opacity-60"
          >
            {t("share")}
          </button>
        ) : null}
        {canArchive ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("report", report.id, "archive")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] text-muted disabled:opacity-60"
          >
            {t("archive")}
          </button>
        ) : null}
      </div>
    );
  }

  function findingActions(finding: ResearchFindingItem) {
    if (!workspaceActive || finding.archivedAt !== null) return null;
    const isAuthor = finding.author.id === currentUserId;
    const canEdit = canEditResearchOutput(role, isAuthor, finding.visibility);
    const canPublish =
      finding.status === "DRAFT" && canPublishResearchOutput(role, isAuthor, finding.visibility);
    const canArchive = canArchiveResearchOutput(role, isAuthor, finding.visibility);
    const canShare =
      finding.visibility === "PERSONAL" && canShareResearchOutput(role, isAuthor);
    return (
      <div className="mt-2 flex flex-wrap gap-1.5">
        {canEdit ? (
          <button
            type="button"
            onClick={() => beginEditFinding(finding)}
            className="rounded border border-control bg-white px-2 py-1 text-[11px]"
          >
            {t("edit")}
          </button>
        ) : null}
        {canPublish ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("finding", finding.id, "publish")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] disabled:opacity-60"
          >
            {t("publish")}
          </button>
        ) : null}
        {canShare ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("finding", finding.id, "share")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] disabled:opacity-60"
          >
            {t("share")}
          </button>
        ) : null}
        {canArchive ? (
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => void mutate("finding", finding.id, "archive")}
            className="rounded border border-control bg-white px-2 py-1 text-[11px] text-muted disabled:opacity-60"
          >
            {t("archive")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <section className="space-y-4" data-testid="research-outputs-panel">
      <header>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("description")}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-white px-3 py-2 shadow-card">
        <select
          aria-label={t("filterStatus")}
          value={filters.status ?? ""}
          onChange={(event) =>
            setFilter("status", (event.target.value || undefined) as ResearchOutputListFilters["status"])
          }
          className="rounded border border-control px-1.5 py-1 text-xs"
        >
          <option value="">{t("allStatuses")}</option>
          <option value="DRAFT">{tStatus("DRAFT")}</option>
          <option value="PUBLISHED">{tStatus("PUBLISHED")}</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-muted">
          <input
            type="checkbox"
            checked={filters.includeArchived === true}
            onChange={(event) => setFilter("includeArchived", event.target.checked)}
          />
          {t("includeArchived")}
        </label>
        {state === "ready" ? (
          <span className="ml-auto text-xs text-muted">
            {t("resultCount", { reports: reports.length, findings: findings.length })}
          </span>
        ) : null}
      </div>

      {actionError ? (
        <p role="alert" className="text-xs text-danger">
          {t("actionError")}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-2" aria-labelledby="reports-heading">
          <h2 id="reports-heading" className="text-sm font-semibold text-ink">
            {t("reportsHeading")}
          </h2>
          <form
            onSubmit={createReport}
            data-testid="reading-report-create"
            className="space-y-2 rounded border border-border bg-white p-3 shadow-card"
          >
            <label className="block text-xs font-medium text-muted">
              {t("reportTitle")}
              <input
                required
                maxLength={300}
                value={reportTitle}
                onChange={(event) => setReportTitle(event.target.value)}
                className="mt-1 w-full rounded border border-control px-2 py-1 text-sm"
              />
            </label>
            <MarkdownEditor
              id="reading-report-body"
              label={t("reportBody")}
              value={reportBody}
              onChange={setReportBody}
              maxLength={50_000}
              rows={4}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-muted">
                {t("paperAnchor")}
                <select
                  value={reportPaperId}
                  onChange={(event) => setReportPaperId(event.target.value)}
                  className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs"
                >
                  <option value="">{t("noPaper")}</option>
                  {anchors.papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-muted">
                {t("visibility")}
                <select
                  value={reportVisibility}
                  onChange={(event) =>
                    setReportVisibility(event.target.value as "PERSONAL" | "WORKSPACE")
                  }
                  className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs"
                >
                  <option value="WORKSPACE">{tVisibility("workspace")}</option>
                  <option value="PERSONAL">{tVisibility("personal")}</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={creatingReport || reportTitle.trim() === "" || !workspaceActive}
                className="rounded border border-control bg-white px-3 py-1.5 text-xs disabled:opacity-60"
              >
                {creatingReport ? t("creating") : t("createReport")}
              </button>
              {reportFormError ? (
                <p role="alert" className="text-xs text-danger">
                  {t("createError")}
                </p>
              ) : null}
            </div>
          </form>

          {state === "loading" ? (
            <p role="status" className="text-sm text-muted">
              {t("loading")}
            </p>
          ) : state === "error" ? (
            <div role="alert" className="space-y-2 text-sm text-danger">
              <p>{t("loadError")}</p>
              <button
                type="button"
                onClick={() => void load(filters)}
                className="rounded border border-control bg-white px-3 py-1.5 text-xs text-ink"
              >
                {t("retry")}
              </button>
            </div>
          ) : reports.length === 0 ? (
            <p className="rounded border border-border bg-white px-3 py-4 text-sm text-muted">
              {t("reportsEmpty")}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="reading-report-list">
              {reports.map((report) => (
                <li
                  key={report.id}
                  data-testid="reading-report"
                  data-report-id={report.id}
                  className="rounded border border-border bg-white p-3 shadow-card"
                >
                  {edit?.kind === "report" && edit.id === report.id ? (
                    <form onSubmit={(event) => void saveReport(report, event)} className="space-y-2">
                      <input
                        name="title"
                        defaultValue={report.title}
                        aria-label={t("reportTitle")}
                        className="w-full rounded border border-control px-2 py-1 text-sm"
                      />
                      <MarkdownEditor
                        id={`reading-report-edit-${report.id}`}
                        name="body"
                        label={t("reportBody")}
                        value={editBody}
                        onChange={setEditBody}
                        maxLength={50_000}
                        rows={4}
                      />
                      <select
                        name="paperId"
                        defaultValue={report.paper?.id ?? ""}
                        aria-label={t("paperAnchor")}
                        className="w-full rounded border border-control px-1.5 py-1 text-xs"
                      >
                        <option value="">{t("noPaper")}</option>
                        {anchors.papers.map((paper) => (
                          <option key={paper.id} value={paper.id}>
                            {paper.title}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busyId !== null}
                          className="rounded border border-control bg-white px-3 py-1.5 text-xs"
                        >
                          {t("save")}
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="rounded border border-control bg-white px-3 py-1.5 text-xs text-muted"
                        >
                          {t("cancel")}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-ink">{report.title}</h3>
                        <div className="flex flex-wrap items-center gap-1">
                          <InspectButton id={report.id} type="REPORT" />
                          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-ink">
                            {tStatus(report.status)}
                          </span>
                          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                            {tVisibility(report.visibility === "PERSONAL" ? "personal" : "workspace")}
                          </span>
                          {report.archivedAt ? (
                            <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                              {t("archived")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {report.body ? (
                        <div className="mt-2 text-xs text-ink">
                          <MarkdownBody className="text-xs">{report.body}</MarkdownBody>
                        </div>
                      ) : null}
                      <p className="mt-2 text-[11px] text-muted">
                        {t("authoredBy", { name: authorLabel(report.author) })}
                        {report.paper ? <> · {paperLink(report.paper)}</> : null}
                        {reportSubjectLink(report) ? <> · {reportSubjectLink(report)}</> : null}
                        {" · "}
                        {t("findingCount", { count: report.findingCount })}
                      </p>
                      {reportActions(report)}
                      {reportExportActions(report)}
                      {report.archivedAt === null ? (
                        <div className="mt-2">
                          <button
                            type="button"
                            aria-expanded={openDiscussion === `report:${report.id}`}
                            onClick={() =>
                              setOpenDiscussion((previous) =>
                                previous === `report:${report.id}` ? null : `report:${report.id}`
                              )
                            }
                            className="rounded border border-control bg-white px-2 py-1 text-[11px]"
                          >
                            {t("discussion")}
                          </button>
                          {openDiscussion === `report:${report.id}` ? (
                            <DiscussionThread
                              workspaceId={workspaceId}
                              anchorType="REPORT"
                              anchorId={report.id}
                              currentUserId={currentUserId}
                              role={role}
                              parentVisibility={report.visibility}
                              parentAuthorId={report.author.id}
                              workspaceActive={workspaceActive}
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {state === "ready" && reportCursor ? (
            <button
              type="button"
              disabled={loadingMoreReports}
              onClick={() => void loadMore("report")}
              className="rounded border border-control bg-white px-3 py-1.5 text-xs"
            >
              {loadingMoreReports ? t("loadingMore") : t("loadMore")}
            </button>
          ) : null}
        </section>

        <section className="space-y-2" aria-labelledby="findings-heading">
          <h2 id="findings-heading" className="text-sm font-semibold text-ink">
            {t("findingsHeading")}
          </h2>
          <form
            onSubmit={createFinding}
            data-testid="research-finding-create"
            className="space-y-2 rounded border border-border bg-white p-3 shadow-card"
          >
            <label className="block text-xs font-medium text-muted">
              {t("findingStatement")}
              <input
                required
                maxLength={2_000}
                value={findingStatement}
                onChange={(event) => setFindingStatement(event.target.value)}
                className="mt-1 w-full rounded border border-control px-2 py-1 text-sm"
              />
            </label>
            <MarkdownEditor
              id="research-finding-detail"
              label={t("findingDetail")}
              value={findingDetail}
              onChange={setFindingDetail}
              maxLength={20_000}
              rows={3}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-muted">
                {t("paperAnchor")}
                <select
                  value={findingPaperId}
                  onChange={(event) => setFindingPaperId(event.target.value)}
                  className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs"
                >
                  <option value="">{t("noPaper")}</option>
                  {anchors.papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-muted">
                {t("reportAnchor")}
                <select
                  value={findingReportId}
                  onChange={(event) => setFindingReportId(event.target.value)}
                  className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs"
                >
                  <option value="">{t("noReport")}</option>
                  {reports
                    .filter((report) => report.archivedAt === null)
                    .map((report) => (
                      <option key={report.id} value={report.id}>
                        {report.title}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-muted">
                {t("visibility")}
                <select
                  value={findingVisibility}
                  onChange={(event) =>
                    setFindingVisibility(event.target.value as "PERSONAL" | "WORKSPACE")
                  }
                  className="mt-1 w-full rounded border border-control px-1.5 py-1 text-xs"
                >
                  <option value="WORKSPACE">{tVisibility("workspace")}</option>
                  <option value="PERSONAL">{tVisibility("personal")}</option>
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={creatingFinding || findingStatement.trim() === "" || !workspaceActive}
                className="rounded border border-control bg-white px-3 py-1.5 text-xs disabled:opacity-60"
              >
                {creatingFinding ? t("creating") : t("createFinding")}
              </button>
              {findingFormError ? (
                <p role="alert" className="text-xs text-danger">
                  {t("createError")}
                </p>
              ) : null}
            </div>
          </form>

          {state === "loading" ? (
            <p role="status" className="text-sm text-muted">
              {t("loading")}
            </p>
          ) : state === "error" ? (
            <p className="text-sm text-danger">{t("loadError")}</p>
          ) : findings.length === 0 ? (
            <p className="rounded border border-border bg-white px-3 py-4 text-sm text-muted">
              {t("findingsEmpty")}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="research-finding-list">
              {findings.map((finding) => (
                <li
                  key={finding.id}
                  data-testid="research-finding"
                  data-finding-id={finding.id}
                  className="rounded border border-border bg-white p-3 shadow-card"
                >
                  {edit?.kind === "finding" && edit.id === finding.id ? (
                    <form
                      onSubmit={(event) => void saveFinding(finding, event)}
                      className="space-y-2"
                    >
                      <input
                        name="statement"
                        defaultValue={finding.statement}
                        aria-label={t("findingStatement")}
                        className="w-full rounded border border-control px-2 py-1 text-sm"
                      />
                      <MarkdownEditor
                        id={`research-finding-edit-${finding.id}`}
                        name="detail"
                        label={t("findingDetail")}
                        value={editBody}
                        onChange={setEditBody}
                        maxLength={20_000}
                        rows={3}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          name="paperId"
                          defaultValue={finding.paper?.id ?? ""}
                          aria-label={t("paperAnchor")}
                          className="rounded border border-control px-1.5 py-1 text-xs"
                        >
                          <option value="">{t("noPaper")}</option>
                          {anchors.papers.map((paper) => (
                            <option key={paper.id} value={paper.id}>
                              {paper.title}
                            </option>
                          ))}
                        </select>
                        <select
                          name="reportId"
                          defaultValue={finding.report?.id ?? ""}
                          aria-label={t("reportAnchor")}
                          className="rounded border border-control px-1.5 py-1 text-xs"
                        >
                          <option value="">{t("noReport")}</option>
                          {reports.map((report) => (
                            <option key={report.id} value={report.id}>
                              {report.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busyId !== null}
                          className="rounded border border-control bg-white px-3 py-1.5 text-xs"
                        >
                          {t("save")}
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="rounded border border-control bg-white px-3 py-1.5 text-xs text-muted"
                        >
                          {t("cancel")}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-ink">{finding.statement}</h3>
                        <div className="flex flex-wrap items-center gap-1">
                          <InspectButton id={finding.id} type="FINDING" />
                          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-ink">
                            {tStatus(finding.status)}
                          </span>
                          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                            {tProvenance(finding.provenance)}
                          </span>
                          <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                            {tVisibility(finding.visibility === "PERSONAL" ? "personal" : "workspace")}
                          </span>
                          {finding.archivedAt ? (
                            <span className="rounded-sm bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                              {t("archived")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {finding.detail ? (
                        <div className="mt-2 text-xs text-ink">
                          <MarkdownBody className="text-xs">{finding.detail}</MarkdownBody>
                        </div>
                      ) : null}
                      <p className="mt-2 text-[11px] text-muted">
                        {t("authoredBy", { name: authorLabel(finding.author) })}
                        {finding.paper ? <> · {paperLink(finding.paper)}</> : null}
                        {finding.report ? <> · {t("inReport", { title: finding.report.title })}</> : null}
                      </p>
                      {findingActions(finding)}
                      {finding.archivedAt === null ? (
                        <div className="mt-2">
                          <button
                            type="button"
                            aria-expanded={openDiscussion === `finding:${finding.id}`}
                            onClick={() =>
                              setOpenDiscussion((previous) =>
                                previous === `finding:${finding.id}`
                                  ? null
                                  : `finding:${finding.id}`
                              )
                            }
                            className="rounded border border-control bg-white px-2 py-1 text-[11px]"
                          >
                            {t("discussion")}
                          </button>
                          {openDiscussion === `finding:${finding.id}` ? (
                            <DiscussionThread
                              workspaceId={workspaceId}
                              anchorType="FINDING"
                              anchorId={finding.id}
                              currentUserId={currentUserId}
                              role={role}
                              parentVisibility={finding.visibility}
                              parentAuthorId={finding.author.id}
                              workspaceActive={workspaceActive}
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {state === "ready" && findingCursor ? (
            <button
              type="button"
              disabled={loadingMoreFindings}
              onClick={() => void loadMore("finding")}
              className="rounded border border-control bg-white px-3 py-1.5 text-xs"
            >
              {loadingMoreFindings ? t("loadingMore") : t("loadMore")}
            </button>
          ) : null}
        </section>
      </div>
    </section>
  );
}

type ResearchOutputItemAuthor = { id: string | null; name: string; formerMember: boolean };
