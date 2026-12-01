import { getTranslations } from "next-intl/server";

/** Mirrors the two-column Topic hierarchy / graph shell. */
export default async function TopicsLoading() {
  const t = await getTranslations("common");

  return (
    <div role="status" aria-label={t("loading")} className="space-y-4">
      <div aria-hidden className="space-y-2">
        <div className="skeleton h-8 w-28" />
        <div className="skeleton h-4 w-80 max-w-full" />
      </div>
      <div aria-hidden className="flex gap-2 border-b border-border pb-2">
        <div className="skeleton h-8 w-20" />
        <div className="skeleton h-8 w-28" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        <div aria-hidden className="space-y-2 rounded border border-border bg-white p-3 shadow-card">
          <div className="skeleton h-5 w-28" />
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="skeleton h-7 w-full" />
          ))}
        </div>
        <div aria-hidden className="rounded border border-border bg-white p-4 shadow-card">
          <div className="skeleton h-7 w-1/2" />
          <div className="skeleton mt-3 h-4 w-3/4" />
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="skeleton h-4 w-24" />
              <div className="skeleton h-4 w-32" />
            </div>
            <div className="space-y-2">
              <div className="skeleton h-4 w-24" />
              <div className="skeleton h-4 w-32" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
