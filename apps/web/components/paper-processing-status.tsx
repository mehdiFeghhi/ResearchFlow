"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

/**
 * T3-6/D-T36-07 — minimal paper processing status surface.
 *
 * It renders the read-only status contract beside existing paper metadata:
 * a state badge, the current version number, a distinct failed/no-text state,
 * and a permission-aware reprocess action. Polling is bounded to in-progress
 * states and stops as soon as the document is settled. No other product area
 * is redesigned.
 */

type ProcessingState =
  | "NONE"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "NO_EXTRACTABLE_TEXT"
  | "FAILED"
  | "REPROCESSING";

type VersionSummary = { id: string; version: number; status: string };
type RunSummary = { status: string };
type TaskSummary = { status: string };

type EmbeddingSummary = {
  activeGenerationId: string | null;
  status: string | null;
  configFingerprint: string | null;
  expectedChunks: number;
  embeddedChunks: number;
  syncedChunks: number;
  current: boolean;
};

type ProcessingStatus = {
  documentId: string | null;
  paperId: string;
  usable: boolean;
  state: ProcessingState;
  currentVersion: VersionSummary | null;
  latestVersion: VersionSummary | null;
  latestExtractionRun?: RunSummary | null;
  latestTask?: TaskSummary | null;
  embedding?: EmbeddingSummary | null;
  permissions?: { canReprocess?: boolean };
};

type EmbeddingView = {
  key: string;
  tone: "ready" | "pending" | "failed" | "muted";
  progress?: { embedded: number; synced: number; expected: number };
};

/**
 * M6 — extraction readiness and search readiness are different facts. A
 * document can be READY to read while its embedding generation is still
 * pending, failed or missing. This derives the second fact from the existing
 * `embedding` summary; it does not introduce a new status field.
 */
function embeddingView(status: ProcessingStatus): EmbeddingView | null {
  if (status.state !== "READY") return null;
  const embedding = status.embedding;
  if (!embedding) return { key: "embeddingNotIndexed", tone: "muted" };
  if (embedding.status === "READY") {
    return embedding.current
      ? { key: "embeddingReady", tone: "ready" }
      : { key: "embeddingStale", tone: "muted" };
  }
  if (embedding.status === "FAILED") return { key: "embeddingFailed", tone: "failed" };
  if (embedding.status === "SUPERSEDED") return { key: "embeddingNotIndexed", tone: "muted" };
  return {
    key: "embeddingPending",
    tone: "pending",
    progress: {
      embedded: embedding.embeddedChunks,
      synced: embedding.syncedChunks,
      expected: embedding.expectedChunks
    }
  };
}

const IN_PROGRESS: ReadonlySet<ProcessingState> = new Set([
  "QUEUED",
  "PROCESSING",
  "REPROCESSING"
]);

const ACTIVE_TASK: ReadonlySet<string> = new Set(["PENDING", "QUEUED", "RUNNING"]);

const POLL_INTERVAL_MS = 4_000;

/**
 * F-01 — the aggregate `state` is the current-version usability state. A newer
 * attempt that is still queued/processing is reported through the latest-version
 * and latest-task fields, so polling must follow it even while the badge stays
 * READY. Otherwise the latest-attempt details would go stale.
 */
function latestAttemptInProgress(status: ProcessingStatus): boolean {
  if (status.latestTask && ACTIVE_TASK.has(status.latestTask.status)) return true;
  if (status.latestExtractionRun?.status === "RUNNING") return true;
  return Boolean(
    status.latestVersion &&
      status.latestVersion.id !== status.currentVersion?.id &&
      (status.latestVersion.status === "PENDING" ||
        status.latestVersion.status === "PROCESSING")
  );
}

/**
 * A failure on a newer attempt must remain visible even when the aggregate state
 * is READY because the previous version is still usable.
 */
function latestAttemptFailed(status: ProcessingStatus): boolean {
  if (status.state === "FAILED") return true;
  if (status.latestTask?.status === "FAILED") return true;
  if (status.latestExtractionRun?.status === "FAILED") return true;
  return Boolean(
    status.latestVersion &&
      status.latestVersion.id !== status.currentVersion?.id &&
      status.latestVersion.status === "FAILED"
  );
}

/** A newer no-text attempt is likewise visible without downgrading READY. */
function latestAttemptNoText(status: ProcessingStatus): boolean {
  if (status.state === "NO_EXTRACTABLE_TEXT") return true;
  return Boolean(
    status.latestVersion &&
      status.latestVersion.id !== status.currentVersion?.id &&
      status.latestVersion.status === "NO_EXTRACTABLE_TEXT"
  );
}

