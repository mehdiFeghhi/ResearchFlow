"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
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
import { readLibraryQuery } from "./session-state";
import { markPortalEntry } from "./session-state";

const VIEW = 120;
const CENTER = VIEW / 2;

type PortalNode = {
  paper: GalaxyPaperDto;
  x: number;
  y: number;
  edge: GalaxyEdgeDto | null;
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
  const out: PortalNode[] = [
    { paper: focal, x: CENTER, y: CENTER, edge: null }
  ];
  const baseAngle = hashStringToUnit(data.focalPaperId) * Math.PI * 2;
  neighbors.forEach((paper, index) => {
    const angle = baseAngle + (index / Math.max(neighbors.length, 1)) * Math.PI * 2;
    const radius = neighbors.length === 1 ? 34 : 32 + (hashStringToUnit(paper.id) - 0.5) * 8;
    const edge = focalEdges.find((candidate) => {
      const other =
        candidate.sourcePaperId === data.focalPaperId
          ? candidate.targetPaperId
          : candidate.sourcePaperId;
      return other === paper.id;
    }) ?? null;
    out.push({
      paper,
      x: CENTER + Math.cos(angle) * radius,
      y: CENTER + Math.sin(angle) * radius,
      edge
    });
  });
  return out;
}

function starPoints(seed: string): Array<{ x: number; y: number; r: number; o: number }> {
  const stars = [];
  for (let index = 0; index < 26; index += 1) {
    stars.push({
      x: hashStringToUnit(`${seed}:sx:${index}`) * VIEW,
      y: hashStringToUnit(`${seed}:sy:${index}`) * VIEW,
      r: 0.35 + hashStringToUnit(`${seed}:sr:${index}`) * 0.85,
      o: 0.25 + hashStringToUnit(`${seed}:so:${index}`) * 0.55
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
  const tType = useTranslations("galaxy");
  const router = useRouter();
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
      className={`relative flex flex-col items-center gap-2 rounded-xl border border-border/70 bg-[#060b16]/70 p-3 text-ink shadow-card ${className}`}
      data-testid="galaxy-portal"
      data-paper-id={paperId}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <div className="min-w-0 text-start">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent/90">
            {t("portalTitle")}
          </p>
          <p className="truncate text-[10px] text-muted">{t("portalSubtitle")}</p>
        </div>
        <span className="rounded-full border border-border/70 px-1.5 py-0.5 text-[9px] tabular-nums text-muted">
          {data ? t("portalNeighborCount", { count: Math.max(nodes.length - 1, 0) }) : "…"}
        </span>
      </div>

      <div
        className={`relative ${compact ? "w-[150px]" : "w-[168px]"} max-w-full`}
        onMouseLeave={() => setHoveredId(null)}
      >
        <div className="galaxy-portal-shell relative aspect-square w-full overflow-hidden rounded-full border border-accent/25 bg-[radial-gradient(circle_at_50%_45%,#12213a_0%,#080f1e_58%,#04070e_100%)] shadow-[inset_0_0_28px_rgba(94,234,212,0.12),0_0_22px_-8px_rgba(96,165,250,0.45)]">
          {status === "loading" ? (
            <div
              aria-label={t("portalLoading")}
              className="absolute inset-0 animate-pulse bg-[radial-gradient(circle_at_50%_50%,rgba(94,234,212,0.12),transparent_62%)]"
              role="status"
            />
          ) : null}
          {status === "ready" && data && focalPaper ? (
            <svg
              aria-label={t("portalTitle")}
              className="h-full w-full"
              role="img"
              viewBox={`0 0 ${VIEW} ${VIEW}`}
            >
              <defs>
                <radialGradient id={`portal-nebula-${paperId}`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#5eead4" stopOpacity="0.18" />
                  <stop offset="55%" stopColor="#60a5fa" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#04070e" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle cx={CENTER} cy={CENTER} r={CENTER} fill={`url(#portal-nebula-${paperId})`} />
              <g aria-hidden="true" className="galaxy-portal-stars motion-reduce:animate-none">
                {stars.map((star, index) => (
                  <circle
                    cx={star.x}
                    cy={star.y}
                    fill="#dbeafe"
                    key={index}
                    opacity={star.o}
                    r={star.r}
                  />
                ))}
              </g>
              <g aria-hidden="true">
                {nodes.slice(1).map((node) => {
                  if (!node.edge) return null;
                  const style = RELATIONSHIP_STYLE[node.edge.type];
                  const active = inspected?.paper.id === node.paper.id;
                  return (
                    <line
                      key={`${node.edge.id}-${node.paper.id}`}
                      stroke={style.color}
                      strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                      strokeOpacity={active ? 0.95 : 0.48}
                      strokeWidth={active ? 1.3 : 0.8}
                      x1={CENTER}
                      x2={node.x}
                      y1={CENTER}
                      y2={node.y}
                    />
                  );
                })}
              </g>
              {nodes.map((node) => {
                const isFocal = node.paper.id === data.focalPaperId;
                const active = inspected?.paper.id === node.paper.id;
                const color = node.edge ? RELATIONSHIP_STYLE[node.edge.type].color : "#f6f0e2";
                const radius = isFocal ? 5.2 : 3.4;
                return (
                  <g
                    aria-label={t("selectPaperLabel", { title: node.paper.title })}
                    aria-pressed={active}
                    className="cursor-pointer outline-none"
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
                    <circle
                      className="opacity-0 transition-opacity group-focus-visible:opacity-100"
                      cx={node.x}
                      cy={node.y}
                      fill="none"
                      r={radius + 4}
                      stroke="#5eead4"
                      strokeWidth="0.9"
                    />
                    {active ? (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        fill="none"
                        opacity="0.6"
                        r={radius + 3}
                        stroke={color}
                        strokeWidth="0.7"
                      />
                    ) : null}
                    <circle
                      cx={node.x}
                      cy={node.y}
                      fill={isFocal ? "#f6f0e2" : color}
                      opacity={isFocal ? 1 : 0.92}
                      r={radius}
                    />
                    {isFocal ? (
                      <circle
                        cx={node.x}
                        cy={node.y}
                        fill="none"
                        opacity="0.5"
                        r={radius + 4}
                        stroke="#f6f0e2"
                        strokeWidth="0.5"
                      />
                    ) : null}
                  </g>
                );
              })}
            </svg>
          ) : null}
          {status === "error" ? (
            <div className="flex h-full items-center justify-center p-4 text-center">
              <button
                className="rounded-md border border-border/70 px-2 py-1 text-[10px] text-muted hover:border-accent/40 hover:text-ink"
                onClick={() => setReloadTick((value) => value + 1)}
                type="button"
              >
                {t("portalErrorRetry")}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div aria-live="polite" className="min-h-[42px] w-full text-center">
        {status === "error" ? (
          <p className="text-[10px] leading-snug text-muted">{t("portalUnavailable")}</p>
        ) : status === "ready" && inspected ? (
          <div className="space-y-0.5">
            <p className="line-clamp-2 text-[11px] font-medium leading-snug text-ink">
              {inspected.paper.title}
            </p>
            <p className="truncate text-[10px] text-muted">
              {inspected.paper.authors.length > 0
                ? t("authorsMore", {
                    first: inspected.paper.authors[0] ?? "",
                    count: Math.max(inspected.paper.authors.length - 1, 0)
                  })
                : t("inspectNone")}
              {inspected.paper.year ? ` · ${inspected.paper.year}` : ""}
            </p>
            {inspected.edge ? (
              <p className="truncate text-[10px] text-accent/90">
                {(() => {
                  const explanation = explainRelationship(inspected.edge, data!.focalPaperId);
                  return tType(explanation.key, explanation.values);
                })()}
              </p>
            ) : (
              <p className="text-[10px] text-muted/80">{t("portalInspectHint")}</p>
            )}
          </div>
        ) : status === "ready" && !inspected ? (
          <p className="text-[10px] leading-snug text-muted">{t("portalNoNeighbors")}</p>
        ) : (
          <p className="text-[10px] text-muted">{t("portalLoading")}</p>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
        <Link
          className="inline-flex min-h-8 items-center justify-center rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-[#04121a] transition-opacity hover:opacity-90"
          data-testid="portal-enter"
          href={enterHref}
          onClick={handleBeforeEnter}
        >
          {t("portalEnter")}
        </Link>
        <Link
          className="inline-flex min-h-8 items-center justify-center rounded-md border border-border/70 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-accent/40 hover:text-ink"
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
