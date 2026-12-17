"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { GalaxyEdgeDto, GalaxyNeighborhoodDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import {
  RELATIONSHIP_STYLE,
  explainRelationship,
  hashStringToUnit
} from "@/lib/galaxy/model";
import {
  buildGalaxyHref,
  buildPaperGalaxyOrigin,
  type GalaxyOrigin
} from "@/lib/galaxy/navigation";
import { DocumentGlyph, RelationshipArrowMarker } from "./galaxy-motif";
import { DOCUMENT_PALETTE } from "./galaxy-paper";
import { galaxyTheme } from "./galaxy-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import { readLibraryQuery } from "./session-state";
import { markPortalEntry } from "./session-state";

const VIEW = 120;
const CENTER = VIEW / 2;

type PortalNode = {
  paper: GalaxyPaperDto;
  x: number;
  y: number;
  edge: GalaxyEdgeDto | null;
  width: number;
  height: number;
};

function portalNodes(data: GalaxyNeighborhoodDto): PortalNode[] {
  const focal = data.nodes.find((node) => node.id === data.focalPaperId);
  if (!focal) return [];
  const neighbors = data.nodes
    .filter((node) => node.id !== data.focalPaperId)
    .slice(0, 7);
  const focalEdges = data.edges.filter(
    (edge) =>
      (edge.sourcePaperId === data.focalPaperId && neighbors.some((n) => n.id === edge.targetPaperId)) ||
      (edge.targetPaperId === data.focalPaperId && neighbors.some((n) => n.id === edge.sourcePaperId))
  );
  const focalHeight = 35;
  const focalWidth = (focalHeight * 52) / 66;
  const out: PortalNode[] = [
    { paper: focal, x: CENTER, y: CENTER, edge: null, width: focalWidth, height: focalHeight }
  ];
  const baseAngle = hashStringToUnit(data.focalPaperId) * Math.PI * 2;
  neighbors.forEach((paper, index) => {
    const angle = baseAngle + (index / Math.max(neighbors.length, 1)) * Math.PI * 2;
    const radius = neighbors.length === 1 ? 35 : 34 + (hashStringToUnit(paper.id) - 0.5) * 6;
    const edge = focalEdges.find((candidate) => {
      const other =
        candidate.sourcePaperId === data.focalPaperId
          ? candidate.targetPaperId
          : candidate.sourcePaperId;
      return other === paper.id;
    }) ?? null;
    const height = 23;
    const width = (height * 52) / 66;
    out.push({
      paper,
      x: CENTER + Math.cos(angle) * radius,
      y: CENTER + Math.sin(angle) * radius,
      edge,
      width,
      height
    });
  });
  return out;
}

function starPoints(seed: string): Array<{ x: number; y: number; r: number; o: number }> {
  const stars = [];
  for (let index = 0; index < 24; index += 1) {
    stars.push({
      x: hashStringToUnit(`${seed}:sx:${index}`) * VIEW,
      y: hashStringToUnit(`${seed}:sy:${index}`) * VIEW,
      r: 0.3 + hashStringToUnit(`${seed}:sr:${index}`) * 0.75,
      o: 0.22 + hashStringToUnit(`${seed}:so:${index}`) * 0.5
    });
  }
  return stars;
}

