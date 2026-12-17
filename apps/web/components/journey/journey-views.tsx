"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ShellIcon } from "@/components/shell/icons";
import {
  ENTITY_ORDER,
  STATUS_ORDER,
  type AtlasNode,
  type JourneyModel
} from "@/components/journey/journey-model";
import type { JourneyNodeStatusValue } from "@paper-viewer/core/journey";
import { journeyPathColor } from "./journey-theme";
import { useResolvedTheme } from "@/components/theme/theme-provider";

type ViewProps = {
  model: JourneyModel;
  selectedKey: string | null;
  onSelect: (key: string) => void;
};

function statusTone(status: JourneyNodeStatusValue): string {
  switch (status) {
    case "COMPLETED":
      return "text-success";
    case "ACTIVE":
      return "text-accent";
    case "BLOCKED":
      return "text-danger";
    case "ABANDONED":
      return "text-muted line-through";
    default:
      return "text-lapis";
  }
}

function ParticipantDots({ node }: { node: AtlasNode }) {
  const resolvedTheme = useResolvedTheme();
  return (
    <span aria-hidden="true" className="inline-flex items-center -space-x-1">
      {node.participants.slice(0, 4).map((participant) => (
        <span
          className="h-2 w-2 rounded-full ring-1 ring-raised"
          key={participant.pathId}
          style={{ backgroundColor: journeyPathColor(participant.colorKey, resolvedTheme) }}
        />
      ))}
      {node.participants.length > 4 ? (
        <span className="ps-1 text-[10px] text-muted">+{node.participants.length - 4}</span>
      ) : null}
    </span>
  );
}

