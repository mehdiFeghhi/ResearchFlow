export default function WorkspaceTasksLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-surface" />
        <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-surface" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="h-96 animate-pulse rounded border border-border bg-surface" />
        <div className="h-72 animate-pulse rounded border border-border bg-surface" />
      </div>
    </div>
  );
}
