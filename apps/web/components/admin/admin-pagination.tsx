import Link from "next/link";

export function AdminPagination({
  page,
  totalPages,
  baseHref,
  params
}: {
  page: number;
  totalPages: number;
  baseHref: string;
  params: Record<string, string | undefined>;
}) {
  if (totalPages <= 1) return null;
  const hrefFor = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) search.set(key, value);
    }
    search.set("page", String(target));
    return `${baseHref}?${search.toString()}`;
  };
  return (
    <nav className="mt-3 flex items-center justify-between gap-3 text-xs">
      {page > 1 ? <Link className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href={hrefFor(page - 1)}>←</Link> : <span />}
      <span className="text-muted">{page} / {totalPages}</span>
      {page < totalPages ? <Link className="rounded border border-border px-2.5 py-1.5 text-muted hover:text-ink" href={hrefFor(page + 1)}>→</Link> : <span />}
    </nav>
  );
}