export function GalaxyPortal({
  workspaceId,
  paperId,
  origin,
  compact = false,
  className = "",
  onBeforeEnter
}: {
  workspaceId: string;
  paperId: string;
  origin: GalaxyOrigin;
  compact?: boolean;
  className?: string;
  onBeforeEnter?: () => void;
}) {
  const t = useTranslations("galaxy");
  const resolvedTheme = useResolvedTheme();
  const palette = galaxyTheme(resolvedTheme);
  const tType = useTranslations("galaxy");
  const router = useRouter();
  const markerId = `portal-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [data, setData] = useState<GalaxyNeighborhoodDto | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    fetch(
      `/api/w/${encodeURIComponent(workspaceId)}/galaxy?paperId=${encodeURIComponent(paperId)}&portal=1&limit=6`,
      { headers: { accept: "application/json" } }
    )
      .then(async (response) => {
        if (!response.ok) throw new Error("portal unavailable");
        const payload = (await response.json()) as GalaxyNeighborhoodDto;
        if (!cancelled) {
          setData(payload);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, paperId, reloadTick]);

  const nodes = useMemo(() => (data ? portalNodes(data) : []), [data]);
  const focalPaper = data?.nodes.find((node) => node.id === data.focalPaperId) ?? null;
  const inspected = nodes.find((node) => node.paper.id === (hoveredId ?? inspectedId)) ?? nodes[0] ?? null;
  const stars = useMemo(() => starPoints(paperId), [paperId]);

  const enterHref = buildGalaxyHref({ workspaceId, paperId, origin, portal: true });
  const expandHref = buildGalaxyHref({
    workspaceId,
    paperId,
    origin,
    portal: true,
    expand: true
  });

  const handleBeforeEnter = () => {
    markPortalEntry();
    onBeforeEnter?.();
  };

  return (
    <section
      aria-label={t("portalTitle")}
      className={`rf-galaxy-panel relative flex flex-col items-center gap-2 rounded-xl p-3 text-ink shadow-card ${className}`}
      data-testid="galaxy-portal"
      data-paper-id={paperId}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div className="min-w-0 text-start">
          <p className="rf-galaxy-eyebrow rf-galaxy-serif text-[11px] font-semibold uppercase tracking-[0.14em]">
            {t("portalTitle")}
          </p>
          <p className="truncate text-[11px] text-muted">{t("portalSubtitle")}</p>
        </div>
        <span className="rounded-full border border-gold/35 px-2 py-0.5 text-[11px] tabular-nums text-muted">
          {data ? t("portalNeighborCount", { count: Math.max(nodes.length - 1, 0) }) : "…"}
        </span>
      </div>

      <div
        className={`relative ${compact ? "w-[156px]" : "w-[176px]"} max-w-full`}
        onMouseLeave={() => setHoveredId(null)}
      >
        <div className="rf-galaxy-plate relative aspect-square w-full overflow-hidden rounded-[20px]">
          {status === "loading" ? (
            <div
              aria-label={t("portalLoading")}
              className="absolute inset-0 animate-pulse rf-galaxy-portal-pulse"
              role="status"
            />
          ) : null}
          {status === "ready" && data && focalPaper ? (
            <svg
              aria-label={t("portalTitle")}
              className="h-full w-full"
              role="group"
              viewBox={`0 0 ${VIEW} ${VIEW}`}
            >
              <defs>
                <radialGradient id={`portal-nebula-${paperId}`} cx="50%" cy="50%" r="55%">
                  <stop offset="0%" stopColor={resolvedTheme === "light" ? "#2b5f7a" : "#2b4a7a"} stopOpacity={resolvedTheme === "light" ? "0.28" : "0.34"} />
                  <stop offset="55%" stopColor={resolvedTheme === "light" ? "#e7dcc2" : "#12233f"} stopOpacity={resolvedTheme === "light" ? "0.22" : "0.2"} />
                  <stop offset="100%" stopColor={resolvedTheme === "light" ? "#efe6d2" : "#040812"} stopOpacity="0" />
                </radialGradient>
                <RelationshipArrowMarker color={palette.relationshipColors.CITES} id={markerId} />
              </defs>
              <rect fill={`url(#portal-nebula-${paperId})`} height={VIEW} width={VIEW} />
              <g
                aria-hidden="true"
                className="galaxy-portal-stars motion-reduce:animate-none"
                fill="none"
                stroke={resolvedTheme === "light" ? "#8a6a30" : DOCUMENT_PALETTE.gold}
                strokeWidth="0.35"
              >
                <circle cx={CENTER} cy={CENTER} opacity="0.34" r="47" />
                <circle cx={CENTER} cy={CENTER} opacity="0.24" r="42" strokeDasharray="1 2.4" />
                <path d={`M${CENTER} 6 V14 M${CENTER} 106 V114 M6 ${CENTER} H14 M106 ${CENTER} H114`} opacity="0.4" />
                <path
                  d={`M${CENTER} 13 L${CENTER + 2.4} ${CENTER} L${CENTER} ${CENTER - 2.4} L${CENTER - 2.4} ${CENTER} Z`}
                  fill={resolvedTheme === "light" ? "#8a6a30" : DOCUMENT_PALETTE.gold}
                  fillOpacity="0.4"
                  stroke="none"
                />
              </g>
              <g aria-hidden="true">
                {stars.map((star, index) => (
                  <circle
                    cx={star.x}
                    cy={star.y}
                    fill={resolvedTheme === "light" ? "#2b4b6b" : "#dbeafe"}
                    key={index}
                    opacity={star.o}
                    r={star.r}
                  />
                ))}
              </g>
              <g aria-hidden="true">
                {nodes.slice(1).map((node) => {
                  if (!node.edge) return null;
                  const focal = nodes[0];
                  if (!focal) return null;
                  const style = RELATIONSHIP_STYLE[node.edge.type];
                  const active = inspected?.paper.id === node.paper.id;
                  const dx = node.x - focal.x;
                  const dy = node.y - focal.y;
                  const length = Math.hypot(dx, dy);
                  if (length < 1) return null;
                  const ux = dx / length;
                  const uy = dy / length;
                  const sx = focal.x + ux * (focal.height * 0.42);
                  const sy = focal.y + uy * (focal.height * 0.42);
                  const ex = node.x - ux * (node.height * 0.42);
                  const ey = node.y - uy * (node.height * 0.42);
                  const mx = (sx + ex) / 2 - uy * 5;
                  const my = (sy + ey) / 2 + ux * 5;
                  const midX = 0.25 * sx + 0.5 * mx + 0.25 * ex;
                  const midY = 0.25 * sy + 0.5 * my + 0.25 * ey;
                  return (
                    <g key={`${node.edge.id}-${node.paper.id}`}>
                      <path
                        d={`M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`}
                        fill="none"
                        markerEnd={node.edge.type === "CITES" ? `url(#${markerId})` : undefined}
                        stroke={palette.relationshipColors[node.edge.type]}
                        strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                        strokeLinecap="round"
                        strokeOpacity={active ? 0.95 : 0.46}
                        strokeWidth={active ? 1.25 : 0.75}
                      />
                      {active ? (
                        <text
                          direction="ltr"
                          dominantBaseline="central"
                          fill={palette.relationshipColors[node.edge.type]}
                          fontFamily='Georgia, "Iowan Old Style", "Times New Roman", serif'
                          fontSize="6"
                          fontWeight="600"
                          textAnchor="middle"
                          x={midX}
                          y={midY}
                        >
                          {style.glyph}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>
              {nodes.map((node) => {
                const isFocal = node.paper.id === data.focalPaperId;
                const active = inspected?.paper.id === node.paper.id;
                const color = node.edge
                  ? palette.relationshipColors[node.edge.type]
                  : resolvedTheme === "light"
                    ? palette.relationshipColors.CITES
                    : DOCUMENT_PALETTE.ivory;
                return (
                  <g
                    aria-label={t("selectPaperLabel", { title: node.paper.title })}
                    aria-pressed={active}
                    className="group cursor-pointer outline-none"
                    key={node.paper.id}
                    onClick={() => {
                      if (isFocal) {
                        handleBeforeEnter();
                        router.push(enterHref);
                      } else {
                        setInspectedId(node.paper.id);
                      }
                    }}
                    onFocus={() => setHoveredId(node.paper.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        if (isFocal) {
                          handleBeforeEnter();
                          router.push(enterHref);
                        } else {
                          setInspectedId(node.paper.id);
                        }
                      }
                    }}
                    onMouseEnter={() => setHoveredId(node.paper.id)}
                    role="button"
                    tabIndex={0}
                    data-portal-node={node.paper.id}
                    data-testid={isFocal ? "portal-focal-node" : "portal-neighbor-node"}
                  >
                    <rect
                      className="opacity-0 transition-opacity group-focus-visible:opacity-100"
                      fill="none"
                      height={node.height + 6}
                      rx="3"
                      stroke={palette.frames.hover}
                      strokeDasharray="2.4 1.8"
                      strokeWidth="0.8"
                      width={node.width + 6}
                      x={node.x - node.width / 2 - 3}
                      y={node.y - node.height / 2 - 3}
                    />
                    <g
                      transform={`translate(${node.x - node.width / 2} ${node.y - node.height / 2}) scale(${node.width / 52})`}
                    >
                      <DocumentGlyph
                        accent={
                          isFocal
                            ? resolvedTheme === "light"
                              ? palette.relationshipColors.CITES
                              : DOCUMENT_PALETTE.ivory
                            : color
                        }
                        active={active}
                        focal={isFocal}
                        glyphState={
                          isFocal ? "focal" : active ? "selected" : "default"
                        }
                        open={isFocal || active}
                        title={node.paper.title}
                      />
                    </g>
                  </g>
                );
              })}
            </svg>
          ) : null}
          {status === "error" ? (
            <div className="flex h-full items-center justify-center p-4 text-center">
              <button
                className="rounded-md border border-gold/35 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-accent/40 hover:text-ink"
                onClick={() => setReloadTick((value) => value + 1)}
                type="button"
              >
                {t("portalErrorRetry")}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div aria-live="polite" className="min-h-[48px] w-full text-center">
        {status === "error" ? (
          <p className="text-[11px] leading-snug text-muted">{t("portalUnavailable")}</p>
        ) : status === "ready" && inspected ? (
          <div className="space-y-0.5">
            <p className="rf-galaxy-serif line-clamp-2 text-xs font-semibold leading-snug text-ink">
              {inspected.paper.title}
            </p>
            <p className="truncate text-[11px] text-muted">
              {inspected.paper.authors.length > 0
                ? t("authorsMore", {
                    first: inspected.paper.authors[0] ?? "",
                    count: Math.max(inspected.paper.authors.length - 1, 0)
                  })
                : t("inspectNone")}
              {inspected.paper.year ? ` · ${inspected.paper.year}` : ""}
            </p>
            {inspected.edge ? (
              <p className="truncate text-[11px] text-accent/90">
                {(() => {
                  const explanation = explainRelationship(inspected.edge, data!.focalPaperId);
                  return tType(explanation.key, explanation.values);
                })()}
              </p>
            ) : (
              <p className="text-[11px] text-muted/80">{t("portalInspectHint")}</p>
            )}
          </div>
        ) : status === "ready" && !inspected ? (
          <p className="text-[11px] leading-snug text-muted">{t("portalNoNeighbors")}</p>
        ) : (
          <p className="text-[11px] text-muted">{t("portalLoading")}</p>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
        <Link
          className="inline-flex min-h-9 items-center justify-center rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-contrast transition-opacity hover:opacity-90"
          data-testid="portal-enter"
          href={enterHref}
          onClick={handleBeforeEnter}
        >
          {t("portalEnter")}
        </Link>
        <Link
          className="inline-flex min-h-9 items-center justify-center rounded-md border border-gold/35 px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent/40 hover:text-ink"
          data-testid="portal-expand"
          href={expandHref}
          onClick={handleBeforeEnter}
        >
          {t("portalExpand")}
        </Link>
      </div>
    </section>
  );
}

/**
 * Library / paper-page wrapper: derives the validated origin from the paper's
 * ?from= context and the remembered Library query.
 */
export function PaperGalaxyPortal({
  workspaceId,
  paperId,
  from,
  compact = false
}: {
  workspaceId: string;
  paperId: string;
  from?: string | null;
  compact?: boolean;
}) {
  const [origin, setOrigin] = useState<GalaxyOrigin>(() =>
    buildPaperGalaxyOrigin({ paperId, from, libraryQuery: null })
  );
  useEffect(() => {
    setOrigin(
      buildPaperGalaxyOrigin({
        paperId,
        from,
        libraryQuery: readLibraryQuery()
      })
    );
  }, [paperId, from]);
  return <GalaxyPortal compact={compact} origin={origin} paperId={paperId} workspaceId={workspaceId} />;
}
