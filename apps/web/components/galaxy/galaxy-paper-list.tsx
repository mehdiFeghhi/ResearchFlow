"use client";

import { useTranslations } from "next-intl";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import { RELATIONSHIP_STYLE } from "@/lib/galaxy/model";
import { DocumentGlyph } from "./galaxy-motif";
import { DOCUMENT_PALETTE } from "./galaxy-paper";
import { galaxyTheme } from "./galaxy-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";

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
  const resolvedTheme = useResolvedTheme();
  const palette = galaxyTheme(resolvedTheme);
  const colorFor = (paperId: string): string => {
    if (paperId === focalId) {
      return resolvedTheme === "light" ? palette.relationshipColors.CITES : DOCUMENT_PALETTE.ivory;
    }
    const edge = edges.find(
      (candidate) =>
        (candidate.sourcePaperId === focalId && candidate.targetPaperId === paperId) ||
        (candidate.targetPaperId === focalId && candidate.sourcePaperId === paperId)
    );
    return edge ? palette.relationshipColors[edge.type] : palette.relationshipColors.CITES;
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="galaxy-paper-list">
      <div className="border-b border-gold/15 px-3 py-2.5">
        <p className="rf-galaxy-eyebrow text-[11px] font-semibold uppercase tracking-[0.16em]">
          {t("nodeListLabel")}
        </p>
        <p className="mt-0.5 text-[11px] tabular-nums text-muted/80">
          {t("nodeListCount", { visible: visibleNodes.length, total: allNodeCount })}
        </p>
      </div>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {visibleNodes.map((node) => {
          const active = selectedId === node.id;
          const hovered = hoveredId === node.id;
          const isFocal = node.id === focalId;
          const accent = colorFor(node.id);
          return (
            <li key={node.id}>
              <button
                aria-pressed={active}
                className={`flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-start transition-colors ${
                  active
                    ? "border-gold/50 bg-gold/10"
                    : hovered
                      ? "border-border bg-raised/70"
                      : "border-transparent hover:border-gold/25 hover:bg-raised/50"
                }`}
                data-testid={`galaxy-list-node-${node.id}`}
                onClick={() => onSelect(node.id)}
                onFocus={() => onHover(node.id)}
                onMouseEnter={() => onHover(node.id)}
                onMouseLeave={() => onHover(null)}
                type="button"
              >
                <svg
                  aria-hidden="true"
                  className="mt-0.5 h-8 w-[25px] shrink-0 overflow-visible"
                  viewBox="0 0 52 66"
                >
                  <DocumentGlyph
                    accent={accent}
                    active={active}
                    focal={isFocal}
                    open={isFocal || active}
                    title={node.title}
                  />
                </svg>
                <span className="min-w-0 flex-1">
                  <span
                    className={`rf-galaxy-serif line-clamp-2 text-xs leading-snug ${
                      active ? "font-semibold text-ivory" : "font-medium text-ink"
                    }`}
                  >
                    {node.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted">
                    {node.year ? node.year : t("yearUnknown")}
                    {node.venue ? ` · ${node.venue}` : ""}
                  </span>
                  {isFocal ? (
                    <span className="mt-1 inline-flex rounded border border-gold/45 bg-gold/10 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-gold-bright">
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
