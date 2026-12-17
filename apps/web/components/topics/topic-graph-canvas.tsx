"use client";

import React from "react";
import type { TopicGraphDto } from "@paper-viewer/db/topic-graph";
import {
  TOPIC_GRAPH_NODE_RADIUS,
  graphNeighborIds,
  layoutTopicGraph,
  truncateTopicLabel
} from "@/lib/topic-ui";

export interface TopicGraphCanvasLabels {
  canvasAria: string;
  nodeAria: (name: string) => string;
  edgeAria: (type: string, source: string, target: string) => string;
}

/**
 * Lightweight SVG renderer. There is no graph library in the project and the
 * graph API already returns a bounded, deterministic node/edge list, so a
 * radial layout is enough and keeps the dependency surface unchanged.
 *
 * Directed edges use an arrow marker; symmetric edges use a dashed line with no
 * marker. The legend and edge <title> text repeat the distinction, so colour is
 * never the only signal.
 */
export function TopicGraphCanvas({
  graph,
  selectedId,
  onSelect,
  labels
}: {
  graph: TopicGraphDto;
  selectedId: string | null;
  onSelect: (topicId: string) => void;
  labels: TopicGraphCanvasLabels;
}) {
  const layout = layoutTopicGraph(graph);
  const neighbors = selectedId ? graphNeighborIds(graph, selectedId) : new Set<string>();
  const names = new Map(graph.nodes.map((node) => [node.id, node.name] as const));

  return (
    <div className="w-full overflow-x-auto rounded border border-border bg-white">
      <svg
        role="group"
        aria-label={labels.canvasAria}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="mx-auto block h-auto min-w-[640px] max-w-full"
      >
        <defs>
          <marker
            id="topic-graph-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className="fill-accent" />
          </marker>
        </defs>

        <g aria-hidden="true">
          {layout.edges.map(({ edge, x1, y1, x2, y2 }) => {
            const source = names.get(edge.sourceTopicId) ?? "";
            const target = names.get(edge.targetTopicId) ?? "";
            const directed = edge.directed;
            const highlighted =
              selectedId !== null &&
              (edge.sourceTopicId === selectedId || edge.targetTopicId === selectedId);
            return (
              <g key={edge.id}>
                <title>{labels.edgeAria(edge.type, source, target)}</title>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  className={directed ? "stroke-accent" : "stroke-muted"}
                  strokeWidth={highlighted ? 2.75 : 1.75}
                  strokeDasharray={directed ? undefined : "7 5"}
                  markerEnd={directed ? "url(#topic-graph-arrow)" : undefined}
                  opacity={highlighted ? 1 : 0.55}
                />
              </g>
            );
          })}
        </g>

        {layout.nodes.map(({ node, x, y }) => {
          const selected = node.id === selectedId;
          const neighbor = neighbors.has(node.id);
          const relationLabel = labels.nodeAria(node.name);
          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              data-topic-id={node.id}
              aria-label={relationLabel}
              aria-pressed={selected}
              className="group cursor-pointer outline-none"
              onClick={() => onSelect(node.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(node.id);
                }
              }}
            >
              <title>{node.name}</title>
              <circle
                cx={x}
                cy={y}
                r={TOPIC_GRAPH_NODE_RADIUS + 5}
                className="fill-none stroke-accent opacity-0 group-focus-visible:opacity-100"
                strokeWidth={2}
              />
              <circle
                cx={x}
                cy={y}
                r={TOPIC_GRAPH_NODE_RADIUS}
                className={
                  selected
                    ? "fill-accent stroke-accent"
                    : neighbor
                      ? "fill-accent/10 stroke-accent"
                      : "fill-white stroke-control"
                }
                strokeWidth={selected || neighbor ? 3 : 1.5}
              />
              <text
                x={x}
                y={y + 4}
                textAnchor="middle"
                className={selected ? "fill-accent-contrast text-[11px] font-medium" : "fill-ink text-[11px]"}
                pointerEvents="none"
              >
                {truncateTopicLabel(node.name, 18)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
