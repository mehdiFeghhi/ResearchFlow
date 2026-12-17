"use client";

import { useTranslations } from "next-intl";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import { galaxyTheme } from "./galaxy-theme";
import {
  ALL_RELATIONSHIP_TYPES,
  RELATIONSHIP_STYLE,
  type GalaxyNodeFilters
} from "@/lib/galaxy/model";

export function GalaxyFiltersPanel({
  filters,
  onChange,
  providerOptions
}: {
  filters: GalaxyNodeFilters;
  onChange: (next: GalaxyNodeFilters) => void;
  providerOptions: readonly { slug: string; label: string }[];
}) {
  const t = useTranslations("galaxy");
  const palette = galaxyTheme(useResolvedTheme());
  const toggleType = (type: (typeof ALL_RELATIONSHIP_TYPES)[number]) => {
    const next = new Set(filters.types);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    onChange({ ...filters, types: next });
  };
  const parseYear = (value: string): number | null => {
    if (!value.trim()) return null;
    const parsed = Number.parseInt(value, 10);
    return Number.isInteger(parsed) ? parsed : null;
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3" data-testid="galaxy-filters">
      <div className="flex items-center justify-between gap-2">
        <h2 className="rf-galaxy-eyebrow text-[11px] font-semibold uppercase tracking-[0.16em]">
          {t("filtersTitle")}
        </h2>
        <button
          className="text-[11px] text-accent hover:underline"
          data-testid="galaxy-clear-filters"
          onClick={() =>
            onChange({
              types: new Set(ALL_RELATIONSHIP_TYPES),
              minYear: null,
              maxYear: null,
              author: "",
              venue: "",
              provider: ""
            })
          }
          type="button"
        >
          {t("filtersClear")}
        </button>
      </div>

      <fieldset className="mt-3">
        <legend className="text-[11px] font-medium uppercase tracking-wide text-muted/80">
          {t("filtersRelationships")}
        </legend>
        <div className="mt-1.5 space-y-1">
          {ALL_RELATIONSHIP_TYPES.map((type) => {
            const style = RELATIONSHIP_STYLE[type];
          const color = palette.relationshipColors[type];
            const checked = filters.types.has(type);
            return (
              <label
                className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-[11px] text-ink hover:bg-raised/60"
                key={type}
              >
                <input
                  checked={checked}
                  className="h-3.5 w-3.5 accent-accent"
                  data-testid={`galaxy-filter-type-${type}`}
                  onChange={() => toggleType(type)}
                  type="checkbox"
                />
                <svg aria-hidden="true" className="h-2.5 w-5 shrink-0" viewBox="0 0 20 8">
                  <line
                    stroke={color}
                    strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                    strokeWidth="2"
                    x1="1"
                    x2="19"
                    y1="4"
                    y2="4"
                  />
                </svg>
                <span
                  aria-hidden="true"
                  className="rf-directional w-3 shrink-0 text-center font-serif text-[11px]"
                  style={{ color }}
                >
                  {style.glyph}
                </span>
                <span>{t(style.labelKey)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-3">
        <legend className="text-[11px] font-medium uppercase tracking-wide text-muted/80">
          {t("filtersYear")}
        </legend>
        <div className="mt-1.5 flex items-center gap-2">
          <label className="min-w-0 flex-1 text-[11px] text-muted">
            <span className="block">{t("filtersYearMin")}</span>
            <input
              className="mt-1 h-9 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink focus:border-accent/50"
              data-testid="galaxy-filter-year-min"
              inputMode="numeric"
              onChange={(event) => onChange({ ...filters, minYear: parseYear(event.target.value) })}
              placeholder="1900"
              value={filters.minYear ?? ""}
            />
          </label>
          <label className="min-w-0 flex-1 text-[11px] text-muted">
            <span className="block">{t("filtersYearMax")}</span>
            <input
              className="mt-1 h-9 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink focus:border-accent/50"
              data-testid="galaxy-filter-year-max"
              inputMode="numeric"
              onChange={(event) => onChange({ ...filters, maxYear: parseYear(event.target.value) })}
              placeholder="2026"
              value={filters.maxYear ?? ""}
            />
          </label>
        </div>
      </fieldset>

      <label className="mt-3 block text-[11px] text-muted">
        <span className="font-medium uppercase tracking-wide text-muted/80">{t("filtersAuthor")}</span>
        <input
          className="mt-1 h-9 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink placeholder:text-muted/60 focus:border-accent/50"
          data-testid="galaxy-filter-author"
          onChange={(event) => onChange({ ...filters, author: event.target.value })}
          placeholder={t("filtersAuthorPlaceholder")}
          value={filters.author}
        />
      </label>

      <label className="mt-3 block text-[11px] text-muted">
        <span className="font-medium uppercase tracking-wide text-muted/80">{t("filtersVenue")}</span>
        <input
          className="mt-1 h-9 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink placeholder:text-muted/60 focus:border-accent/50"
          data-testid="galaxy-filter-venue"
          onChange={(event) => onChange({ ...filters, venue: event.target.value })}
          placeholder={t("filtersVenuePlaceholder")}
          value={filters.venue}
        />
      </label>

      <label className="mt-3 block text-[11px] text-muted">
        <span className="font-medium uppercase tracking-wide text-muted/80">{t("filtersProvider")}</span>
        <select
          className="mt-1 h-9 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink focus:border-accent/50"
          data-testid="galaxy-filter-provider"
          onChange={(event) => onChange({ ...filters, provider: event.target.value })}
          value={filters.provider}
        >
          <option value="">{t("filtersProviderAll")}</option>
          {providerOptions.map((provider) => (
            <option key={provider.slug} value={provider.slug}>
              {provider.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
