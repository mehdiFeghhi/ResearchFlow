"use client";

import type { JourneyEntityTypeValue, JourneyNodeStatusValue } from "@paper-viewer/core/journey";
import {
  pathThreadDash,
  pathThreadSwatchStyle,
  type AtlasEdge,
  type AtlasNode
} from "./journey-model";
import { journeyNodeTheme, journeyPathColor, type JourneyNodeTheme } from "./journey-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";

type Point = { x: number; z: number };

function nodeBounds(nodes: readonly AtlasNode[]): {
  centerX: number;
  centerZ: number;
  span: number;
} {
  let minX = 0;
  let maxX = 0;
  let minZ = 0;
  let maxZ = 0;
  for (const node of nodes) {
    minX = Math.min(minX, node.position.x);
    maxX = Math.max(maxX, node.position.x);
    minZ = Math.min(minZ, node.position.z);
    maxZ = Math.max(maxZ, node.position.z);
  }
  const span = Math.max(maxX - minX, maxZ - minZ, 116) + 22;
  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    span
  };
}

function polygonPoints(points: number, outer: number, inner: number, rotation = -Math.PI / 2): string {
  const coords: string[] = [];
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index * Math.PI) / points;
    coords.push(`${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`);
  }
  return coords.join(" ");
}

function FallbackNodeGlyph({
  entityType,
  fill,
  nodeTheme,
  dark
}: {
  entityType: JourneyEntityTypeValue;
  fill: string;
  nodeTheme: JourneyNodeTheme;
  dark: boolean;
}) {
  const underlay = dark ? "rgba(8,22,38,0.86)" : "rgba(255,250,240,0.9)";
  const highlight = dark ? "#f0e7d0" : nodeTheme.topicInner;
  switch (entityType) {
    case "TOPIC":
      return <polygon fill={fill} points={polygonPoints(12, 2.5, 1.72, -Math.PI / 2)} stroke={nodeTheme.gold} strokeWidth={0.16} />;
    case "PAPER":
      return (
        <g fill={fill} stroke={nodeTheme.gold} strokeWidth={0.14}>
          <polygon points="0,-1.75 1.85,0 0,1.75 -1.85,0" fill={underlay} />
          <path d="M -1.05 -0.55 L -0.08 -0.7 L -0.08 0.72 L -1.05 0.56 Z" />
          <path d="M 0.08 -0.7 L 1.05 -0.55 L 1.05 0.56 L 0.08 0.72 Z" />
        </g>
      );
    case "FINDING":
      return (
        <g fill={fill} stroke={nodeTheme.gold} strokeWidth={0.13}>
          {Array.from({ length: 8 }, (_, index) => {
            const angle = (index / 8) * Math.PI * 2;
            return (
              <ellipse
                cx={Math.cos(angle) * 1.05}
                cy={Math.sin(angle) * 1.05}
                key={index}
                rx={0.72}
                ry={0.4}
                transform={`rotate(${(angle * 180) / Math.PI} ${Math.cos(angle) * 1.05} ${Math.sin(angle) * 1.05})`}
              />
            );
          })}
          <circle cx={0} cy={0} r={0.54} fill={highlight} />
        </g>
      );
    case "REPORT":
      return (
        <g fill={fill} stroke={nodeTheme.gold} strokeWidth={0.16}>
          <polygon points={polygonPoints(8, 2.35, 1.32, -Math.PI / 8)} />
          <polygon points={polygonPoints(8, 1.36, 0.78, -Math.PI / 8)} fill={highlight} stroke={nodeTheme.gold} />
        </g>
      );
    case "TASK":
      return (
        <g fill={fill} stroke={nodeTheme.gold} strokeWidth={0.15}>
          <polygon points={polygonPoints(6, 1.75, 1.75, -Math.PI / 2)} fill={underlay} />
          <polygon points={polygonPoints(6, 1.12, 1.12, -Math.PI / 2)} />
        </g>
      );
    case "WEBSITE":
      return (
        <g fill={fill} stroke={nodeTheme.gold} strokeWidth={0.15}>
          <polygon points={polygonPoints(4, 2.15, 2.15, 0)} fill={underlay} />
          <polygon points={polygonPoints(4, 1.32, 1.32, 0)} />
          {[0, 1, 2, 3].map((corner) => {
            const angle = (corner / 4) * Math.PI * 2 + Math.PI / 4;
            return (
              <circle
                cx={Math.cos(angle) * 1.85}
                cy={Math.sin(angle) * 1.85}
                key={corner}
                r={0.28}
                fill={highlight}
              />
            );
          })}
        </g>
      );
  }
}

