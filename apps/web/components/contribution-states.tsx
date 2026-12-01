"use client";

import React from "react";
/** P3-T07 — the three list states, kept presentational so they are testable
 * without a DOM harness. The panel owns the data fetch and chooses one. */

export function ContributionLoading({ label }: { label: string }) {
  return (
    <div role="status" data-testid="contribution-loading" className="rounded border border-border bg-white p-6 text-sm text-muted">
      {label}
    </div>
  );
}

export function ContributionEmpty({ label }: { label: string }) {
  return (
    <p data-testid="contribution-empty" className="rounded border border-border bg-white p-6 text-sm text-muted">
      {label}
    </p>
  );
}

export function ContributionError({
  label,
  retryLabel,
  onRetry
}: {
  label: string;
  retryLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" data-testid="contribution-error" className="rounded border border-danger-border bg-danger-surface p-4 text-sm text-danger-deep">
      <p>{label}</p>
      <button
        type="button"
        data-testid="contribution-retry"
        className="mt-2 rounded border border-control px-2 py-1 text-xs"
        onClick={onRetry}
      >
        {retryLabel}
      </button>
    </div>
  );
}
