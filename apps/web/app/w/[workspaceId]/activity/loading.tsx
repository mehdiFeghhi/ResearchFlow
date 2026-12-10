export default function ActivityLoading() {
  return (
    <div className="space-y-3">
      <div className="h-8 w-56 animate-pulse rounded bg-surface" />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <div className="h-16 animate-pulse rounded border border-border bg-white" key={index} />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded border border-border bg-white" />
    </div>
  );
}