export function PaperProcessingStatus({
  paperId,
  workspaceId,
  canReprocess
}: {
  paperId: string;
  workspaceId: string;
  canReprocess: boolean;
}) {
  const t = useTranslations("processing");
  const [status, setStatus] = useState<ProcessingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    clearTimer();
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/papers/${encodeURIComponent(paperId)}/processing`,
        { cache: "no-store", signal: controller.signal }
      );
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as ProcessingStatus;
      if (!mounted.current) return;
      setStatus(data);
      if (IN_PROGRESS.has(data.state) || latestAttemptInProgress(data)) {
        timer.current = setTimeout(() => void load(), POLL_INTERVAL_MS);
      }
    } catch {
      // A transient poll failure must not erase the last known state or show a
      // raw transport error. The next explicit action or page load retries.
    }
  }, [clearTimer, paperId, workspaceId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      clearTimer();
      inFlight.current?.abort();
    };
  }, [clearTimer, load]);

  const reprocess = useCallback(async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/papers/${encodeURIComponent(paperId)}/reprocess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
        cache: "no-store"
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; message?: string }
        | null;
      if (!response.ok) {
        if (payload?.error === "reprocess_in_progress") {
          setError(t("reprocessInProgress"));
        } else if (payload?.error === "document_processing_requires_s3") {
          setError(t("storageUnsupported"));
        } else {
          setError(t("reprocessFailed"));
        }
      } else {
        setError(null);
      }
      await load();
    } catch {
      setError(t("reprocessFailed"));
    } finally {
      if (mounted.current) setPending(false);
    }
  }, [load, paperId, pending, t]);

  if (!status) {
    return null;
  }

  const canShow = Boolean(status.documentId) || status.state !== "NONE";
  if (!canShow) {
    return null;
  }

  const label = t(`badge${status.state}`);
  const showFailedHint = latestAttemptFailed(status);
  const showNoTextHint = latestAttemptNoText(status);
  const attemptInProgress = latestAttemptInProgress(status);
  const embedding = embeddingView(status);
  const badgeClass =
    status.state === "READY"
      ? "border-success-border bg-success-surface text-success"
      : status.state === "FAILED"
        ? "border-danger-border bg-danger-surface text-danger-deep"
        : "border-border bg-surface text-muted";

  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
      data-testid="paper-processing-status"
    >
      <span
        className={`rounded border px-1.5 py-0.5 font-medium ${badgeClass}`}
        data-testid="processing-badge"
        data-state={status.state}
      >
        {label}
      </span>
      {status.currentVersion ? (
        <span className="text-muted" data-testid="current-version">
          {t("currentVersion", { version: status.currentVersion.version })}
        </span>
      ) : null}
      {status.latestVersion &&
      status.currentVersion &&
      status.latestVersion.id !== status.currentVersion.id ? (
        <span className="text-muted">
          {t("latestVersion", { version: status.latestVersion.version })}
        </span>
      ) : null}
      {embedding ? (
        <span
          className={
            embedding.tone === "ready"
              ? "text-success"
              : embedding.tone === "failed"
                ? "text-danger"
                : "text-muted"
          }
          data-testid="processing-embedding"
          data-state={embedding.key}
        >
          {t(embedding.key)}
          {embedding.progress && embedding.progress.expected > 0
            ? ` ${t("embeddingProgress", {
                embedded: embedding.progress.embedded,
                expected: embedding.progress.expected
              })}`
            : null}
        </span>
      ) : null}
      {showFailedHint ? (
        <span className="text-danger" role="status" data-testid="processing-failed-hint">
          {t("failedHint")}
        </span>
      ) : null}
      {showNoTextHint ? (
        <span className="text-muted" role="status" data-testid="processing-no-text-hint">
          {t("noTextHint")}
        </span>
      ) : null}
      {canReprocess ? (
        <button
          type="button"
          onClick={() => void reprocess()}
          disabled={
            pending ||
            status.state === "PROCESSING" ||
            status.state === "QUEUED" ||
            attemptInProgress
          }
          className="rounded border border-border px-2 py-0.5 text-xs text-muted transition-colors duration-150 hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-60"
          data-testid="reprocess-button"
        >
          {pending ? t("reprocessing") : t("reprocess")}
        </button>
      ) : null}
      {error ? (
        <span className="text-danger" role="alert" data-testid="processing-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}
