"use client";

import { useTranslations } from "next-intl";
import { ALL_RELATIONSHIP_TYPES, RELATIONSHIP_STYLE } from "@/lib/galaxy/model";
import { galaxyTheme } from "./galaxy-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";

export function GalaxyLegend({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("galaxy");
  const palette = galaxyTheme(useResolvedTheme());
  return (
    <div
      aria-label={t("legendLabel")}
      className={`rf-galaxy-panel pointer-events-auto rounded-lg border p-2.5 text-[11px] text-muted shadow-overlay backdrop-blur ${
        compact ? "max-w-[246px]" : ""
      }`}
      role="group"
    >
      <p className="rf-galaxy-eyebrow mb-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
        {t("legendLabel")}
      </p>
      <ul className={`grid gap-x-3 gap-y-1.5 ${compact ? "grid-cols-1" : "grid-cols-2 2xl:grid-cols-3"}`}>
        {ALL_RELATIONSHIP_TYPES.map((type) => {
          const style = RELATIONSHIP_STYLE[type];
          const color = palette.relationshipColors[type];
          return (
            <li className="flex min-w-0 items-center gap-1.5" key={type}>
              <svg aria-hidden="true" className="h-3 w-7 shrink-0" viewBox="0 0 28 12">
                <line
                  stroke={color}
                  strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                  strokeLinecap="round"
                  strokeWidth="2"
                  x1="1"
                  x2="27"
                  y1="6"
                  y2="6"
                />
              </svg>
              <span
                aria-hidden="true"
                className="rf-directional w-3 shrink-0 text-center font-serif text-[11px]"
                style={{ color }}
              >
                {style.glyph}
              </span>
              <span className="truncate">{t(style.labelKey)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
