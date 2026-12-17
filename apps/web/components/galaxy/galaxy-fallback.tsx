"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import {
  RELATIONSHIP_STYLE,
  hashStringToUnit,
  type GalaxyCameraCommand,
  type GalaxyCameraState,
  type GalaxyPosition
} from "@/lib/galaxy/model";
import {
  DocumentGlyph,
  DocumentLabelPlate,
  RelationshipArrowMarker
} from "./galaxy-motif";
import { galaxyTheme } from "./galaxy-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";
import {
  DOCUMENT_PALETTE,
  documentEmphasisScale,
  documentScale,
  placeLabelRects,
  rankLabelCandidates,
  truncateLabelTitle,
  wrapTitleLines
} from "./galaxy-paper";

const WIDTH = 1000;
const HEIGHT = 640;
const SCALE = 38;

function project(point: GalaxyPosition): { x: number; y: number } {
  return {
    x: WIDTH / 2 + (point.x - point.z * 0.35) * SCALE,
    y: HEIGHT / 2 + (point.z * 0.62 + point.y * 0.75) * SCALE
  };
}

function fallbackStars(seed: string) {
  return Array.from({ length: 64 }, (_, index) => ({
    x: hashStringToUnit(`${seed}:x:${index}`) * WIDTH,
    y: hashStringToUnit(`${seed}:y:${index}`) * HEIGHT,
    r: 0.45 + hashStringToUnit(`${seed}:r:${index}`) * 1.05,
    o: 0.18 + hashStringToUnit(`${seed}:o:${index}`) * 0.46
  }));
}

