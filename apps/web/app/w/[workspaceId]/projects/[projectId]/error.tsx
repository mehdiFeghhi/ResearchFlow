"use client";

export default function ProjectDetailError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="space-y-3 rounded border border-border bg-white p-4 text-sm">
      <h1 className="text-lg font-semibold">Project could not be loaded</h1>
      <p className="text-muted">Please retry. If the problem continues, contact a Workspace owner.</p>
      <button
        type="button"
        className="rounded border border-border px-3 py-1.5"
        onClick={() => reset()}
      >
        Retry
      </button>
    </div>
  );
}
