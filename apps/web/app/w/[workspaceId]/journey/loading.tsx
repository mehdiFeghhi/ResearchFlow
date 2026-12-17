import { getTranslations } from "next-intl/server";

export default async function JourneyLoading() {
  const t = await getTranslations("journeyAtlas");
  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className="rf-journey-loading space-y-4"
      data-testid="journey-loading"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="rf-journey-eyebrow text-[10px] font-semibold uppercase tracking-[0.2em]">
            {t("title")}
          </p>
          <div className="mt-2 h-7 w-56 max-w-full rounded bg-shimmer" />
          <div className="mt-2 h-3 w-full max-w-xl rounded bg-shimmer" />
        </div>
        <p className="inline-flex items-center gap-2 text-xs text-muted" role="status">
          <span aria-hidden="true" className="rf-journey-loading-mark" />
          {t("loading")}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[250px_minmax(0,1fr)_320px]">
        <div className="rf-journey-loading-card h-80 rounded-xl border p-3">
          <div className="h-5 w-28 rounded bg-shimmer" />
          <div className="mt-3 space-y-2">
            <div className="h-12 rounded-lg bg-shimmer" />
            <div className="h-12 rounded-lg bg-shimmer" />
            <div className="h-12 rounded-lg bg-shimmer" />
          </div>
        </div>
        <div className="rf-journey-loading-card relative h-80 overflow-hidden rounded-xl border p-4">
          <div className="h-6 w-40 rounded bg-shimmer" />
          <div className="rf-journey-loading-carpet" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="relative mt-4 space-y-3">
            <div className="h-12 w-2/3 rounded-lg bg-shimmer" />
            <div className="h-12 w-1/2 rounded-lg bg-shimmer" />
          </div>
        </div>
        <div className="rf-journey-loading-card h-80 rounded-xl border p-4">
          <div className="h-5 w-24 rounded bg-shimmer" />
          <div className="mt-3 space-y-2">
            <div className="h-10 rounded-lg bg-shimmer" />
            <div className="h-10 rounded-lg bg-shimmer" />
            <div className="h-24 rounded-lg bg-shimmer" />
          </div>
        </div>
      </div>
    </div>
  );
}
