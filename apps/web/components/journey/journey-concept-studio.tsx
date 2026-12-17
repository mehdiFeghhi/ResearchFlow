"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { JourneySnapshotDto } from "@/lib/journey";
import { JourneyAtlas } from "@/components/journey/journey-atlas";
import {
  buildJourneyModel,
  nodeByKey,
  pathThreadSwatchStyle,
  type AtlasNode
} from "@/components/journey/journey-model";
import {
  JOURNEY_ART_DIRECTION,
  type ArtDirection
} from "@/components/journey/journey-universe";
import { ShellIcon } from "@/components/shell/icons";
import { useInspector } from "@/components/shell/inspector";

type Quality = "auto" | "high" | "low";

const CONCEPTS: ArtDirection[] = ["tabriz", "isfahan", "kashan"];

const CONCEPT_COPY: Record<
  ArtDirection,
  { name: string; tagline: string; description: string; stone: string }
> = {
  tabriz: {
    name: "conceptTabriz",
    tagline: "conceptTabrizTagline",
    description: "conceptTabrizDescription",
    stone: "bg-[#c9a25b]"
  },
  isfahan: {
    name: "conceptIsfahan",
    tagline: "conceptIsfahanTagline",
    description: "conceptIsfahanDescription",
    stone: "bg-[#d2b878]"
  },
  kashan: {
    name: "conceptKashan",
    tagline: "conceptKashanTagline",
    description: "conceptKashanDescription",
    stone: "bg-[#22b8b0]"
  }
};

/**
 * Client-side Art Direction Studio over one canonical snapshot.
 *
 * Every tab uses the same `model.nodes` and `model.edges`; only the generated
 * environment changes. The studio is an exploration surface, not a separate
 * product mode or a source of demo data.
 */
