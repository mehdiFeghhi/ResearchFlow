"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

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
    createdByName: string;
    createdAt: string;
    updatedAt: string;
  };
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
    extractionStatus: "READY" | "FAILED";
    errorCode: string | null;
    fetchedAt: string;
  } | null;
  snapshots: Array<{ id: string; version: number; fetchedAt: string; extractionStatus: string; httpStatus: number | null; errorCode: string | null }>;
  annotations: Array<{ id: string; quote: string; note: string; visibility: string; snapshotId: string | null; userName: string; createdAt: string; isOwner: boolean }>;
  readingState: { progress: number; scrollOffset: number; lastSnapshotId: string | null; updatedAt: string } | null;
};

type WebsiteTab = { id: string; title: string; domain: string; extractionStatus: string };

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
  const [busyAction, setBusyAction] = useState<"navigate" | "refresh" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [quote, setQuote] = useState("");
  const [note, setNote] = useState("");
  const [visibility, setVisibility] = useState<"PERSONAL" | "WORKSPACE">("PERSONAL");
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [annotationError, setAnnotationError] = useState("");
  const [progress, setProgress] = useState(detail.readingState?.progress ?? 0);
  const [progressState, setProgressState] = useState<"idle" | "saving" | "saved">("idle");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const restoredRef = useRef(false);

  useEffect(() => {
    setDetail(initialDetail);
    setAddress(initialDetail.resource.normalizedUrl);
  }, [initialDetail]);

  // Restore reading position once per website/snapshot.
  useEffect(() => {
    if (restoredRef.current) return;
    const state = detail.readingState;
    const element = scrollRef.current;
    if (!state || !element) return;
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
  }, [detail.readingState, detail.snapshot]);

  const persistProgress = useCallback(
    (nextProgress: number, scrollOffset: number) => {
      if (!writable) return;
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
    [detail.resource.id, detail.snapshot?.id, workspaceId, writable]
  );

  function onScroll() {
    const element = scrollRef.current;
    if (!element) return;
    const max = Math.max(1, element.scrollHeight - element.clientHeight);
    const next = Math.min(1, Math.max(0, element.scrollTop / max));
    setProgress(next);
    if (!writable) return;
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

  async function refreshSnapshot() {
    if (busyAction) return;
    setBusyAction("refresh");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/w/${workspaceId}/websites/${detail.resource.id}/refresh`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { error?: string; website?: WebsiteDetail } | null;
      if (!response.ok || !body?.website) {
        setError(body?.error ?? t("refreshFailed"));
        return;
      }
      setDetail(body.website);
      setAddress(body.website.resource.normalizedUrl);
      restoredRef.current = false;
      setNotice(t("refreshed", { version: body.website.resource.currentVersion }));
    } catch {
      setError(t("refreshFailed"));
    } finally {
      setBusyAction(null);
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
      setDetail((current) => ({ ...current, annotations: [body.annotation!, ...current.annotations] }));
      setQuote("");
      setNote("");
    } catch {
      setAnnotationError(t("annotationFailed"));
    } finally {
      setSavingAnnotation(false);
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

  const snapshot = detail.snapshot;
  const resource = detail.resource;

  return (
    <div className="space-y-3" data-testid="website-browser">
      <section className="rounded-xl border border-border bg-white p-3 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button aria-label={t("back")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink" data-testid="browser-back" onClick={() => router.back()} type="button">←</button>
            <button aria-label={t("forward")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink" data-testid="browser-forward" onClick={() => router.forward()} type="button">→</button>
            <button aria-label={t("reload")} className="rounded border border-border px-2.5 py-1.5 text-sm text-muted hover:text-ink disabled:opacity-50" data-testid="browser-reload" disabled={Boolean(busyAction) || !writable} onClick={() => void refreshSnapshot()} title={t("reloadHint")} type="button">⟳</button>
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
            <button className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-[#04121a] disabled:opacity-50" data-testid="browser-go" disabled={Boolean(busyAction) || !writable} type="submit">
              {busyAction === "navigate" ? t("opening") : t("open")}
            </button>
          </form>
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
        <div className="mt-1 flex items-center justify-between text-[11px] text-muted">
          <span>{t("readingProgress", { percent: Math.round(progress * 100) })}</span>
          <span>{progressState === "saving" ? t("savingProgress") : progressState === "saved" ? t("progressSaved") : ""}</span>
        </div>
      </section>

      {!writable ? <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">{t("readOnlyWorkspace")}</p> : null}
      {error ? <p className="rounded-lg border border-danger-border bg-danger-surface px-3 py-2 text-sm text-danger-deep" role="alert">{error}</p> : null}
      {notice ? <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted" role="status">{notice}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <main className="min-w-0 rounded-xl border border-border bg-white shadow-card">
          <header className="border-b border-border px-5 py-4">
            <h1 className="text-xl font-semibold leading-snug">{resource.title}</h1>
            {resource.description ? <p className="mt-1 text-sm leading-relaxed text-muted">{resource.description}</p> : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span className="font-mono" dir="ltr">{resource.domain}</span>
              {resource.author ? <span>{t("authorLine", { author: resource.author })}</span> : null}
              {resource.publishedAt ? <span>{t("publishedLine", { date: new Date(resource.publishedAt).toLocaleDateString() })}</span> : null}
              {resource.language ? <span>{t("languageLine", { language: resource.language })}</span> : null}
              <span>{t("versionShort", { version: resource.currentVersion })}</span>
              {resource.lastFetchedAt ? <span>{t("fetchedLine", { date: new Date(resource.lastFetchedAt).toLocaleString() })}</span> : null}
            </div>
          </header>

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
                <div><dt className="inline font-medium text-ink">{t("accessStatus")}: </dt><dd className="inline">{resource.accessStatus}</dd></div>
              </dl>
              {writable ? (
                <button className="mt-4 rounded border border-border px-3 py-1.5 text-sm hover:bg-raised disabled:opacity-50" disabled={Boolean(busyAction)} onClick={() => void refreshSnapshot()} type="button">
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

        <aside className="min-w-0 space-y-4">
          <section className="rounded-xl border border-border bg-white p-4 shadow-card" data-testid="website-annotations">
            <h2 className="text-sm font-semibold">{t("annotationsTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("annotationsHint")}</p>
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
              <button className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-[#04121a] disabled:opacity-50" data-testid="annotation-save" disabled={savingAnnotation || !quote.trim() || !writable} type="submit">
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
                      <span>{annotation.userName} · {annotation.visibility === "WORKSPACE" ? t("sharedLabel") : t("privateLabel")}</span>
                      {annotation.isOwner && writable ? (
                        <button className="text-danger hover:underline" onClick={() => void deleteAnnotation(annotation.id)} type="button">{t("delete")}</button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-white p-4 shadow-card">
            <h2 className="text-sm font-semibold">{t("metadataTitle")}</h2>
            <dl className="mt-2 grid gap-1.5 text-[11px]">
              <div><dt className="text-muted">{t("canonicalUrl")}</dt><dd className="break-all font-mono" dir="ltr">{resource.normalizedUrl}</dd></div>
              <div><dt className="text-muted">{t("resourceType")}</dt><dd>{resource.resourceType}</dd></div>
              <div><dt className="text-muted">{t("accessStatus")}</dt><dd>{resource.accessStatus}</dd></div>
              <div><dt className="text-muted">{t("extractor")}</dt><dd className="font-mono">{snapshot?.extractor ?? "—"} v{snapshot?.extractorVersion ?? "—"}</dd></div>
              <div><dt className="text-muted">{t("bytes")}</dt><dd>{snapshot?.byteLength ?? 0}</dd></div>
              <div><dt className="text-muted">{t("contentHash")}</dt><dd className="break-all font-mono" dir="ltr">{snapshot?.contentHash ?? "—"}</dd></div>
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
