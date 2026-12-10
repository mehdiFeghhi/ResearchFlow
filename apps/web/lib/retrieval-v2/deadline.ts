/**
 * T3-7 remediation — request-scoped retrieval deadline.
 *
 * The overall retrieval budget is a hard orchestration deadline: every stage
 * checks it, stages are raced against an abort signal, and no success response
 * may be materialized after it expires. Individual channel budgets are separate
 * and only degrade the affected channel; they never substitute for the overall
 * deadline.
 *
 * Cancellation limits (documented, not hidden):
 *   - HTTP transports that accept an `AbortSignal` (Qdrant via `safeFetchUrl`)
 *     are actually cancelled.
 *   - PostgreSQL statements that set `statement_timeout` are cancelled by the
 *     server.
 *   - A stage driven by an injected dependency that ignores its timeout cannot
 *     be forcibly stopped. The orchestration stops waiting and never returns a
 *     result from it, but the underlying work may finish in the background.
 */

import { RetrievalV2Error } from "./types";

export type RetrievalDeadline = {
  readonly signal: AbortSignal;
  readonly budgetMs: number;
  readonly startedAt: number;
  elapsed(): number;
  remainingMs(): number;
  expired(): boolean;
  check(stage: string): void;
  race<T>(work: Promise<T>, stage: string): Promise<T>;
  /**
   * Run one channel stage under its own budget. Expiry resolves with the
   * caller's degradation value; only the overall signal rejects. The losing
   * promise keeps a rejection handler through `Promise.race`.
   */
  stage<T>(work: Promise<T>, maxMs: number, onTimeout: () => T): Promise<T>;
  stageBudget(maxMs: number): number;
  dispose(): void;
};

export type RetrievalDeadlineOptions = {
  budgetMs: number;
  startedAt: number;
  now: () => number;
  /** Request abort signal (for example, `request.signal`). */
  externalSignal?: AbortSignal;
  /** Test seam: replace `setTimeout` so fake clocks can drive expiry. */
  schedule?: (callback: () => void, ms: number) => () => void;
};

export function retrievalTimeoutError(): RetrievalV2Error {
  return new RetrievalV2Error("RETRIEVAL_TIMEOUT", "Retrieval timed out.", 504);
}

function defaultSchedule(callback: () => void, ms: number): () => void {
  const timer = setTimeout(callback, Math.max(1, Math.trunc(ms)));
  return () => clearTimeout(timer);
}

export function createRetrievalDeadline(options: RetrievalDeadlineOptions): RetrievalDeadline {
  const schedule = options.schedule ?? defaultSchedule;
  const controller = new AbortController();
  const externalSignal = options.externalSignal;
  let timerCancel: (() => void) | null = null;

  const abort = () => {
    if (!controller.signal.aborted) controller.abort();
  };

  const onExternalAbort = () => abort();
  if (externalSignal) {
    if (externalSignal.aborted) abort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  if (!controller.signal.aborted) {
    timerCancel = schedule(abort, options.budgetMs);
  }

  const elapsed = () => Math.max(0, options.now() - options.startedAt);
  const remainingMs = () => Math.max(0, options.budgetMs - elapsed());
  const expired = () => controller.signal.aborted || remainingMs() <= 0;

  const check = (stage: string): void => {
    if (expired()) {
      // `stage` is for internal diagnostics only; the caller-facing message
      // stays uniform and never reveals where the deadline was reached.
      void stage;
      throw retrievalTimeoutError();
    }
  };

  const race = async <T>(work: Promise<T>, stage: string): Promise<T> => {
    check(stage);
    const signal = controller.signal;
    let onAbort: (() => void) | null = null;
    const aborted = new Promise<never>((_, reject) => {
      if (signal.aborted) {
        reject(retrievalTimeoutError());
        return;
      }
      onAbort = () => reject(retrievalTimeoutError());
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([work, aborted]);
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  };

  const stageBudget = (maxMs: number) => Math.max(0, Math.min(maxMs, remainingMs()));

  const stage = async <T>(work: Promise<T>, maxMs: number, onTimeout: () => T): Promise<T> => {
    check("stage");
    const budget = stageBudget(maxMs);
    if (budget <= 0) {
      void work.catch(() => undefined);
      return onTimeout();
    }
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onAbort: (() => void) | null = null;
    const timeout = new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(onTimeout()), Math.max(1, Math.trunc(budget)));
    });
    const aborted = new Promise<never>((_, reject) => {
      if (signal.aborted) {
        reject(retrievalTimeoutError());
        return;
      }
      onAbort = () => reject(retrievalTimeoutError());
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([work, timeout, aborted]);
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  };

  const dispose = () => {
    if (timerCancel) {
      timerCancel();
      timerCancel = null;
    }
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    budgetMs: options.budgetMs,
    startedAt: options.startedAt,
    elapsed,
    remainingMs,
    expired,
    check,
    race,
    stage,
    stageBudget,
    dispose
  };
}
