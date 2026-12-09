export default function ProjectDetailLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-64 animate-pulse rounded bg-surface" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="h-64 animate-pulse rounded border border-border bg-white" />
        <div className="h-64 animate-pulse rounded border border-border bg-white" />
      </div>
    </div>
  );
}
