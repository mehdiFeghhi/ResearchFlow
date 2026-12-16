"use client";

import { useTranslations } from "next-intl";
import { ALL_RELATIONSHIP_TYPES, RELATIONSHIP_STYLE } from "@/lib/galaxy/model";

export function GalaxyLegend({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("galaxy");
  return (
    <div
      aria-label={t("legendLabel")}
      className={`pointer-events-auto rounded-lg border border-border/60 bg-[#060d1a]/85 p-2 text-[10px] text-muted shadow-overlay backdrop-blur ${
        compact ? "max-w-[220px]" : ""
      }`}
      role="group"
    >
      <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-muted/80">
        {t("legendLabel")}
      </p>
      <ul className={`grid gap-x-3 gap-y-1 ${compact ? "grid-cols-1" : "grid-cols-2 2xl:grid-cols-3"}`}>
        {ALL_RELATIONSHIP_TYPES.map((type) => {
          const style = RELATIONSHIP_STYLE[type];
          return (
            <li className="flex min-w-0 items-center gap-1.5" key={type}>
              <svg aria-hidden="true" className="h-2.5 w-6 shrink-0" viewBox="0 0 24 10">
                <line
                  stroke={style.color}
                  strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                  strokeLinecap="round"
                  strokeWidth="1.8"
                  x1="1"
                  x2="23"
                  y1="5"
                  y2="5"
                />
              </svg>
              <span className="truncate">{t(style.labelKey)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
