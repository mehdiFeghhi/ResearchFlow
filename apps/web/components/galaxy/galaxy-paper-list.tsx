"use client";

import { useTranslations } from "next-intl";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import { RELATIONSHIP_STYLE } from "@/lib/galaxy/model";

export function GalaxyPaperList({
  visibleNodes,
  allNodeCount,
  edges,
  focalId,
  selectedId,
  hoveredId,
  onSelect,
  onHover
}: {
  visibleNodes: readonly GalaxyPaperDto[];
  allNodeCount: number;
  edges: readonly GalaxyEdgeDto[];
  focalId: string;
  selectedId: string | null;
  hoveredId: string | null;
  onSelect: (paperId: string) => void;
  onHover: (paperId: string | null) => void;
}) {
  const t = useTranslations("galaxy");
  const colorFor = (paperId: string): string => {
    if (paperId === focalId) return "#f6f0e2";
    const edge = edges.find(
      (candidate) =>
        (candidate.sourcePaperId === focalId && candidate.targetPaperId === paperId) ||
        (candidate.targetPaperId === focalId && candidate.sourcePaperId === paperId)
    );
    return edge ? RELATIONSHIP_STYLE[edge.type].color : "#8fb6e8";
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="galaxy-paper-list">
      <div className="border-b border-border/50 px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {t("nodeListLabel")}
        </p>
        <p className="mt-0.5 text-[10px] tabular-nums text-muted/80">
          {t("nodeListCount", { visible: visibleNodes.length, total: allNodeCount })}
        </p>
      </div>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {visibleNodes.map((node) => {
          const active = selectedId === node.id;
          const hovered = hoveredId === node.id;
          return (
            <li key={node.id}>
              <button
                aria-label={t("selectPaperLabel", { title: node.title })}
                aria-pressed={active}
                className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-2 text-start transition-colors ${
                  active
                    ? "border-accent/45 bg-accent/10"
                    : hovered
                      ? "border-border bg-raised/70"
                      : "border-transparent hover:border-border/70 hover:bg-raised/50"
                }`}
                data-testid={`galaxy-list-node-${node.id}`}
                onClick={() => onSelect(node.id)}
                onFocus={() => onHover(node.id)}
                onMouseEnter={() => onHover(node.id)}
                onMouseLeave={() => onHover(null)}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: colorFor(node.id) }}
                />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[11px] font-medium leading-snug text-ink">
                    {node.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-muted">
                    {node.year ? node.year : t("yearUnknown")}
                    {node.venue ? ` · ${node.venue}` : ""}
                  </span>
                  {node.id === focalId ? (
                    <span className="mt-1 inline-flex rounded bg-ivory/10 px-1.5 py-0.5 text-[9px] text-ivory">
                      {t("focalBadge")}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