/**
 * Interactive 2D carpet fallback used when WebGL is unavailable or a context is
 * lost. It projects the same canonical nodes/edges as the Three.js scene: one
 * object per resource, path ownership colour + stitch dash, shared rings and
 * keyboard-operable selection. No domain data is duplicated.
 */
export function JourneyFallback({
  nodes,
  edges,
  selectedKey,
  focusedPathId,
  onSelect,
  fallback,
  fallbackTitle,
  fallbackHint,
  regionLabels,
  statusLabels,
  ariaLabel
}: {
  nodes: AtlasNode[];
  edges: AtlasEdge[];
  selectedKey: string | null;
  focusedPathId?: string | null;
  onSelect: (key: string | null) => void;
  fallback: string;
  fallbackTitle?: string | undefined;
  fallbackHint?: string | undefined;
  regionLabels: Record<JourneyEntityTypeValue, string>;
  statusLabels?: Partial<Record<JourneyNodeStatusValue, string>> | undefined;
  ariaLabel: string;
}) {
  const resolvedTheme = useResolvedTheme();
  const dark = resolvedTheme !== "light";
  const nodeTheme = journeyNodeTheme(resolvedTheme);
  const bounds = nodeBounds(nodes);
  const viewBox = `${bounds.centerX - bounds.span / 2} ${bounds.centerZ - bounds.span / 2} ${bounds.span} ${bounds.span}`;
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const focusMatches = (node: AtlasNode) =>
    focusedPathId == null ||
    node.participants.some((participant) => participant.pathId === focusedPathId);

  return (
    <div
      className="rf-journey-fallback absolute inset-0 z-20 flex flex-col overflow-hidden"
      data-testid="journey-fallback"
    >
      <svg
        aria-label={ariaLabel}
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMid meet"
        role="group"
        viewBox={viewBox}
      >
        <defs>
          <radialGradient id="rf-journey-fallback-ground" cx="50%" cy="48%" r="68%">
            <stop offset="0%" stopColor={dark ? "#1a3d5e" : "#f8f2e4"} />
            <stop offset="48%" stopColor={dark ? "#102b48" : "#efe6d2"} />
            <stop offset="100%" stopColor={dark ? "#071426" : "#e3d5b9"} />
          </radialGradient>
          <radialGradient id="rf-journey-fallback-aura" cx="50%" cy="48%" r="52%">
            <stop offset="0%" stopColor={dark ? "#c2a167" : "#9a7738"} stopOpacity={dark ? "0.16" : "0.18"} />
            <stop offset="46%" stopColor={dark ? "#3fd0c2" : "#0f766e"} stopOpacity={dark ? "0.08" : "0.1"} />
            <stop offset="100%" stopColor={dark ? "#071426" : "#e3d5b9"} stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect
          fill="url(#rf-journey-fallback-ground)"
          height={bounds.span * 1.4}
          width={bounds.span * 1.4}
          x={bounds.centerX - (bounds.span * 1.4) / 2}
          y={bounds.centerZ - (bounds.span * 1.4) / 2}
        />
        <rect
          fill="url(#rf-journey-fallback-aura)"
          height={bounds.span * 1.4}
          width={bounds.span * 1.4}
          x={bounds.centerX - (bounds.span * 1.4) / 2}
          y={bounds.centerZ - (bounds.span * 1.4) / 2}
        />

        {/* Woven foundation: medallion, region rings, main border and guard bands. */}
        <g fill="none" pointerEvents="none">
          {[12, 21, 30, 40].map((radius) => (
            <circle
              cx={0}
              cy={0}
              key={radius}
              r={radius}
              stroke={dark ? "rgba(236,226,200,0.18)" : "rgba(42,37,32,0.22)"}
              strokeWidth={0.22}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <circle cx={0} cy={0} r={34} stroke={dark ? "rgba(63,208,194,0.28)" : "rgba(15,118,110,0.42)"} strokeWidth={0.34} vectorEffect="non-scaling-stroke" />
          <circle cx={0} cy={0} r={54} stroke={dark ? "rgba(194,161,103,0.68)" : "rgba(138,106,48,0.78)"} strokeWidth={0.52} vectorEffect="non-scaling-stroke" />
          <circle cx={0} cy={0} r={55.2} stroke={dark ? "rgba(63,208,194,0.42)" : "rgba(15,118,110,0.5)"} strokeWidth={0.22} vectorEffect="non-scaling-stroke" />
          <circle cx={0} cy={0} r={65.4} stroke={dark ? "rgba(236,226,200,0.38)" : "rgba(42,37,32,0.42)"} strokeWidth={0.24} vectorEffect="non-scaling-stroke" />
          <circle cx={0} cy={0} r={66.6} stroke={dark ? "rgba(194,161,103,0.62)" : "rgba(138,106,48,0.72)"} strokeWidth={0.48} vectorEffect="non-scaling-stroke" />
          <polygon
            fill={dark ? "rgba(194,161,103,0.07)" : "rgba(154,119,56,0.12)"}
            points={polygonPoints(16, 33, 21, -Math.PI / 2)}
            stroke={dark ? "rgba(194,161,103,0.5)" : "rgba(138,106,48,0.6)"}
            strokeWidth={0.36}
            vectorEffect="non-scaling-stroke"
          />
          <polygon
            fill={dark ? "rgba(63,208,194,0.08)" : "rgba(15,118,110,0.12)"}
            points={polygonPoints(8, 14, 7, -Math.PI / 2)}
            stroke={dark ? "rgba(236,226,200,0.46)" : "rgba(42,37,32,0.5)"}
            strokeWidth={0.24}
            vectorEffect="non-scaling-stroke"
          />
          {Array.from({ length: 24 }, (_, index) => {
            const angle = (index / 24) * Math.PI * 2;
            const x = Math.cos(angle) * 60.2;
            const y = Math.sin(angle) * 60.2;
            return (
              <polygon
                fill={dark ? (index % 2 === 0 ? "rgba(63,208,194,0.24)" : "rgba(194,161,103,0.22)") : (index % 2 === 0 ? "rgba(15,118,110,0.22)" : "rgba(154,119,56,0.24)")}
                key={index}
                points={polygonPoints(8, 2.5, 1.6, angle)}
                stroke={dark ? (index % 2 === 0 ? "rgba(236,226,200,0.48)" : "rgba(194,161,103,0.55)") : (index % 2 === 0 ? "rgba(42,37,32,0.5)" : "rgba(138,106,48,0.6)")}
                strokeWidth={0.18}
                transform={`translate(${x} ${y})`}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>

        {/* Researcher threads: ownership colour + stitch dash, never entity type. */}
        <g fill="none">
          {edges.map((edge) => {
            const from = byKey.get(edge.fromKey);
            const to = byKey.get(edge.toKey);
            if (!from || !to) return null;
            const focused = focusedPathId == null || focusedPathId === edge.pathId;
            const midX = (from.position.x + to.position.x) / 2;
            const midZ = (from.position.z + to.position.z) / 2 - Math.min(8, Math.hypot(to.position.x - from.position.x, to.position.z - from.position.z) * 0.1);
            return (
              <path
                d={`M ${from.position.x} ${from.position.z} Q ${midX} ${midZ} ${to.position.x} ${to.position.z}`}
                key={edge.id}
                opacity={focused ? 0.9 : 0.26}
                stroke={journeyPathColor(edge.colorKey, resolvedTheme)}
                strokeDasharray={pathThreadDash(edge.colorKey)}
                strokeLinecap="round"
                strokeWidth={focused ? 2.1 : 1.4}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </g>

        {/* Canonical resources: one object per node, family shape + ownership cues. */}
        <g>
          {nodes.map((node) => {
            const selected = node.key === selectedKey;
            const focused = focusMatches(node);
            const dimmed = !focused || node.targetArchived;
            const primary = node.participants[0];
            return (
              <g
                aria-label={`${regionLabels[node.entityType]}: ${node.title}${statusLabels?.[node.status] ? ` — ${statusLabels[node.status]}` : ""}`}
                className="cursor-pointer outline-none"
                data-entity-id={node.entityId}
                data-entity-type={node.entityType}
                data-node-key={node.key}
                key={node.key}
                onClick={() => onSelect(node.key)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(node.key);
                  }
                }}
                opacity={dimmed ? 0.48 : 1}
                role="button"
                tabIndex={0}
                transform={`translate(${node.position.x} ${node.position.z})`}
              >
                <title>{node.title}</title>
                <circle
                  fill={dark ? "rgba(4,12,22,0.78)" : "rgba(255,252,245,0.86)"}
                  r={node.shared ? 4.1 : 3.45}
                  stroke={
                    selected
                      ? nodeTheme.selection.ring
                      : node.shared
                        ? dark
                          ? "rgba(240,231,208,0.9)"
                          : "rgba(42,37,32,0.78)"
                        : dark
                          ? "rgba(194,161,103,0.35)"
                          : "rgba(138,106,48,0.48)"
                  }
                  strokeWidth={selected ? 0.42 : 0.24}
                />
                {node.shared ? (
                  <circle
                    fill="none"
                    r={3.45}
                    stroke={dark ? "rgba(240,231,208,0.68)" : "rgba(42,37,32,0.55)"}
                    strokeDasharray="2 3"
                    strokeWidth={0.2}
                  />
                ) : null}
                {selected ? (
                  <circle
                    fill="none"
                    r={5.15}
                    stroke={nodeTheme.selection.ring}
                    strokeDasharray="3 2"
                    strokeWidth={0.38}
                  />
                ) : null}
                {node.participants.map((participant, index) => {
                  const angle = (index / Math.max(node.participants.length, 1)) * Math.PI * 2 - Math.PI / 2;
                  const portRadius = node.shared ? 3.75 : 2.75;
                  return (
                    <circle
                      cx={Math.cos(angle) * portRadius}
                      cy={Math.sin(angle) * portRadius}
                      fill={journeyPathColor(participant.colorKey, resolvedTheme)}
                      key={participant.pathId}
                      r={node.shared ? 0.56 : 0.34}
                      stroke={dark ? "rgba(4,12,22,0.9)" : "rgba(255,252,245,0.95)"}
                      strokeWidth={0.14}
                    />
                  );
                })}
                <g transform="scale(0.9)">
                  <FallbackNodeGlyph
                    dark={dark}
                    entityType={node.entityType}
                    fill={
                      primary
                        ? journeyPathColor(primary.colorKey, resolvedTheme)
                        : journeyPathColor("slate", resolvedTheme)
                    }
                    nodeTheme={nodeTheme}
                  />
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="rf-journey-fallback-notice pointer-events-none relative z-10 m-3 max-w-sm rounded-lg px-3 py-2.5 shadow-overlay sm:m-4">
        {fallbackTitle ? (
          <p className="rf-journey-fallback-title">{fallbackTitle}</p>
        ) : null}
        <p className="mt-1 text-xs leading-relaxed text-ink/90" role="status">
          {fallback}
        </p>
        {fallbackHint ? (
          <p className="mt-1 text-[11px] leading-relaxed text-muted">{fallbackHint}</p>
        ) : null}
        {nodes.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {nodes.slice(0, 6).map((node) => (
              <button
                className="pointer-events-auto rounded-md border border-border/70 bg-canvas/75 px-2 py-1 text-[10px] text-ink transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                key={node.key}
                onClick={() => onSelect(node.key)}
                type="button"
              >
                {node.title.length > 28 ? `${node.title.slice(0, 27)}…` : node.title}
              </button>
            ))}
          </div>
        ) : null}
        {nodes.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted">
            {nodes
              .flatMap((node) => node.participants)
              .filter(
                (participant, index, list) =>
                  list.findIndex((item) => item.pathId === participant.pathId) === index
              )
              .slice(0, 4)
              .map((participant) => (
                <span className="inline-flex items-center gap-1" key={participant.pathId}>
                  <span
                    aria-hidden="true"
                    className="h-1 w-4 rounded-full"
                    style={pathThreadSwatchStyle(participant.colorKey)}
                  />
                  <span className="max-w-[110px] truncate">
                    {participant.ownerName || participant.pathName}
                  </span>
                </span>
              ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export type { Point };
