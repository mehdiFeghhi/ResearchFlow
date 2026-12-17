"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

type WebsiteDetail = {
  resource: {
    id: string;
    workspaceId: string;
    url: string;
    normalizedUrl: string;
    title: string;
    domain: string;
    resourceType: string;
    description: string | null;
    author: string | null;
    publishedAt: string | null;
    language: string | null;
    siteName: string | null;
    currentVersion: number;
    extractionStatus: "READY" | "FAILED";
    accessStatus: string;
    lastFetchedAt: string | null;
    lastCheckedAt: string | null;
    lastChangeStatus: string;
    lastRefreshError: string | null;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
  };
  selectedSnapshotId: string | null;
  isHistorical: boolean;
  snapshot: {
    id: string;
    version: number;
    requestedUrl: string;
    finalUrl: string;
    httpStatus: number | null;
    contentType: string | null;
    title: string | null;
    description: string | null;
    author: string | null;
    publishedAt: string | null;
    language: string | null;
    siteName: string | null;
    textContent: string | null;
    contentHash: string | null;
    byteLength: number | null;
    truncated: boolean;
    extractor: string | null;
    extractorVersion: string | null;
    links: Array<{ url: string; text: string }>;
    embedBlocked: boolean;
    accessStatus: string;
    extractionStatus: "READY" | "FAILED";
    errorCode: string | null;
    etag: string | null;
    lastModified: string | null;
    changeStatus: string;
    comparedToVersion: number | null;
    fetchedAt: string;
  } | null;
  latestAttempt: {
    id: string;
    version: number;
    fetchedAt: string;
    extractionStatus: string;
    httpStatus: number | null;
    errorCode: string | null;
    changeStatus: string;
    comparedToVersion: number | null;
  } | null;
  snapshots: Array<{
    id: string;
    version: number;
    fetchedAt: string;
    extractionStatus: string;
    httpStatus: number | null;
    errorCode: string | null;
    changeStatus: string;
    comparedToVersion: number | null;
    contentHash: string | null;
    title: string | null;
    byteLength: number | null;
    isCurrent: boolean;
    isSelected: boolean;
  }>;
  annotations: Array<{
    id: string;
    quote: string;
    note: string;
    visibility: string;
    snapshotId: string | null;
    snapshotVersion: number | null;
    userName: string;
    createdAt: string;
    isOwner: boolean;
  }>;
  reports: Array<{
    id: string;
    title: string;
    status: string;
    visibility: string;
    authorName: string;
    snapshotId: string | null;
    snapshotVersion: number | null;
    updatedAt: string;
  }>;
  readingState: { progress: number; scrollOffset: number; lastSnapshotId: string | null; updatedAt: string } | null;
  session: {
    domain: string;
    configured: boolean;
    headerName: "COOKIE" | "AUTHORIZATION" | null;
    hint: string | null;
    status: "UNTESTED" | "WORKING" | "REJECTED" | null;
    lastUsedAt: string | null;
    updatedAt: string | null;
  };
};

type WebsiteComparison = {
  websiteId: string;
  from: { version: number; fetchedAt: string; extractionStatus: string; accessStatus: string; httpStatus: number | null; errorCode: string | null; changeStatus: string; title: string | null };
  to: { version: number; fetchedAt: string; extractionStatus: string; accessStatus: string; httpStatus: number | null; errorCode: string | null; changeStatus: string; title: string | null };
  textComparable: boolean;
  contentSame: boolean | null;
  unavailableReason: string | null;
  metadataChanges: Array<{ field: string; before: string | null; after: string | null }>;
  diff: {
    segments: Array<{ type: "unchanged" | "added" | "removed"; text: string }>;
    stats: { paragraphsAdded: number; paragraphsRemoved: number; paragraphsUnchanged: number; truncated: boolean };
  };
};

type WebsiteTab = { id: string; title: string; domain: string; extractionStatus: string };

const CHANGE_STATUS_KEYS: Record<string, string> = {
  INITIAL: "changeStatus_INITIAL",
  UNCHANGED: "changeStatus_UNCHANGED",
  METADATA_ONLY: "changeStatus_METADATA_ONLY",
  CONTENT_CHANGED: "changeStatus_CONTENT_CHANGED",
  UNAVAILABLE: "changeStatus_UNAVAILABLE",
  ACCESS_RESTRICTED: "changeStatus_ACCESS_RESTRICTED",
  EXTRACTION_FAILED: "changeStatus_EXTRACTION_FAILED"
};

const METADATA_FIELD_KEYS: Record<string, string> = {
  title: "field_title",
  description: "field_description",
  author: "field_author",
  publishedAt: "field_publishedAt",
  language: "field_language",
  siteName: "field_siteName"
};

function changeStatusClass(status: string): string {
  if (status === "CONTENT_CHANGED" || status === "INITIAL") return "border-accent/40 bg-accent/10 text-accent";
  if (status === "METADATA_ONLY") return "border-border bg-surface text-muted";
  if (status === "UNCHANGED") return "border-success-border bg-success-surface text-success-deep";
  return "border-warning-border bg-warning-surface text-warning";
}

