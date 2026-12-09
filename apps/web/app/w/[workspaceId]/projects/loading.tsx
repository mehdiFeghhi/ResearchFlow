export default function ProjectListLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-56 animate-pulse rounded bg-surface" />
      <div className="h-32 animate-pulse rounded border border-border bg-white" />
      <div className="h-64 animate-pulse rounded border border-border bg-white" />
    </div>
  );
}