export function JourneyConceptStudio({
  initialSnapshot,
  initialConcept,
  initialQuality
}: {
  initialSnapshot: JourneySnapshotDto;
  initialConcept: ArtDirection;
  initialQuality: Quality;
}) {
  const t = useTranslations("journeyStudio");
  const tAtlas = useTranslations("journeyAtlas");
  const tType = useTranslations("journeyEntityType");
  const tStatus = useTranslations("journeyNodeStatus");
  const { openInspector } = useInspector();

  const [concept, setConcept] = useState<ArtDirection>(initialConcept);
  const [quality, setQuality] = useState<Quality>(initialQuality);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const model = useMemo(() => buildJourneyModel(initialSnapshot), [initialSnapshot]);
  const selected = useMemo(() => nodeByKey(model, selectedKey), [model, selectedKey]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const select = useCallback((key: string | null) => {
    setSelectedKey(key);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("concept", concept);
    params.set("quality", quality);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, [concept, quality]);

  const copy = CONCEPT_COPY[concept];

  return (
    <div
      className="flex h-[calc(100vh-4rem)] min-h-[640px] flex-col bg-[#08162b]"
      data-testid="journey-art-direction-studio"
    >
      <header className="shrink-0 border-b border-border/60 bg-[#0a172b]/92 backdrop-blur">
        <div className="flex flex-wrap items-start justify-between gap-4 px-4 py-3 lg:px-5">
          <div className="min-w-0">
            <Link
              className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-accent hover:text-accent-strong"
              href={`/w/${encodeURIComponent(initialSnapshot.workspaceId)}/journey`}
            >
              <ShellIcon name="arrow" size={12} />
              {t("back")}
            </Link>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">{t("title")}</h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">{t("subtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StudioStat label={tAtlas("statsResources")} value={model.stats.resources} />
            <StudioStat label={tAtlas("statsPaths")} value={model.stats.paths} />
            <StudioStat label={tAtlas("statsShared")} value={model.stats.shared} />
            <StudioStat label={tAtlas("statsCompleted")} value={model.stats.completed} />
            <span className="mx-1 hidden h-6 w-px bg-border/70 sm:block" />
            <span className="rounded-md border border-accent/30 bg-accent/[0.06] px-2 py-1 text-[10px] text-accent">
              {t("canonicalBadge")}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-3 pb-3 lg:px-4">
          <div
            aria-label={t("title")}
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
          >
            {CONCEPTS.map((item) => {
              const itemCopy = CONCEPT_COPY[item];
              const active = item === concept;
              return (
                <button
                  aria-selected={active}
                  className={`group flex min-w-[150px] items-center gap-2 rounded-md border px-2.5 py-1.5 text-start transition-colors ${
                    active
                      ? "border-accent/45 bg-accent/[0.08] text-ink"
                      : "border-border/60 text-muted hover:border-border hover:bg-raised/60 hover:text-ink"
                  }`}
                  key={item}
                  onClick={() => setConcept(item)}
                  role="tab"
                  type="button"
                >
                  <span className={`h-2.5 w-2.5 rounded-sm ${itemCopy.stone}`} />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold">{t(itemCopy.name)}</span>
                    <span className="block truncate text-[10px] text-muted">
                      {t(itemCopy.tagline)}
                    </span>
                  </span>
                  {item === JOURNEY_ART_DIRECTION ? (
                    <span className="ms-auto rounded bg-accent/15 px-1 text-[9px] font-medium text-accent">
                      {t("selected")}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            className="inline-flex h-8 items-center gap-1 rounded-md border border-border/70 px-2 text-[11px] text-muted transition-colors hover:text-ink"
            onClick={() => {
              setSelectedKey(null);
              setResetSignal((value) => value + 1);
            }}
            type="button"
          >
            <ShellIcon name="cube" size={13} />
            {tAtlas("resetView")}
          </button>
          <label className="ms-auto flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
            <span className="hidden uppercase tracking-[0.12em] sm:inline">{t("detail")}</span>
            <select
              aria-label={t("detail")}
              className="h-8 rounded-md border border-border/70 bg-surface/70 px-2 text-[11px] text-muted outline-none focus:border-accent/50"
              onChange={(event) => setQuality(event.target.value as Quality)}
              value={quality}
            >
              <option value="auto">{tAtlas("qualityAuto")}</option>
              <option value="high">{tAtlas("qualityHigh")}</option>
              <option value="low">{tAtlas("qualityLow")}</option>
            </select>
          </label>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        <section className="relative min-w-0 flex-1">
          <JourneyAtlas
            ariaLabel={tMapAria(t)}
            artDirection={concept}
            edges={model.edges}
            environmentNodes={model.nodes}
            fallback={tAtlas("webglUnavailable")}
            fallbackHint={tAtlas("fallbackHint")}
            fallbackTitle={tAtlas("fallbackTitle")}
            nodes={model.nodes}
            onSelect={select}
            quality={quality}
            reducedMotion={reducedMotion}
            regionLabels={{
              TOPIC: tType("TOPIC"),
              PAPER: tType("PAPER"),
              FINDING: tType("FINDING"),
              REPORT: tType("REPORT"),
              TASK: tType("TASK"),
              WEBSITE: tType("WEBSITE")
            }}
            resetSignal={resetSignal}
            selectedKey={selectedKey}
            statusLabels={{
              ACTIVE: tStatus("ACTIVE"),
              PLANNED: tStatus("PLANNED"),
              BLOCKED: tStatus("BLOCKED"),
              COMPLETED: tStatus("COMPLETED"),
              ABANDONED: tStatus("ABANDONED")
            }}
          />
          <div className="pointer-events-none absolute inset-0 z-[5] bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(4,12,26,0.2)_100%)]" />
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-20 bg-gradient-to-b from-[#08162b]/60 to-transparent" />

          <div className="pointer-events-none absolute bottom-3 start-3 z-10 rounded-md border border-border/60 bg-[#08111e]/78 px-2.5 py-1.5 text-[10px] text-muted backdrop-blur xl:hidden">
            <span className={`me-1.5 inline-block h-2 w-2 rounded-sm ${copy.stone}`} />
            <span className="font-semibold text-ink">{t(copy.name)}</span>
            <span className="ms-1.5 text-muted/80">{t(copy.tagline)}</span>
          </div>
        </section>

        <aside className="hidden w-[318px] shrink-0 overflow-y-auto border-s border-border/60 bg-[#0a172b]/78 xl:block">
          <div className="border-b border-border/60 p-4">
            <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
              <span className={`h-2 w-2 rounded-sm ${copy.stone}`} />
              {t(copy.name)}
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">{t(copy.tagline)}</p>
            <p className="mt-2 text-[11px] leading-relaxed text-muted">{t(copy.description)}</p>
            <p className="mt-2 text-[10px] leading-relaxed text-muted/75">{t("dataNote")}</p>
            <div className="mt-3 rounded-md border border-border/60 bg-surface/40 p-2.5">
              <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted">{t("craft")}</p>
              <p className="mt-1 text-[10px] text-ink">{t("craft1")}</p>
              <p className="text-[10px] text-muted/80">{t("craft2")}</p>
              <p className="mt-1 text-[10px] text-accent">{t("craft3")}</p>
            </div>
          </div>
          <StudioDetails
            node={selected}
            onInspect={() => {
              if (!selected || selected.entityType === "TOPIC") return;
              openInspector(selected.entityType, selected.entityId);
            }}
            tStatus={tStatus}
            tType={tType}
          />
        </aside>

        {selected ? (
          <div className="absolute inset-x-3 bottom-3 z-20 max-h-[48%] overflow-y-auto rounded-lg border border-border/70 bg-[#08111e]/96 shadow-overlay backdrop-blur xl:hidden">
            <div className="flex justify-end px-2 pt-2">
              <button
                aria-label={t("clear")}
                className="inline-flex h-7 w-7 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink"
                onClick={() => setSelectedKey(null)}
                type="button"
              >
                <ShellIcon name="close" size={15} />
              </button>
            </div>
            <StudioDetails
              node={selected}
              onInspect={() => {
                if (!selected || selected.entityType === "TOPIC") return;
                openInspector(selected.entityType, selected.entityId);
              }}
              tStatus={tStatus}
              tType={tType}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function tMapAria(t: ReturnType<typeof useTranslations>): string {
  return t("mapAria");
}

function StudioStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-[72px] rounded-md border border-border/60 bg-surface/50 px-2.5 py-1.5">
      <p className="rf-tabular text-sm font-semibold text-ink">{value}</p>
      <p className="truncate text-[9px] uppercase tracking-[0.12em] text-muted">{label}</p>
    </div>
  );
}

function StudioDetails({
  node,
  onInspect,
  tType,
  tStatus
}: {
  node: AtlasNode | null;
  onInspect: () => void;
  tType: ReturnType<typeof useTranslations>;
  tStatus: ReturnType<typeof useTranslations>;
}) {
  const t = useTranslations("journeyStudio");
  const tAtlas = useTranslations("journeyAtlas");
  if (!node) {
    return (
      <div className="p-4">
        <div className="rounded-lg border border-dashed border-border/70 p-4">
          <ShellIcon className="text-muted" name="inspect" size={20} />
          <p className="mt-2 text-xs leading-relaxed text-muted">{t("noSelection")}</p>
        </div>
        <div className="mt-4 rounded-lg border border-border/60 bg-surface/40 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            {t("whatChanges")}
          </p>
          <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-muted">
            <li>{t("whatChanges1")}</li>
            <li>{t("whatChanges2")}</li>
            <li>{t("whatChanges3")}</li>
          </ul>
        </div>
      </div>
    );
  }
  return (
    <div className="p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
        {tType(node.entityType)}
      </p>
      <h2 className="mt-1 text-base font-semibold leading-snug text-ink">{node.title}</h2>
      {node.subtitle ? (
        <p className="mt-1 break-words text-[11px] leading-relaxed text-muted">{node.subtitle}</p>
      ) : null}
      <p className="mt-3 inline-flex rounded-md border border-border/70 px-1.5 py-0.5 text-[9px] text-muted">
        {tStatus(node.status)}
      </p>

      {node.shared ? (
        <p className="mt-3 rounded-md border border-ivory/20 bg-ivory/[0.04] px-2 py-1.5 text-[10px] text-ivory/85">
          {tAtlas("sharedBy", { count: node.participants.length })}
        </p>
      ) : null}

      <section className="mt-4">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {tAtlas("pathOwnership")}
        </h3>
        <ul className="mt-1.5 space-y-1.5">
          {node.participants.map((participant) => (
            <li className="flex items-start gap-2" key={participant.pathId}>
              <span
                aria-hidden="true"
                className="mt-1.5 h-1.5 w-5 shrink-0 rounded-full"
                style={pathThreadSwatchStyle(participant.colorKey)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-ink">{participant.pathName}</span>
                <span className="block truncate text-[10px] text-muted">
                  {participant.ownerName || tAtlas("ownerYou")} ·{" "}
                  {tStatus(participant.nodeStatus)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-3">
        {node.entityType !== "TOPIC" ? (
          <button
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-[#04121a] hover:opacity-90"
            onClick={onInspect}
            type="button"
          >
            <ShellIcon name="inspect" size={13} />
            {tAtlas("inspect")}
          </button>
        ) : null}
        <Link
          className="inline-flex items-center gap-1.5 rounded-md border border-border/70 px-2.5 py-1.5 text-[11px] text-muted hover:border-accent/40 hover:text-accent"
          href={node.href}
        >
          {tAtlas("openCanonical")}
          <ShellIcon name="external" size={12} />
        </Link>
      </div>
    </div>
  );
}