export function WebsiteBrowser({
  workspaceId,
  initialDetail,
  websites,
  writable
}: {
  workspaceId: string;
  initialDetail: WebsiteDetail;
  websites: WebsiteTab[];
  writable: boolean;
}) {
  const t = useTranslations("websites");
  const router = useRouter();
  const [detail, setDetail] = useState(initialDetail);
  const [address, setAddress] = useState(initialDetail.resource.normalizedUrl);
  const [busyAction, setBusyAction] = useState<"navigate" | "refresh" | "reload" | "snapshot" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [quote, setQuote] = useState("");
  const [note, setNote] = useState("");
  const [visibility, setVisibility] = useState<"PERSONAL" | "WORKSPACE">("PERSONAL");
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [annotationError, setAnnotationError] = useState("");
  const [reportTitle, setReportTitle] = useState("");
  const [reportBody, setReportBody] = useState("");
  const [reportVisibility, setReportVisibility] = useState<"PERSONAL" | "WORKSPACE">("WORKSPACE");
  const [creatingReport, setCreatingReport] = useState(false);
  const [reportError, setReportError] = useState("");
  const [progress, setProgress] = useState(initialDetail.readingState?.progress ?? 0);
  const [progressState, setProgressState] = useState<"idle" | "saving" | "saved">("idle");
  const [compareFrom, setCompareFrom] = useState("");
  const [compareTo, setCompareTo] = useState("");
  const [comparison, setComparison] = useState<WebsiteComparison | null>(null);
  const [compareError, setCompareError] = useState("");
  const [comparing, setComparing] = useState(false);
  const [sessionHeaderName, setSessionHeaderName] = useState<"COOKIE" | "AUTHORIZATION">("COOKIE");
  const [sessionValue, setSessionValue] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionMessage, setSessionMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const restoredRef = useRef(false);

  useEffect(() => {
    setDetail(initialDetail);
    setAddress(initialDetail.resource.normalizedUrl);
    setComparison(null);
    setCompareError("");
  }, [initialDetail]);

  const currentSnapshotId = useMemo(
    () => detail.snapshots.find((item) => item.isCurrent)?.id ?? detail.snapshot?.id ?? null,
    [detail.snapshots, detail.snapshot]
  );

  // Default comparison selection: selected/current target vs nearest earlier snapshot.
  useEffect(() => {
    const sorted = [...detail.snapshots].sort((a, b) => b.version - a.version);
    if (sorted.length < 2) {
      setCompareFrom("");
      setCompareTo("");
      return;
    }
    const target = detail.snapshot?.version ?? detail.resource.currentVersion;
    const to = sorted.find((item) => item.version === target) ?? sorted[0]!;
    const older = sorted.filter((item) => item.version < to.version);
    const from =
      older.find((item) => item.extractionStatus === "READY" && to.extractionStatus === "READY") ??
      older[0] ??
      sorted.find((item) => item.version > to.version);
    setCompareTo(String(to.version));
    setCompareFrom(from ? String(from.version) : "");
    setComparison(null);
    setCompareError("");
  }, [detail.resource.id, detail.resource.currentVersion, detail.snapshot?.version, detail.snapshots]);

  // Restore reading position once per selected readable snapshot.
  useEffect(() => {
    if (restoredRef.current) return;
    const state = detail.readingState;
    const element = scrollRef.current;
    if (!state || !element || detail.isHistorical) return;
    if (state.lastSnapshotId && detail.snapshot && state.lastSnapshotId !== detail.snapshot.id) {
      restoredRef.current = true;
      return;
    }
    restoredRef.current = true;
    const timer = window.setTimeout(() => {
      element.scrollTop = state.scrollOffset;
      setProgress(state.progress);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [detail.readingState, detail.snapshot, detail.isHistorical]);

  const persistProgress = useCallback(
    (nextProgress: number, scrollOffset: number) => {
      if (!writable || detail.isHistorical) return;
      const snapshotId = detail.snapshot?.id ?? null;
      void fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/progress`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ progress: nextProgress, scrollOffset, snapshotId })
      })
        .then((response) => {
          setProgressState(response.ok ? "saved" : "idle");
        })
        .catch(() => setProgressState("idle"));
    },
    [detail.resource.id, detail.snapshot?.id, detail.isHistorical, workspaceId, writable]
  );

  function onScroll() {
    const element = scrollRef.current;
    if (!element) return;
    const max = Math.max(1, element.scrollHeight - element.clientHeight);
    const next = Math.min(1, Math.max(0, element.scrollTop / max));
    setProgress(next);
    if (!writable || detail.isHistorical) return;
    setProgressState("saving");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => persistProgress(next, element.scrollTop), 900);
  }

  async function openUrl(rawUrl: string) {
    if (busyAction) return;
    setBusyAction("navigate");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: rawUrl.trim() })
      });
      const body = (await response.json().catch(() => null)) as { error?: string; websiteId?: string; website?: WebsiteDetail } | null;
      if (!response.ok || !body?.websiteId) {
        setError(body?.error ?? t("navigateFailed"));
        return;
      }
      if (body.websiteId === detail.resource.id && body.website) {
        setDetail(body.website);
        setAddress(body.website.resource.normalizedUrl);
        restoredRef.current = false;
      } else {
        router.push(`/w/${workspaceId}/websites/${body.websiteId}`);
        router.refresh();
      }
    } catch {
      setError(t("navigateFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  /** Browser-style reload of the displayed snapshot: no new research snapshot. */
  async function reloadView() {
    if (busyAction) return;
    setBusyAction("reload");
    setError("");
    setNotice("");
    try {
      const query = detail.snapshot?.id ? `?snapshotId=${encodeURIComponent(detail.snapshot.id)}` : "";
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}${query}`, { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { error?: string; website?: WebsiteDetail } | null;
      if (!response.ok || !body?.website) {
        setError(body?.error ?? t("reloadFailed"));
        return;
      }
      setDetail(body.website);
      setNotice(t("viewReloaded"));
    } catch {
      setError(t("reloadFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  /** Capture a new immutable research snapshot from the source. */
  async function refreshSnapshot() {
    if (busyAction) return;
    setBusyAction("refresh");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/refresh`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { error?: string; code?: string; website?: WebsiteDetail } | null;
      if (!response.ok || !body?.website) {
        setError(body?.error ?? t("refreshFailed"));
        return;
      }
      setDetail(body.website);
      setAddress(body.website.resource.normalizedUrl);
      restoredRef.current = false;
      const attempt = body.website.latestAttempt;
      const statusKey = attempt?.changeStatus && CHANGE_STATUS_KEYS[attempt.changeStatus] ? CHANGE_STATUS_KEYS[attempt.changeStatus]! : null;
      const statusLabel = statusKey ? t(statusKey as "changeStatus_UNCHANGED") : attempt?.changeStatus ?? "";
      setNotice(
        attempt?.extractionStatus === "READY"
          ? t("refreshedWithStatus", { version: body.website.resource.currentVersion, status: statusLabel })
          : t("refreshFailedWithStatus", { version: body.website.resource.currentVersion, status: statusLabel })
      );
    } catch {
      setError(t("refreshFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  async function viewSnapshot(snapshotId: string) {
    if (busyAction) return;
    setBusyAction("snapshot");
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/websites/${detail.resource.id}?snapshotId=${encodeURIComponent(snapshotId)}`,
        { cache: "no-store" }
      );
      const body = (await response.json().catch(() => null)) as { error?: string; website?: WebsiteDetail } | null;
      if (!response.ok || !body?.website) {
        setError(body?.error ?? t("snapshotLoadFailed"));
        return;
      }
      setDetail(body.website);
      restoredRef.current = false;
    } catch {
      setError(t("snapshotLoadFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  async function runCompare() {
    if (comparing || !compareFrom || !compareTo) return;
    setComparing(true);
    setCompareError("");
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/websites/${detail.resource.id}/compare?from=${encodeURIComponent(compareFrom)}&to=${encodeURIComponent(compareTo)}`,
        { cache: "no-store" }
      );
      const body = (await response.json().catch(() => null)) as { error?: string; comparison?: WebsiteComparison } | null;
      if (!response.ok || !body?.comparison) {
        setCompareError(body?.error ?? t("compareFailed"));
        return;
      }
      setComparison(body.comparison);
    } catch {
      setCompareError(t("compareFailed"));
    } finally {
      setComparing(false);
    }
  }

  function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!address.trim()) return;
    void openUrl(address);
  }

  function captureSelection() {
    const selected = window.getSelection()?.toString().trim() ?? "";
    if (selected.length > 0) setQuote(selected.slice(0, 2000));
  }

  async function saveAnnotation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingAnnotation || !quote.trim()) return;
    setSavingAnnotation(true);
    setAnnotationError("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/annotations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quote: quote.trim(), note: note.trim(), visibility, snapshotId: detail.snapshot?.id ?? null })
      });
      const body = (await response.json().catch(() => null)) as { error?: string; annotation?: WebsiteDetail["annotations"][number] } | null;
      if (!response.ok || !body?.annotation) {
        setAnnotationError(body?.error ?? t("annotationFailed"));
        return;
      }
      const created = {
        ...body.annotation,
        snapshotVersion: detail.snapshot?.version ?? null
      };
      setDetail((current) => ({ ...current, annotations: [created, ...current.annotations] }));
      setQuote("");
      setNote("");
    } catch {
      setAnnotationError(t("annotationFailed"));
    } finally {
      setSavingAnnotation(false);
    }
  }

  async function createReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingReport || !reportTitle.trim() || !writable) return;
    setCreatingReport(true);
    setReportError("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/reports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: reportTitle.trim(),
          body: reportBody,
          subjectType: "WEBSITE",
          subjectId: detail.resource.id,
          subjectSnapshotId: detail.snapshot?.id ?? null,
          visibility: reportVisibility
        })
      });
      const body = (await response.json().catch(() => null)) as
        | {
            error?: string;
            report?: {
              id: string;
              title: string;
              status: string;
              visibility: string;
              author: { name: string };
              subjectSnapshotId: string | null;
              updatedAt: string;
            };
          }
        | null;
      if (!response.ok || !body?.report) {
        setReportError(body?.error ?? t("reportCreateFailed"));
        return;
      }
      const created = body.report;
      const snapshotVersion =
        detail.snapshots.find((item) => item.id === created.subjectSnapshotId)?.version ?? null;
      setDetail((current) => ({
        ...current,
        reports: [
          {
            id: created.id,
            title: created.title,
            status: created.status,
            visibility: created.visibility,
            authorName: created.author.name,
            snapshotId: created.subjectSnapshotId,
            snapshotVersion,
            updatedAt: created.updatedAt
          },
          ...current.reports
        ]
      }));
      setReportTitle("");
      setReportBody("");
      setReportVisibility("WORKSPACE");
      setNotice(
        t("reportCreated", {
          snapshot: detail.snapshot
            ? t("reportSnapshot", { version: detail.snapshot.version })
            : t("reportSnapshotUnknown")
        })
      );
    } catch {
      setReportError(t("reportCreateFailed"));
    } finally {
      setCreatingReport(false);
    }
  }

  async function deleteAnnotation(id: string) {
    setAnnotationError("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/annotations/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setAnnotationError(t("annotationFailed"));
        return;
      }
      setDetail((current) => ({ ...current, annotations: current.annotations.filter((item) => item.id !== id) }));
    } catch {
      setAnnotationError(t("annotationFailed"));
    }
  }

  async function saveSession() {
    if (sessionBusy || !sessionValue.trim()) return;
    setSessionBusy(true);
    setSessionMessage(null);
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/session`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ headerName: sessionHeaderName, value: sessionValue })
      });
      const body = (await response.json().catch(() => null)) as { error?: string; session?: WebsiteDetail["session"] } | null;
      if (!response.ok || !body?.session) {
        setSessionMessage({ kind: "error", text: body?.error ?? t("sessionSaveFailed") });
        return;
      }
      setDetail((current) => ({ ...current, session: body.session! }));
      setSessionValue("");
      setSessionMessage({ kind: "ok", text: t("sessionSaved") });
    } catch {
      setSessionMessage({ kind: "error", text: t("sessionSaveFailed") });
    } finally {
      setSessionBusy(false);
    }
  }

  async function revokeSession() {
    if (sessionBusy) return;
    setSessionBusy(true);
    setSessionMessage(null);
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/session`, { method: "DELETE" });
      const body = (await response.json().catch(() => null)) as { error?: string; session?: WebsiteDetail["session"] } | null;
      if (!response.ok || !body?.session) {
        setSessionMessage({ kind: "error", text: body?.error ?? t("sessionRevokeFailed") });
        return;
      }
      setDetail((current) => ({ ...current, session: body.session! }));
      setSessionMessage({ kind: "ok", text: t("sessionRevoked") });
    } catch {
      setSessionMessage({ kind: "error", text: t("sessionRevokeFailed") });
    } finally {
      setSessionBusy(false);
    }
  }

  const snapshot = detail.snapshot;
  const resource = detail.resource;
  const statusLabel = (status: string) => {
    const key = CHANGE_STATUS_KEYS[status];
    return key ? t(key as "changeStatus_UNCHANGED") : status;
  };

  return (
    <div className="space-y-3" data-testid="website-browser">
      <section className="rounded-xl border border-border bg-white p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button aria-label={t("back")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink" data-testid="browser-back" onClick={() => router.back()} type="button">←</button>
            <button aria-label={t("forward")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink" data-testid="browser-forward" onClick={() => router.forward()} type="button">→</button>
            <button aria-label={t("reloadView")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink disabled:opacity-50" data-testid="browser-reload" disabled={Boolean(busyAction)} onClick={() => void reloadView()} title={t("reloadViewHint")} type="button">⟳</button>
          </div>
          <form className="flex min-w-0 flex-1 gap-1.5" onSubmit={submitAddress}>
            <input
              aria-label={t("addressLabel")}
              className="min-w-0 flex-1 rounded border border-control bg-canvas/60 px-3 py-1.5 font-mono text-xs"
              data-testid="browser-address"
              dir="ltr"
              onChange={(event) => setAddress(event.target.value)}
              value={address}
            />
            <button className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50" data-testid="browser-go" disabled={Boolean(busyAction) || !writable} type="submit">
              {busyAction === "navigate" ? t("opening") : t("open")}
            </button>
          </form>
          {writable ? (
            <button
              className="rounded border border-accent/50 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
              data-testid="website-refresh-snapshot"
              disabled={Boolean(busyAction)}
              onClick={() => void refreshSnapshot()}
              title={t("refreshHint")}
              type="button"
            >
              {busyAction === "refresh" ? t("refreshing") : t("refreshSnapshot")}
            </button>
          ) : null}
          <a className="rounded border border-border px-2.5 py-1.5 text-xs text-muted hover:text-ink" href={resource.normalizedUrl} rel="noopener noreferrer" target="_blank">{t("openSource")}</a>
        </div>
        <div className="mt-2 flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label={t("tabsLabel")}>
          {websites.map((website) => (
            <Link
              aria-selected={website.id === resource.id}
              className={website.id === resource.id ? "max-w-56 shrink-0 truncate rounded-full border border-accent/50 bg-accent/15 px-3 py-1 text-xs text-accent" : "max-w-56 shrink-0 truncate rounded-full border border-border px-3 py-1 text-xs text-muted hover:text-ink"}
              href={`/w/${workspaceId}/websites/${website.id}`}
              key={website.id}
              role="tab"
            >
              {website.title}
            </Link>
          ))}
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface" aria-hidden="true">
          <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span>{t("readingProgress", { percent: Math.round(progress * 100) })}</span>
          <span>{!writable || detail.isHistorical ? t("progressNotSavedHistorical") : progressState === "saving" ? t("savingProgress") : progressState === "saved" ? t("progressSaved") : ""}</span>
        </div>
      </section>

      {!writable ? <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">{t("readOnlyWorkspace")}</p> : null}
      {error ? <p className="rounded-lg border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger-deep" role="alert">{error}</p> : null}
      {notice ? <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted" role="status" data-testid="website-notice">{notice}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <main className="min-w-0 rounded-xl border border-border bg-white shadow-card">
            <header className="border-b border-border px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h1 className="text-xl font-semibold leading-snug">{resource.title}</h1>
                {snapshot ? (
                  <span className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] text-muted" data-testid="selected-snapshot-badge">
                    {detail.isHistorical ? t("historicalSnapshotShort", { version: snapshot.version }) : t("currentSnapshotShort", { version: snapshot.version })}
                  </span>
                ) : null}
              </div>
              {resource.description ? <p className="mt-1 text-sm leading-relaxed text-muted">{resource.description}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                <span className="font-mono" dir="ltr">{resource.domain}</span>
                {resource.author ? <span>{t("authorLine", { author: resource.author })}</span> : null}
                {resource.publishedAt ? <span>{t("publishedLine", { date: new Date(resource.publishedAt).toLocaleDateString() })}</span> : null}
                {resource.language ? <span>{t("languageLine", { language: resource.language })}</span> : null}
                <span>{t("versionShort", { version: resource.currentVersion })}</span>
                {resource.lastCheckedAt ? <span>{t("lastChecked", { date: new Date(resource.lastCheckedAt).toLocaleString() })}</span> : <>{resource.lastFetchedAt ? <span>{t("fetchedLine", { date: new Date(resource.lastFetchedAt).toLocaleString() })}</span> : null}</>}
                <span className={`rounded border px-1.5 py-0.5 text-[11px] ${changeStatusClass(resource.lastChangeStatus)}`}>{statusLabel(resource.lastChangeStatus)}</span>
              </div>
            </header>

            {detail.isHistorical && snapshot ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-border bg-warning-surface px-5 py-2.5 text-xs text-warning" data-testid="historical-snapshot-note">
                <span>{t("historicalSnapshot", { version: snapshot.version })}</span>
                {currentSnapshotId ? (
                  <button className="rounded border border-warning-border px-2 py-1 font-medium hover:bg-white/30" onClick={() => void viewSnapshot(currentSnapshotId)} type="button">
                    {t("returnToCurrent")}
                  </button>
                ) : null}
              </div>
            ) : null}
            {resource.lastChangeStatus !== "INITIAL" && resource.lastChangeStatus !== "UNCHANGED" && resource.lastChangeStatus !== "METADATA_ONLY" && resource.lastChangeStatus !== "CONTENT_CHANGED" && detail.latestAttempt && detail.latestAttempt.version > resource.currentVersion ? (
              <p className="border-b border-warning-border bg-warning-surface px-5 py-2.5 text-xs text-warning" data-testid="last-refresh-failure">
                {t("lastRefreshFailed", { code: resource.lastRefreshError ?? "unavailable", version: resource.currentVersion })}
              </p>
            ) : null}
            {snapshot?.embedBlocked ? (
              <p className="border-b border-warning-border bg-warning-surface px-5 py-2.5 text-xs text-warning" data-testid="embed-blocked-note">{t("embedBlockedNote")}</p>
            ) : null}
            {snapshot && snapshot.extractionStatus === "READY" && !snapshot.embedBlocked ? (
              <p className="border-b border-border bg-surface/50 px-5 py-2 text-[11px] text-muted">{t("cleanReadingNote")}</p>
            ) : null}

            {!snapshot || snapshot.extractionStatus === "FAILED" || !snapshot.textContent ? (
              <div className="p-6" data-testid="website-failure-state">
                <h2 className="font-semibold">{t("failureTitle")}</h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
                  {snapshot?.errorCode === "http_401" || snapshot?.errorCode === "http_403" || snapshot?.errorCode === "http_402"
                    ? t("failureRestricted")
                    : snapshot?.errorCode === "pdf_belongs_to_document_reader"
                      ? t("failurePdf")
                      : t("failureBody")}
                </p>
                <dl className="mt-3 grid gap-1 text-xs text-muted sm:grid-cols-2">
                  <div><dt className="inline font-medium text-ink">{t("failureCode")}: </dt><dd className="inline font-mono">{snapshot?.errorCode ?? "unavailable"}</dd></div>
                  <div><dt className="inline font-medium text-ink">HTTP: </dt><dd className="inline font-mono">{snapshot?.httpStatus ?? "—"}</dd></div>
                  <div><dt className="inline font-medium text-ink">{t("accessStatus")}: </dt><dd className="inline">{snapshot?.accessStatus ?? resource.accessStatus}</dd></div>
                </dl>
                {writable ? (
                  <button className="mt-4 rounded border border-border px-3 py-1.5 text-sm hover:bg-raised disabled:opacity-50" data-testid="website-retry-fetch" disabled={Boolean(busyAction)} onClick={() => void refreshSnapshot()} type="button">
                    {busyAction === "refresh" ? t("refreshing") : t("retryFetch")}
                  </button>
                ) : null}
                <p className="mt-4 text-xs text-muted">
                  {t("failureHonesty")} <a className="text-accent hover:underline" href={resource.normalizedUrl} rel="noopener noreferrer" target="_blank">{t("openSource")}</a>
                </p>
              </div>
            ) : (
              <div
                aria-label={t("readingRegion")}
                className="max-h-[calc(100vh-18rem)] min-h-[24rem] overflow-auto px-5 py-5 sm:px-7"
                data-testid="website-reading-view"
                onScroll={onScroll}
                onMouseUp={captureSelection}
                ref={scrollRef}
                role="document"
                tabIndex={0}
              >
                <article className="mx-auto max-w-3xl whitespace-pre-wrap break-words text-[15px] leading-[1.9] text-ink" dir="auto">
                  {snapshot.textContent}
                </article>
                {snapshot.truncated ? <p className="mx-auto mt-4 max-w-3xl rounded border border-border bg-surface px-3 py-2 text-xs text-muted">{t("truncatedNote")}</p> : null}
              </div>
            )}
          </main>

          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-version-compare">
            <h2 className="text-base font-semibold">{t("compareTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("compareHint")}</p>
            {detail.snapshots.length < 2 ? (
              <p className="mt-3 text-xs text-muted">{t("compareNeedTwo")}</p>
            ) : (
              <>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="grid min-w-0 gap-1 text-xs">
                    <span className="font-medium">{t("compareFrom")}</span>
                    <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm sm:w-auto" data-testid="compare-from" onChange={(event) => setCompareFrom(event.target.value)} value={compareFrom}>
                      {detail.snapshots.map((item) => (
                        <option key={item.id} value={item.version}>
                          v{item.version} · {statusLabel(item.changeStatus)} · {new Date(item.fetchedAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid min-w-0 gap-1 text-xs">
                    <span className="font-medium">{t("compareTo")}</span>
                    <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm sm:w-auto" data-testid="compare-to" onChange={(event) => setCompareTo(event.target.value)} value={compareTo}>
                      {detail.snapshots.map((item) => (
                        <option key={item.id} value={item.version}>
                          v{item.version} · {statusLabel(item.changeStatus)} · {new Date(item.fetchedAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="rounded border border-border px-3 py-1.5 text-sm hover:bg-raised disabled:opacity-50" data-testid="compare-run" disabled={comparing || !compareFrom || !compareTo || compareFrom === compareTo} onClick={() => void runCompare()} type="button">
                    {comparing ? t("comparing") : t("compareAction")}
                  </button>
                </div>
                {compareError ? <p className="mt-3 text-sm text-danger" role="alert">{compareError}</p> : null}
                {comparison ? (
                  <div className="mt-4 space-y-4" data-testid="compare-result">
                    <div className="rounded-lg border border-border bg-surface/40 p-3 text-xs">
                      <p className="font-medium">
                        {t("compareSummary", { from: comparison.from.version, to: comparison.to.version })}
                      </p>
                      <p className="mt-1 text-muted">
                        {comparison.from.extractionStatus === "READY" ? statusLabel(comparison.from.changeStatus) : t("snapshotFailedLabel")}
                        {" → "}
                        {comparison.to.extractionStatus === "READY" ? statusLabel(comparison.to.changeStatus) : t("snapshotFailedLabel")}
                      </p>
                      {comparison.textComparable ? (
                        <p className="mt-1 text-muted" data-testid="compare-stats">
                          {t("paragraphsStats", {
                            added: comparison.diff.stats.paragraphsAdded,
                            removed: comparison.diff.stats.paragraphsRemoved,
                            unchanged: comparison.diff.stats.paragraphsUnchanged
                          })}
                          {comparison.diff.stats.truncated ? ` · ${t("diffTruncated")}` : ""}
                        </p>
                      ) : (
                        <p className="mt-1 text-warning" data-testid="compare-unavailable">{t("compareUnavailable")}</p>
                      )}
                      {comparison.textComparable && comparison.contentSame ? (
                        <p className="mt-1 text-muted">{t("compareSame")}</p>
                      ) : null}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold">{t("metadataChanges")}</h3>
                      {comparison.metadataChanges.length === 0 ? (
                        <p className="mt-1 text-xs text-muted">{t("noMetadataChanges")}</p>
                      ) : (
                        <dl className="mt-2 grid gap-2 text-xs">
                          {comparison.metadataChanges.map((change) => (
                            <div className="rounded border border-border/70 bg-surface/40 p-2" key={change.field}>
                              <dt className="font-medium">{METADATA_FIELD_KEYS[change.field] ? t(METADATA_FIELD_KEYS[change.field]! as "field_title") : change.field}</dt>
                              <dd className="mt-1 grid gap-1 text-muted sm:grid-cols-2">
                                <span className="break-words"><span className="me-1 font-mono text-[10px] text-danger">−</span>{change.before ?? "—"}</span>
                                <span className="break-words"><span className="me-1 font-mono text-[10px] text-success">+</span>{change.after ?? "—"}</span>
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                    {comparison.textComparable ? (
                      <div>
                        <h3 className="text-sm font-semibold">{t("compareChanged")}</h3>
                        <div className="mt-2 max-h-96 space-y-2 overflow-auto rounded-lg border border-border bg-surface/30 p-3 text-xs" data-testid="compare-diff">
                          {comparison.diff.segments.map((segment, index) => (
                            <div
                              className={
                                segment.type === "added"
                                  ? "whitespace-pre-wrap break-words border-s-2 border-success bg-success-surface/60 ps-2 text-ink"
                                  : segment.type === "removed"
                                    ? "whitespace-pre-wrap break-words border-s-2 border-danger bg-danger-surface/60 ps-2 text-muted line-through"
                                    : "whitespace-pre-wrap break-words border-s-2 border-transparent ps-2 text-muted"
                              }
                              data-diff-type={segment.type}
                              key={index}
                            >
                              <span className="me-1.5 font-mono text-[10px] uppercase">
                                {segment.type === "added" ? t("added") : segment.type === "removed" ? t("removed") : t("unchanged")}
                              </span>
                              {segment.text}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-annotations">
            <h2 className="text-sm font-semibold">{t("annotationsTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("annotationsHint")}</p>
            {snapshot ? (
              <p className="mt-1 text-[11px] font-medium text-accent" data-testid="annotation-snapshot-target">
                {t("annotationSnapshot", { version: snapshot.version })}
              </p>
            ) : null}
            <form className="mt-3 space-y-2" onSubmit={(event) => void saveAnnotation(event)}>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">{t("quoteLabel")}</span>
                <textarea className="min-h-16 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" data-testid="annotation-quote" maxLength={2000} onChange={(event) => setQuote(event.target.value)} placeholder={t("quotePlaceholder")} value={quote} />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">{t("noteLabel")}</span>
                <textarea className="min-h-16 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" data-testid="annotation-note" maxLength={4000} onChange={(event) => setNote(event.target.value)} placeholder={t("notePlaceholder")} value={note} />
              </label>
              <label className="grid gap-1 text-xs">
                <span className="font-medium">{t("visibilityLabel")}</span>
                <select className="rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setVisibility(event.target.value as "PERSONAL" | "WORKSPACE")} value={visibility}>
                  <option value="PERSONAL">{t("visibilityPersonal")}</option>
                  <option value="WORKSPACE">{t("visibilityWorkspace")}</option>
                </select>
              </label>
              <button className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50" data-testid="annotation-save" disabled={savingAnnotation || !quote.trim() || !writable} type="submit">
                {savingAnnotation ? t("savingAnnotation") : t("saveAnnotation")}
              </button>
              {annotationError ? <p className="text-xs text-danger" role="alert">{annotationError}</p> : null}
            </form>
            {detail.annotations.length === 0 ? (
              <p className="mt-3 text-xs text-muted">{t("noAnnotations")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {detail.annotations.map((annotation) => (
                  <li className="rounded-lg border border-border/70 bg-surface/40 p-2.5 text-xs" data-testid="website-annotation-item" key={annotation.id}>
                    <blockquote className="border-s-2 border-accent/60 ps-2 italic text-ink">“{annotation.quote}”</blockquote>
                    {annotation.note ? <p className="mt-1.5 whitespace-pre-wrap text-muted">{annotation.note}</p> : null}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted">
                      <span>
                        {annotation.userName} · {annotation.visibility === "WORKSPACE" ? t("sharedLabel") : t("privateLabel")}
                        {annotation.snapshotVersion ? ` · ${t("annotationSnapshot", { version: annotation.snapshotVersion })}` : ` · ${t("annotationSnapshotUnknown")}`}
                      </span>
                      {annotation.isOwner && writable ? (
                        <button className="text-danger hover:underline" onClick={() => void deleteAnnotation(annotation.id)} type="button">{t("delete")}</button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-session">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{t("sessionTitle")}</h2>
                <p className="mt-1 text-[11px] text-muted">{t("sessionHost", { host: detail.session.domain })}</p>
              </div>
              {detail.session.configured ? (
                <span
                  className={
                    detail.session.status === "WORKING"
                      ? "rounded border border-success-border bg-success-surface px-1.5 py-0.5 text-[10px] text-success-deep"
                      : detail.session.status === "REJECTED"
                        ? "rounded border border-danger-border bg-danger-surface px-1.5 py-0.5 text-[10px] text-danger-deep"
                        : "rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted"
                  }
                  data-testid="website-session-status"
                >
                  {detail.session.status ? t(`sessionStatus_${detail.session.status}` as "sessionStatus_UNTESTED") : t("sessionNotConfigured")}
                </span>
              ) : (
                <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted" data-testid="website-session-status">{t("sessionNotConfigured")}</span>
              )}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted">{t("sessionHint")}</p>
            {detail.session.configured ? (
              <dl className="mt-2 grid gap-1 text-[11px] text-muted">
                <div><dt className="inline">{t("sessionHeaderLabel")}: </dt><dd className="inline font-mono">{detail.session.headerName}</dd></div>
                <div><dt className="inline">{t("sessionHintMasked", { hint: detail.session.hint ?? "••••" })}</dt></div>
                {detail.session.lastUsedAt ? <div>{t("sessionLastUsed", { date: new Date(detail.session.lastUsedAt).toLocaleString() })}</div> : null}
              </dl>
            ) : null}
            {writable ? (
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                <label className="grid gap-1 text-xs">
                  <span className="font-medium">{t("sessionHeaderLabel")}</span>
                  <select
                    className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm"
                    onChange={(event) => setSessionHeaderName(event.target.value as "COOKIE" | "AUTHORIZATION")}
                    value={sessionHeaderName}
                  >
                    <option value="COOKIE">{t("sessionCookieOption")}</option>
                    <option value="AUTHORIZATION">{t("sessionAuthorizationOption")}</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs">
                  <span className="font-medium">{t("sessionValueLabel")}</span>
                  <input
                    autoComplete="off"
                    className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm"
                    data-testid="website-session-value"
                    onChange={(event) => setSessionValue(event.target.value)}
                    placeholder={t("sessionValuePlaceholder")}
                    type="password"
                    value={sessionValue}
                  />
                </label>
                {sessionMessage ? (
                  <p className={sessionMessage.kind === "ok" ? "text-[11px] text-success" : "text-[11px] text-danger"} role="status" data-testid="website-session-message">
                    {sessionMessage.text}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button
                    className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50"
                    data-testid="website-session-save"
                    disabled={sessionBusy || sessionValue.trim().length < 8}
                    onClick={() => void saveSession()}
                    type="button"
                  >
                    {sessionBusy ? t("sessionSaving") : t("sessionSave")}
                  </button>
                  {detail.session.configured ? (
                    <button
                      className="rounded border border-danger-border px-3 py-1.5 text-xs text-danger hover:bg-danger-surface disabled:opacity-50"
                      data-testid="website-session-revoke"
                      disabled={sessionBusy}
                      onClick={() => void revokeSession()}
                      type="button"
                    >
                      {sessionBusy ? t("sessionRevoking") : t("sessionRevoke")}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>

          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-snapshot-history">
            <h2 className="text-sm font-semibold">{t("snapshotHistory")}</h2>
            <p className="mt-1 text-xs text-muted">{t("snapshotHistoryHint")}</p>
            <ol className="mt-3 space-y-2">
              {detail.snapshots.map((item) => (
                <li className="rounded-lg border border-border/70 bg-surface/30 p-2.5 text-xs" data-testid={`snapshot-row-${item.version}`} key={item.id}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold">v{item.version}</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {item.isCurrent ? <span className="rounded border border-success-border bg-success-surface px-1.5 py-0.5 text-[10px] text-success-deep">{t("currentBadge")}</span> : null}
                      {item.isSelected ? <span className="rounded border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[10px] text-accent">{t("viewing")}</span> : null}
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] ${changeStatusClass(item.changeStatus)}`}>{statusLabel(item.changeStatus)}</span>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{new Date(item.fetchedAt).toLocaleString()}</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {item.extractionStatus === "READY" ? t("status_READY") : t("status_FAILED")}
                    {item.errorCode ? ` · ${item.errorCode}` : ""}
                    {item.httpStatus ? ` · HTTP ${item.httpStatus}` : ""}
                  </p>
                  {item.comparedToVersion ? <p className="text-[10px] text-muted">{t("comparedTo", { version: item.comparedToVersion })}</p> : null}
                  {item.contentHash ? <p className="truncate font-mono text-[10px] text-muted" dir="ltr" title={item.contentHash}>{item.contentHash.slice(0, 26)}…</p> : null}
                  {!item.isSelected ? (
                    <button
                      className="mt-1.5 rounded border border-border px-2 py-1 text-[11px] hover:bg-raised disabled:opacity-50"
                      data-testid={`snapshot-view-${item.version}`}
                      disabled={Boolean(busyAction)}
                      onClick={() => void viewSnapshot(item.id)}
                      type="button"
                    >
                      {t("viewSnapshot")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>

          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-reports">
            <h2 className="text-sm font-semibold">{t("reportsTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("reportsHint")}</p>
            {writable ? (
              <form className="mt-3 grid gap-2 border-t border-border pt-3" data-testid="website-report-form" onSubmit={(event) => void createReport(event)}>
                <p className="text-xs font-medium">{t("createReportTitle")}</p>
                <label className="grid gap-1 text-[11px]">
                  <span className="font-medium">{t("createReportTitleLabel")}</span>
                  <input
                    className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-xs"
                    data-testid="website-report-title"
                    maxLength={200}
                    onChange={(event) => setReportTitle(event.target.value)}
                    placeholder={t("createReportTitlePlaceholder")}
                    value={reportTitle}
                  />
                </label>
                <label className="grid gap-1 text-[11px]">
                  <span className="font-medium">{t("createReportBodyLabel")}</span>
                  <textarea
                    className="min-h-16 w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-xs"
                    data-testid="website-report-body"
                    maxLength={20000}
                    onChange={(event) => setReportBody(event.target.value)}
                    placeholder={t("createReportBodyPlaceholder")}
                    value={reportBody}
                  />
                </label>
                <label className="grid gap-1 text-[11px]">
                  <span className="font-medium">{t("visibilityLabel")}</span>
                  <select
                    className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-xs"
                    onChange={(event) => setReportVisibility(event.target.value as "PERSONAL" | "WORKSPACE")}
                    value={reportVisibility}
                  >
                    <option value="PERSONAL">{t("visibilityPersonal")}</option>
                    <option value="WORKSPACE">{t("visibilityWorkspace")}</option>
                  </select>
                </label>
                {reportError ? <p className="text-[11px] text-danger" role="alert">{reportError}</p> : null}
                <button
                  className="justify-self-start rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50"
                  data-testid="website-report-save"
                  disabled={creatingReport || !reportTitle.trim()}
                  type="submit"
                >
                  {creatingReport ? t("creatingReport") : t("createReportAction")}
                </button>
              </form>
            ) : null}
            {detail.reports.length === 0 ? (
              <p className="mt-3 text-xs text-muted">{t("noReports")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {detail.reports.map((report) => (
                  <li className="rounded-lg border border-border/70 bg-surface/40 p-2.5 text-xs" data-testid="website-report-item" key={report.id}>
                    <p className="font-medium">{report.title}</p>
                    <p className="mt-1 text-[11px] text-muted">
                      {report.authorName} · {report.status} · {report.snapshotVersion ? t("reportSnapshot", { version: report.snapshotVersion }) : t("reportSnapshotUnknown")}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted">{new Date(report.updatedAt).toLocaleString()}</p>
                  </li>
                ))}
              </ul>
            )}
            <Link className="mt-3 inline-block text-xs text-accent hover:underline" href={`/reports?workspaceId=${encodeURIComponent(workspaceId)}`}>{t("openReportsPage")}</Link>
          </section>

          <section className="min-w-0 rounded-xl border border-border bg-white p-4 shadow-card">
            <h2 className="text-sm font-semibold">{t("metadataTitle")}</h2>
            <dl className="mt-2 grid gap-1.5 text-[11px]">
              <div><dt className="text-muted">{t("canonicalUrl")}</dt><dd className="break-all font-mono" dir="ltr">{resource.normalizedUrl}</dd></div>
              <div><dt className="text-muted">{t("resourceType")}</dt><dd>{resource.resourceType}</dd></div>
              <div><dt className="text-muted">{t("accessStatus")}</dt><dd>{snapshot?.accessStatus ?? resource.accessStatus}</dd></div>
              <div><dt className="text-muted">{t("extractor")}</dt><dd className="font-mono">{snapshot?.extractor ?? "—"} v{snapshot?.extractorVersion ?? "—"}</dd></div>
              <div><dt className="text-muted">{t("bytes")}</dt><dd>{snapshot?.byteLength ?? 0}</dd></div>
              <div><dt className="text-muted">{t("contentHash")}</dt><dd className="break-all font-mono" dir="ltr">{snapshot?.contentHash ?? "—"}</dd></div>
              {snapshot?.etag ? <div><dt className="text-muted">ETag</dt><dd className="break-all font-mono" dir="ltr">{snapshot.etag}</dd></div> : null}
              {snapshot?.lastModified ? <div><dt className="text-muted">Last-Modified</dt><dd className="break-all font-mono" dir="ltr">{snapshot.lastModified}</dd></div> : null}
              <div><dt className="text-muted">{t("createdBy")}</dt><dd>{resource.createdByName}</dd></div>
            </dl>
            {snapshot && snapshot.links.length > 0 ? (
              <details className="mt-3 border-t border-border pt-3">
                <summary className="cursor-pointer text-xs font-medium">{t("linksFound", { count: snapshot.links.length })}</summary>
                <ul className="mt-2 space-y-1">
                  {snapshot.links.slice(0, 30).map((link) => (
                    <li key={link.url}>
                      <button
                        className="w-full truncate text-start text-[11px] text-accent hover:underline disabled:opacity-50"
                        disabled={!writable || Boolean(busyAction)}
                        onClick={() => void openUrl(link.url)}
                        title={link.url}
                        type="button"
                      >
                        {link.text}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