export function JourneyGraphView({ model, selectedKey, onSelect }: ViewProps) {
  const t = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const resolvedTheme = useResolvedTheme();
  const [zoom, setZoom] = useState(1);

  const layout = useMemo(() => {
    if (model.nodes.length === 0) {
      return { nodes: [], width: 1000, height: 600 };
    }
    const xs = model.nodes.map((node) => node.position.x);
    const zs = model.nodes.map((node) => node.position.z);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const width = 1000;
    const height = 620;
    const padding = 60;
    const spanX = Math.max(maxX - minX, 1);
    const spanZ = Math.max(maxZ - minZ, 1);
    const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanZ);
    const offsetX = (width - spanX * scale) / 2 - minX * scale;
    const offsetY = (height - spanZ * scale) / 2 - minZ * scale;
    return {
      width,
      height,
      nodes: model.nodes.map((node) => ({
        ...node,
        sx: node.position.x * scale + offsetX,
        sy: node.position.z * scale + offsetY
      }))
    };
  }, [model.nodes]);

  const positions = useMemo(
    () => new Map(layout.nodes.map((node) => [node.key, node])),
    [layout.nodes]
  );

  if (model.nodes.length === 0) return <EmptyView />;

  return (
    <div className="relative h-full min-h-[480px] w-full overflow-hidden rounded-lg border border-border/60 bg-surface/30">
      <div className="absolute start-3 top-3 z-10 flex items-center gap-1 rounded-md border border-border/70 bg-canvas/75 p-1 backdrop-blur">
        <button
          aria-label={t("zoomIn")}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-sm text-muted hover:bg-raised hover:text-ink"
          onClick={() => setZoom((value) => Math.min(2.4, value + 0.2))}
          type="button"
        >
          +
        </button>
        <button
          aria-label={t("zoomOut")}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-sm text-muted hover:bg-raised hover:text-ink"
          onClick={() => setZoom((value) => Math.max(0.6, value - 0.2))}
          type="button"
        >
          −
        </button>
        <button
          className="rounded px-2 py-1 text-[11px] text-muted hover:bg-raised hover:text-ink"
          onClick={() => setZoom(1)}
          type="button"
        >
          {t("resetView")}
        </button>
      </div>

      <div className="h-full w-full overflow-hidden">
        <svg
          aria-label={t("graphHeading")}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
        >
          <defs>
            <radialGradient id="graph-vignette" cx="50%" cy="42%" r="62%">
              <stop offset="0%" stopColor={resolvedTheme === "light" ? "#f7f0e1" : "#12233a"} stopOpacity={resolvedTheme === "light" ? "0.72" : "0.5"} />
              <stop offset="100%" stopColor={resolvedTheme === "light" ? "#efe6d2" : "#070c15"} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect fill="url(#graph-vignette)" height={layout.height} width={layout.width} />

          <g style={{ transform: `scale(${zoom})`, transformOrigin: `${layout.width / 2}px ${layout.height / 2}px` }}>
            {model.edges.map((edge) => {
              const from = positions.get(edge.fromKey);
              const to = positions.get(edge.toKey);
              if (!from || !to) return null;
              const midX = (from.sx + to.sx) / 2;
              const midY = (from.sy + to.sy) / 2 - 20;
              return (
                <path
                  d={`M ${from.sx} ${from.sy} Q ${midX} ${midY} ${to.sx} ${to.sy}`}
                  fill="none"
                  key={edge.id}
                  opacity={0.55}
                  stroke={journeyPathColor(edge.colorKey, resolvedTheme)}
                  strokeWidth={1.3}
                />
              );
            })}

            {layout.nodes.map((node) => {
              const selected = node.key === selectedKey;
              const radius = node.shared ? 8 : 6;
              return (
                <g
                  aria-label={`${tType(node.entityType)}: ${node.title}`}
                  className="cursor-pointer outline-none"
                  key={node.key}
                  onClick={() => onSelect(node.key)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(node.key);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                >
                  {selected ? (
                    <circle
                      cx={node.sx}
                      cy={node.sy}
                      fill="none"
                      r={radius + 6}
                      stroke={resolvedTheme === "light" ? "#0f766e" : "#5eead4"}
                      strokeOpacity={0.9}
                      strokeWidth={1.2}
                    />
                  ) : null}
                  {node.shared ? (
                    <circle
                      cx={node.sx}
                      cy={node.sy}
                      fill="none"
                      r={radius + 3}
                      stroke={resolvedTheme === "light" ? "#2a2520" : "#f6f0e2"}
                      strokeOpacity={0.55}
                      strokeWidth={1}
                    />
                  ) : null}
                  <circle
                    cx={node.sx}
                    cy={node.sy}
                    fill={journeyPathColor(node.participants[0]?.colorKey ?? "slate", resolvedTheme)}
                    opacity={node.status === "ABANDONED" ? 0.45 : 0.95}
                    r={radius}
                    stroke={resolvedTheme === "light" ? "#fbf7ed" : "#070c15"}
                    strokeWidth={1.5}
                  />
                  <title>
                    {tType(node.entityType)} · {node.title} · {tStatus(node.status)}
                  </title>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="pointer-events-none absolute bottom-3 start-3 flex flex-wrap gap-3 rounded-md border border-border/60 bg-canvas/70 px-2.5 py-1.5 text-[10px] text-muted backdrop-blur">
        {ENTITY_ORDER.filter((type) => model.nodes.some((node) => node.entityType === type)).map(
          (type) => (
            <span className="inline-flex items-center gap-1.5" key={type}>
              <span className="h-1.5 w-1.5 rounded-full bg-lapis" />
              {tType(type)}
            </span>
          )
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-ivory/70" />
          {t("legendShared")}
        </span>
      </div>
    </div>
  );
}

export function JourneyTreeView({ model, selectedKey, onSelect }: ViewProps) {
  const t = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");

  if (model.nodes.length === 0) return <EmptyView />;

  return (
    <div className="rf-scroll h-full min-h-[480px] overflow-y-auto rounded-lg border border-border/60 bg-surface/25 p-4">
      <div className="mb-4">
        <h2 className="text-sm font-semibold tracking-tight text-ink">{t("treeHeading")}</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t("treeDescription")}</p>
      </div>
      <div className="space-y-5">
        {ENTITY_ORDER.map((type) => {
          const group = model.nodes.filter((node) => node.entityType === type);
          if (group.length === 0) return null;
          return (
            <section key={type}>
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
                  {tType(type)}
                </h3>
                <span className="rf-tabular text-[10px] text-muted">{group.length}</span>
              </div>
              <div className="mt-2 grid gap-2 xl:grid-cols-2">
                {STATUS_ORDER.map((status) => {
                  const rows = group.filter((node) => node.status === status);
                  if (rows.length === 0) return null;
                  return (
                    <div
                      className="rounded-md border border-border/50 bg-canvas/40 p-2"
                      key={`${type}-${status}`}
                    >
                      <p className={`px-1 pb-1 text-[10px] font-medium uppercase tracking-wide ${statusTone(status)}`}>
                        {tStatus(status)} · {rows.length}
                      </p>
                      <ul className="space-y-0.5">
                        {rows.map((node) => (
                          <li key={node.key}>
                            <NodeButton
                              node={node}
                              onSelect={onSelect}
                              selected={node.key === selectedKey}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function JourneyTimelineView({ model, selectedKey, onSelect }: ViewProps) {
  const t = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const locale = useLocale();

  const months = useMemo(() => {
    const sorted = [...model.nodes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const groups = new Map<string, { label: string; nodes: AtlasNode[] }>();
    for (const node of sorted) {
      const date = new Date(node.createdAt);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const label = new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric"
      }).format(date);
      const entry = groups.get(key) ?? { label, nodes: [] };
      entry.nodes.push(node);
      groups.set(key, entry);
    }
    return [...groups.entries()];
  }, [locale, model.nodes]);

  if (model.nodes.length === 0) return <EmptyView />;

  return (
    <div className="rf-scroll h-full min-h-[480px] overflow-y-auto rounded-lg border border-border/60 bg-surface/25 p-4 sm:p-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 ps-6">
          <h2 className="text-sm font-semibold tracking-tight text-ink">{t("timelineHeading")}</h2>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t("timelineDescription")}</p>
        </div>
        {months.map(([key, group]) => (
          <section className="relative border-s border-border/70 pb-7 ps-6" key={key}>
            <span className="absolute -start-[5px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-canvas bg-accent" />
            <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              {group.label}
            </h3>
            <ul className="mt-2 space-y-1.5">
              {group.nodes.map((node) => (
                <li key={node.key}>
                  <NodeButton
                    meta={`${tType(node.entityType)} · ${tStatus(node.status)}`}
                    node={node}
                    onSelect={onSelect}
                    selected={node.key === selectedKey}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export function JourneyOutlineView({ model, selectedKey, onSelect }: ViewProps) {
  const t = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const locale = useLocale();

  if (model.nodes.length === 0) return <EmptyView />;

  const sorted = [...model.nodes].sort((a, b) => {
    const typeDelta = ENTITY_ORDER.indexOf(a.entityType) - ENTITY_ORDER.indexOf(b.entityType);
    if (typeDelta !== 0) return typeDelta;
    return a.title.localeCompare(b.title, locale, { sensitivity: "base" });
  });

  return (
    <div className="rf-scroll flex h-full min-h-[480px] flex-col overflow-auto rounded-lg border border-border/60 bg-surface/25">
      <div className="shrink-0 border-b border-border/50 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-tight text-ink">{t("outlineHeading")}</h2>
        <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{t("outlineDescription")}</p>
      </div>
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-surface/95 backdrop-blur">
          <tr className="text-start text-[10px] uppercase tracking-[0.16em] text-muted">
            <th className="px-4 py-2.5 text-start font-medium">{t("typeHeading")}</th>
            <th className="px-4 py-2.5 text-start font-medium">{t("nodeDetails")}</th>
            <th className="px-4 py-2.5 text-start font-medium">{t("statusHeading")}</th>
            <th className="px-4 py-2.5 text-start font-medium">{t("paths")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {sorted.map((node) => {
            const selected = node.key === selectedKey;
            return (
              <tr
                className={`cursor-pointer transition-colors ${
                  selected ? "bg-accent/[0.07]" : "hover:bg-raised/60"
                }`}
                key={node.key}
                onClick={() => onSelect(node.key)}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(node.key);
                  }
                }}
              >
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">
                  {tType(node.entityType)}
                </td>
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-2">
                    <ParticipantDots node={node} />
                    <span className="min-w-0 truncate font-medium text-ink">{node.title}</span>
                    {node.shared ? (
                      <span className="shrink-0 rounded border border-ivory/25 px-1 py-0.5 text-[9px] uppercase tracking-wide text-ivory/80">
                        {t("legendShared")}
                      </span>
                    ) : null}
                  </span>
                  {node.subtitle ? (
                    <span className="mt-0.5 block truncate text-[11px] text-muted">
                      {node.subtitle}
                    </span>
                  ) : null}
                </td>
                <td className={`whitespace-nowrap px-4 py-2.5 text-xs ${statusTone(node.status)}`}>
                  {tStatus(node.status)}
                </td>
                <td className="px-4 py-2.5 text-xs text-muted">
                  {node.participants.length}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function NodeButton({
  node,
  selected,
  onSelect,
  meta
}: {
  node: AtlasNode;
  selected: boolean;
  onSelect: (key: string) => void;
  meta?: string;
}) {
  const tStatus = useTranslations("journeyNodeStatus");
  return (
    <span
      className={`flex w-full items-center gap-1 rounded-md border transition-colors ${
        selected
          ? "border-accent/50 bg-accent/[0.07]"
          : "border-transparent hover:border-border/60 hover:bg-raised/60"
      }`}
    >
      <button
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-start"
        onClick={() => onSelect(node.key)}
        type="button"
      >
        <ParticipantDots node={node} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{node.title}</span>
          <span className="mt-0.5 block truncate text-[10px] text-muted">
            {meta ?? tStatus(node.status)}
          </span>
        </span>
      </button>
      {node.href ? (
        <Link
          aria-label={node.title}
          className="me-1.5 hidden shrink-0 rounded p-1 text-muted hover:text-accent sm:inline-flex"
          href={node.href}
          tabIndex={-1}
        >
          <ShellIcon name="external" size={13} />
        </Link>
      ) : null}
    </span>
  );
}

function EmptyView() {
  const t = useTranslations("journeyAtlas");
  return (
    <div className="flex h-full min-h-[420px] items-center justify-center rounded-lg border border-dashed border-border p-8">
      <div className="max-w-sm text-center">
        <ShellIcon className="mx-auto text-muted" name="journey" size={26} />
        <p className="mt-3 text-sm text-muted">{t("emptyJourney")}</p>
      </div>
    </div>
  );
}
