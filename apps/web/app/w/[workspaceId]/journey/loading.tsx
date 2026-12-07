export default function JourneyLoading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-64 rounded bg-shimmer" />
      <div className="h-4 w-full max-w-2xl rounded bg-shimmer" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[250px_minmax(0,1fr)_320px]">
        <div className="h-80 rounded border border-border bg-white p-3">
          <div className="h-6 w-24 rounded bg-shimmer" />
          <div className="mt-3 space-y-2">
            <div className="h-12 rounded bg-shimmer" />
            <div className="h-12 rounded bg-shimmer" />
          </div>
        </div>
        <div className="h-80 rounded border border-border bg-white p-4">
          <div className="h-6 w-40 rounded bg-shimmer" />
          <div className="mt-4 space-y-3">
            <div className="h-16 rounded bg-shimmer" />
            <div className="h-16 rounded bg-shimmer" />
            <div className="h-16 rounded bg-shimmer" />
          </div>
        </div>
        <div className="h-80 rounded border border-border bg-white p-4">
          <div className="h-6 w-24 rounded bg-shimmer" />
          <div className="mt-3 space-y-2">
            <div className="h-10 rounded bg-shimmer" />
            <div className="h-10 rounded bg-shimmer" />
          </div>
        </div>
      </div>
    </div>
  );
}
