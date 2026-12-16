"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import {
  RELATIONSHIP_STYLE,
  hashStringToUnit,
  nodeRadius,
  type GalaxyCameraCommand,
  type GalaxyCameraState,
  type GalaxyPosition
} from "@/lib/galaxy/model";

const WIDTH = 1000;
const HEIGHT = 640;
const SCALE = 40;

function project(point: GalaxyPosition): { x: number; y: number } {
  return {
    x: WIDTH / 2 + (point.x - point.z * 0.35) * SCALE,
    y: HEIGHT / 2 + (point.z * 0.62 + point.y * 0.75) * SCALE
  };
}

function fallbackStars(seed: string) {
  return Array.from({ length: 70 }, (_, index) => ({
    x: hashStringToUnit(`${seed}:x:${index}`) * WIDTH,
    y: hashStringToUnit(`${seed}:y:${index}`) * HEIGHT,
    r: 0.5 + hashStringToUnit(`${seed}:r:${index}`) * 1.2,
    o: 0.2 + hashStringToUnit(`${seed}:o:${index}`) * 0.5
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
  const [view, setView] = useState({ panX: 0, panY: 0, zoom: 1 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastCommandTick = useRef(0);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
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
      const style = RELATIONSHIP_STYLE[edge.type];
      const other = edge.sourcePaperId === focalId ? edge.targetPaperId : edge.sourcePaperId;
      colors.set(other, style.color);
    }
    return colors;
  }, [edges, focalId]);

  return (
    <div className="absolute inset-0 overflow-hidden" data-testid="galaxy-fallback">
      <svg
        aria-label={`Galaxy fallback view with ${nodes.length} papers`}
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
        role="img"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      >
        <defs>
          <radialGradient id="galaxy-fallback-ground" cx="50%" cy="48%" r="65%">
            <stop offset="0%" stopColor="#13223c" />
            <stop offset="55%" stopColor="#091120" />
            <stop offset="100%" stopColor="#040812" />
          </radialGradient>
          <radialGradient id="galaxy-fallback-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f6f0e2" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#f6f0e2" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect fill="url(#galaxy-fallback-ground)" height={HEIGHT} width={WIDTH} />
        <ellipse cx={220} cy={170} fill="#134e4a" opacity="0.16" rx={300} ry={170} />
        <ellipse cx={800} cy={470} fill="#1e3a8a" opacity="0.16" rx={330} ry={190} />
        <g aria-hidden="true">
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
              if (!from || !to) return null;
              const a = project(from);
              const b = project(to);
              const mx = (a.x + b.x) / 2;
              const my = (a.y + b.y) / 2 - (edge.type === "CITES" ? 0 : 14);
              const style = RELATIONSHIP_STYLE[edge.type];
              const active =
                selectedId !== null &&
                (edge.sourcePaperId === selectedId || edge.targetPaperId === selectedId);
              return (
                <path
                  d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                  fill="none"
                  key={edge.id}
                  opacity={active ? 0.95 : 0.52}
                  stroke={style.color}
                  strokeDasharray={style.dash.length ? style.dash.join(" ") : undefined}
                  strokeWidth={active ? 2.4 : 1.4}
                />
              );
            })}
          </g>
          {nodes.map((node) => {
            const position = positions.get(node.id);
            if (!position) return null;
            const point = project(position);
            const isFocal = node.id === focalId;
            const isSelected = node.id === selectedId;
            const isHovered = node.id === hoveredId;
            const radius = nodeRadius(node, isFocal, degree.get(node.id) ?? 0) * 16;
            const color = isFocal ? "#f6f0e2" : primaryColor.get(node.id) ?? "#8fb6e8";
            return (
              <g
                aria-label={node.title}
                aria-pressed={isSelected}
                className="cursor-pointer outline-none"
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
                {isFocal ? (
                  <circle
                    cx={point.x}
                    cy={point.y}
                    fill="url(#galaxy-fallback-halo)"
                    r={radius * 3.4}
                  />
                ) : null}
                {(isSelected || isHovered) && !isFocal ? (
                  <circle
                    cx={point.x}
                    cy={point.y}
                    fill="none"
                    r={radius * 1.9}
                    stroke={color}
                    strokeOpacity="0.6"
                    strokeWidth="1.5"
                  />
                ) : null}
                <circle cx={point.x} cy={point.y} fill={color} opacity={isFocal ? 1 : 0.92} r={radius} />
                {isFocal ? (
                  <circle
                    cx={point.x}
                    cy={point.y}
                    fill="none"
                    r={radius * 1.7}
                    stroke="#f6f0e2"
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                  />
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>
      {nodeById.size === 0 ? null : null}
    </div>
  );
}