export function GalaxyFallback2D({
  nodes,
  edges,
  positions,
  focalId,
  selectedId,
  hoveredId,
  reducedMotion,
  cameraCommand,
  onSelect,
  onHover,
  onCameraState
}: {
  nodes: readonly GalaxyPaperDto[];
  edges: readonly GalaxyEdgeDto[];
  positions: ReadonlyMap<string, GalaxyPosition>;
  focalId: string;
  selectedId: string | null;
  hoveredId: string | null;
  reducedMotion: boolean;
  cameraCommand: GalaxyCameraCommand | null;
  onSelect: (paperId: string | null) => void;
  onHover: (paperId: string | null) => void;
  onCameraState: (state: GalaxyCameraState) => void;
}) {
  const t = useTranslations("galaxy");
  const resolvedTheme = useResolvedTheme();
  const palette = galaxyTheme(resolvedTheme);
  const [view, setView] = useState({ panX: 0, panY: 0, zoom: 1 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastCommandTick = useRef(0);
  const markerId = `galaxy-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const stars = useMemo(() => fallbackStars(focalId), [focalId]);

  useEffect(() => {
    if (!cameraCommand || cameraCommand.tick === lastCommandTick.current) return;
    lastCommandTick.current = cameraCommand.tick;
    if (cameraCommand.kind === "focus" && cameraCommand.paperId) {
      const pos = positions.get(cameraCommand.paperId);
      if (!pos) return;
      setView((current) => {
        const zoom = Math.min(2.4, Math.max(1.05, current.zoom));
        const point = project(pos);
        return {
          zoom,
          panX: -zoom * (point.x - WIDTH / 2),
          panY: -zoom * (point.y - HEIGHT / 2)
        };
      });
    } else if (cameraCommand.kind === "restore" && cameraCommand.state) {
      const [panX, panY, zoom] = cameraCommand.state.position;
      setView({ panX: panX ?? 0, panY: panY ?? 0, zoom: Math.min(3, Math.max(0.4, zoom ?? 1)) });
    } else if (cameraCommand.kind === "zoom") {
      setView((current) => ({
        ...current,
        zoom: Math.min(3, Math.max(0.4, current.zoom * (cameraCommand.factor ?? 1)))
      }));
    } else if (cameraCommand.kind === "reset") {
      setView({ panX: 0, panY: 0, zoom: 1 });
    }
  }, [cameraCommand, positions]);

  useEffect(() => {
    onCameraState({ position: [view.panX, view.panY, view.zoom], target: [0, 0, 0] });
  }, [view, onCameraState]);

  const degree = useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of edges) {
      map.set(edge.sourcePaperId, (map.get(edge.sourcePaperId) ?? 0) + 1);
      map.set(edge.targetPaperId, (map.get(edge.targetPaperId) ?? 0) + 1);
    }
    return map;
  }, [edges]);

  const primaryColor = useMemo(() => {
    const colors = new Map<string, string>();
    for (const edge of edges) {
      const color = palette.relationshipColors[edge.type];
      if (edge.sourcePaperId === focalId) colors.set(edge.targetPaperId, color);
      if (edge.targetPaperId === focalId) colors.set(edge.sourcePaperId, color);
    }
    return colors;
  }, [edges, focalId, palette]);

  const activeId = hoveredId ?? selectedId ?? focalId;
  const focalNode = nodes.find((node) => node.id === focalId) ?? null;

  const glyphMetrics = useMemo(() => {
    const map = new Map<string, { width: number; height: number; radius: number }>();
    for (const node of nodes) {
      const isFocal = node.id === focalId;
      const isSelected = node.id === selectedId;
      const isHovered = node.id === hoveredId;
      const baseScale = documentScale(node, isFocal, degree.get(node.id) ?? 0);
      const emphasis = documentEmphasisScale({ baseScale, isFocal, isSelected, isHovered });
      const height = emphasis * 78;
      const width = (height * 52) / 66;
      map.set(node.id, { width, height, radius: height * 0.44 });
    }
    return map;
  }, [nodes, focalId, selectedId, hoveredId, degree]);

  const labels = useMemo(() => {
    const ranked = rankLabelCandidates({
      nodes,
      positions,
      edges,
      focalId,
      selectedId,
      hoveredId,
      cameraPosition: [0, 12, 18],
      limit: 10
    });
    const ordered: Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      lines: string[];
      accent: string;
      glyph?: string;
    }> = [];
    for (const id of ranked) {
      const node = nodes.find((candidate) => candidate.id === id);
      const position = positions.get(id);
      const metric = glyphMetrics.get(id);
      if (!node || !position || !metric) continue;
      const point = project(position);
      const important = id === focalId || id === selectedId || id === hoveredId;
      const lines = important
        ? wrapTitleLines(node.title, 46, 2)
        : [truncateLabelTitle(node.title, 44)];
      const longest = lines.reduce((max, line) => Math.max(max, line.length), 0);
      const width = Math.min(346, Math.max(128, longest * 6.6 + (important ? 42 : 32)));
      const height = lines.length > 1 ? 40 : 25;
      const x = Math.min(WIDTH - width - 8, Math.max(8, point.x - width / 2));
      const y = Math.max(8, point.y - metric.height / 2 - height - 7);
      const accent =
        id === focalId
          ? resolvedTheme === "light"
            ? palette.relationshipColors.CITES
            : DOCUMENT_PALETTE.ivory
          : primaryColor.get(id) ?? palette.relationshipColors.CITES;
      const incident = edges.find(
        (edge) =>
          (edge.sourcePaperId === focalId && edge.targetPaperId === id) ||
          (edge.targetPaperId === focalId && edge.sourcePaperId === id)
      );
      ordered.push({
        id,
        x,
        y,
        width,
        height,
        lines,
        accent,
        ...(incident ? { glyph: RELATIONSHIP_STYLE[incident.type].glyph } : {})
      });
    }
    const accepted = new Set(placeLabelRects(ordered, 4));
    return ordered.filter((entry) => accepted.has(entry.id));
  }, [nodes, positions, edges, focalId, selectedId, hoveredId, glyphMetrics, primaryColor, palette, resolvedTheme]);

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="galaxy-fallback">
      <svg
        aria-label={t("graphAria", {
          title: focalNode?.title ?? t("title"),
          count: nodes.length
        })}
        className="h-full w-full touch-none select-none"
        onPointerDown={(event) => {
          if ((event.target as Element).closest("[data-galaxy-node]")) return;
          dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            panX: view.panX,
            panY: view.panY
          };
          (event.currentTarget as unknown as HTMLElement).setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          setView((current) => ({
            ...current,
            panX: drag.panX + (event.clientX - drag.x),
            panY: drag.panY + (event.clientY - drag.y)
          }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      >
        <defs>
          <radialGradient id="galaxy-fallback-ground" cx="50%" cy="46%" r="70%">
            <stop offset="0%" stopColor={resolvedTheme === "light" ? "#f8f2e4" : "#12233f"} />
            <stop offset="52%" stopColor={resolvedTheme === "light" ? "#efe6d2" : "#081221"} />
            <stop offset="100%" stopColor={resolvedTheme === "light" ? "#e3d5b9" : "#030710"} />
          </radialGradient>
          <radialGradient id="galaxy-fallback-wash" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={resolvedTheme === "light" ? "#0f766e" : "#5eead4"} stopOpacity={resolvedTheme === "light" ? "0.12" : "0.1"} />
            <stop offset="60%" stopColor={resolvedTheme === "light" ? "#1f5f9e" : "#60a5fa"} stopOpacity={resolvedTheme === "light" ? "0.07" : "0.05"} />
            <stop offset="100%" stopColor={resolvedTheme === "light" ? "#e3d5b9" : "#040812"} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="galaxy-fallback-plate" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={resolvedTheme === "light" ? "#ffffff" : "#f6f0e2"} stopOpacity={resolvedTheme === "light" ? "0.34" : "0.05"} />
            <stop offset="100%" stopColor={resolvedTheme === "light" ? "#e3d5b9" : "#040812"} stopOpacity="0" />
          </linearGradient>
          <RelationshipArrowMarker color={palette.relationshipColors.CITES} id={markerId} />
        </defs>
        <rect fill="url(#galaxy-fallback-ground)" height={HEIGHT} width={WIDTH} />
        <rect fill="url(#galaxy-fallback-plate)" height={HEIGHT} width={WIDTH} />
        <ellipse cx={230} cy={170} fill={resolvedTheme === "light" ? "#0f766e" : "#134e4a"} opacity={resolvedTheme === "light" ? "0.09" : "0.14"} rx={320} ry={180} />
        <ellipse cx={790} cy={470} fill={resolvedTheme === "light" ? "#1f5f9e" : "#1e3a8a"} opacity={resolvedTheme === "light" ? "0.09" : "0.14"} rx={340} ry={190} />
        <g aria-hidden="true" fill="none" stroke={resolvedTheme === "light" ? "#8a6a30" : DOCUMENT_PALETTE.gold} opacity={resolvedTheme === "light" ? "0.26" : "0.16"}>
          <circle cx={WIDTH / 2} cy={HEIGHT / 2} r={244} strokeWidth="0.8" />
          <circle cx={WIDTH / 2} cy={HEIGHT / 2} r={212} strokeWidth="0.6" strokeDasharray="2 6" />
          <ellipse
            cx={WIDTH / 2}
            cy={HEIGHT / 2}
            rx={286}
            ry={120}
            strokeWidth="0.6"
            transform={`rotate(-9 ${WIDTH / 2} ${HEIGHT / 2})`}
          />
          <path
            d={`M0 ${HEIGHT * 0.86} Q ${WIDTH * 0.5} ${HEIGHT * 0.64} ${WIDTH} ${HEIGHT * 0.86}`}
            strokeWidth="0.7"
          />
          <path d={`M${WIDTH / 2} 20 V${HEIGHT - 20} M120 ${HEIGHT / 2} H${WIDTH - 120}`} strokeWidth="0.4" />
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
        <g
          style={{
            transform: `translate(${WIDTH / 2 + view.panX}px, ${HEIGHT / 2 + view.panY}px) scale(${view.zoom}) translate(${-WIDTH / 2}px, ${-HEIGHT / 2}px)`,
            transition: reducedMotion ? "none" : "transform 320ms ease-out"
          }}
        >
          <g aria-hidden="true">
            {edges.map((edge) => {
              const from = positions.get(edge.sourcePaperId);
              const to = positions.get(edge.targetPaperId);
              const fromMetric = glyphMetrics.get(edge.sourcePaperId);
              const toMetric = glyphMetrics.get(edge.targetPaperId);
              if (!from || !to || !fromMetric || !toMetric) return null;
              const a = project(from);
              const b = project(to);
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const length = Math.hypot(dx, dy);
              if (length < 1) return null;
              const ux = dx / length;
              const uy = dy / length;
              const sx = a.x + ux * fromMetric.radius;
              const sy = a.y + uy * fromMetric.radius;
              const ex = b.x - ux * toMetric.radius;
              const ey = b.y - uy * toMetric.radius;
              const mx = (sx + ex) / 2;
              const my = (sy + ey) / 2 - (edge.type === "CITES" ? 0 : 16);
              const cx = mx + (-uy * (edge.type === "CITES" ? 0 : 8));
              const cy = my + ux * (edge.type === "CITES" ? 0 : 8);
              const style = RELATIONSHIP_STYLE[edge.type];
              const edgeColor = palette.relationshipColors[edge.type];
              const active =
                edge.sourcePaperId === activeId || edge.targetPaperId === activeId;
              const midX = 0.25 * sx + 0.5 * cx + 0.25 * ex;
              const midY = 0.25 * sy + 0.5 * cy + 0.25 * ey;
              return (
                <g key={edge.id}>
                  <path
                    d={`M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`}
                    fill="none"
                    markerEnd={edge.type === "CITES" ? `url(#${markerId})` : undefined}
                    opacity={active ? 0.94 : 0.2}
                    stroke={edgeColor}
                    strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                    strokeLinecap="round"
                    strokeWidth={active ? 2.2 : 1.05}
                  />
                  {active ? (
                    <text
                      direction="ltr"
                      dominantBaseline="central"
                      fill={edgeColor}
                      fontFamily='Georgia, "Iowan Old Style", "Times New Roman", serif'
                      fontSize="12"
                      fontWeight="600"
                      opacity="0.92"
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
            const position = positions.get(node.id);
            const metric = glyphMetrics.get(node.id);
            if (!position || !metric) return null;
            const point = project(position);
            const isFocal = node.id === focalId;
            const isSelected = node.id === selectedId;
            const isHovered = node.id === hoveredId;
            const color =
              isFocal
                ? resolvedTheme === "light"
                  ? palette.relationshipColors.CITES
                  : DOCUMENT_PALETTE.ivory
                : primaryColor.get(node.id) ?? palette.relationshipColors.CITES;
            return (
              <g
                aria-label={t("selectPaperLabel", { title: node.title })}
                aria-pressed={isSelected}
                className="group cursor-pointer outline-none"
                data-galaxy-node={node.id}
                data-testid={`galaxy-node-${node.id}`}
                key={node.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(node.id);
                }}
                onFocus={() => onHover(node.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(node.id);
                  }
                }}
                onMouseEnter={() => onHover(node.id)}
                onMouseLeave={() => onHover(null)}
                onPointerDown={(event) => event.stopPropagation()}
                role="button"
                tabIndex={0}
              >
                <title>{node.title}</title>
                <rect
                  className="opacity-0 transition-opacity group-focus-visible:opacity-100"
                  fill="none"
                  height={metric.height + 10}
                  rx="4"
                  stroke={palette.frames.hover}
                  strokeDasharray="4 3"
                  strokeWidth="1.4"
                  width={metric.width + 10}
                  x={point.x - metric.width / 2 - 5}
                  y={point.y - metric.height / 2 - 5}
                />
                <g
                  transform={`translate(${point.x - metric.width / 2} ${point.y - metric.height / 2}) scale(${metric.width / 52})`}
                >
                  <DocumentGlyph
                    accent={color}
                    active={isSelected || isHovered}
                    focal={isFocal}
                    glyphState={
                      isFocal ? "focal" : isSelected ? "selected" : isHovered ? "hovered" : "default"
                    }
                    open={isFocal || isSelected}
                    title={node.title}
                  />
                </g>
              </g>
            );
          })}
          <g aria-hidden="true" pointerEvents="none">
            {labels.map((label) => (
              <DocumentLabelPlate
                accent={label.accent}
                glyph={label.glyph}
                height={label.height}
                key={label.id}
                lines={label.lines}
                width={label.width}
                x={label.x}
                y={label.y}
              />
            ))}
          </g>
        </g>
      </svg>
    </div>
  );
}
