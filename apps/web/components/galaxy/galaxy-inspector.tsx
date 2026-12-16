"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { GalaxyEdgeDto, GalaxyPaperDto } from "@/lib/galaxy/dto";
import { explainRelationship, formatSimilarityScore } from "@/lib/galaxy/model";
import type { GalaxyExpandMode } from "@/lib/galaxy/expansion-task";
import { providerDisplayName } from "@/lib/galaxy/ui";

const EXPAND_MODES: Array<{ mode: GalaxyExpandMode; key: string }> = [
  { mode: "REFERENCES", key: "expandReferences" },
  { mode: "CITATIONS", key: "expandCitations" },
  { mode: "RELATED", key: "expandRelated" },
  { mode: "SIMILAR", key: "expandSimilar" }
];

function provenanceProviderLabel(t: ReturnType<typeof useTranslations>, provider: string): string {
  const slug = provider.toLowerCase().replace(/-/g, "_");
  if (slug === "derived") return provider;
  return providerDisplayName(t, slug);
}

export function GalaxyInspector({
  paper,
  focalId,
  edges,
  nodesById,
  writable,
  saveBusy,
  saveMessageKey,
  expandingPaperId,
  onCameraFocus,
  onExploreFrom,
  onSave,
  onExpand,
  onSelectPaper,
  onClose
}: {
  paper: GalaxyPaperDto;
  focalId: string;
  edges: readonly GalaxyEdgeDto[];
  nodesById: ReadonlyMap<string, GalaxyPaperDto>;
  writable: boolean;
  saveBusy: boolean;
  saveMessageKey: string | null;
  expandingPaperId: string | null;
  onCameraFocus: (paperId: string) => void;
  onExploreFrom: (paperId: string) => void;
  onSave: (paperId: string) => void;
  onExpand: (paperId: string, modes: readonly GalaxyExpandMode[]) => void;
  onSelectPaper: (paperId: string) => void;
  onClose?: () => void;
}) {
  const t = useTranslations("galaxy");
  const tCommon = useTranslations("common");
  const relations = edges.filter(
    (edge) => edge.sourcePaperId === paper.id || edge.targetPaperId === paper.id
  );
  const isFocal = paper.id === focalId;
  const uncertain =
    paper.identities.some(
      (identity) =>
        identity.confidence < 0.7 || identity.matchMethod.includes("ambiguous")
    );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="galaxy-inspector">
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
          {t("inspectorTitle")}
        </p>
        {onClose ? (
          <button
            aria-label={t("closePanel")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink"
            data-testid="galaxy-inspector-close"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        ) : null}
      </div>
      <div className="space-y-4 p-3">
        <section>
          <div className="flex flex-wrap items-center gap-1.5">
            {isFocal ? (
              <span className="rounded bg-ivory/10 px-1.5 py-0.5 text-[9px] font-medium text-ivory">
                {t("focalBadge")}
              </span>
            ) : null}
            <span className="rounded border border-border/70 px-1.5 py-0.5 text-[9px] text-muted">
              {paper.inLibrary ? t("inLibraryBadge") : t("externalBadge")}
            </span>
            {uncertain ? (
              <span className="rounded border border-warning-border bg-warning-surface px-1.5 py-0.5 text-[9px] text-warning">
                {t("identityUncertain")}
              </span>
            ) : null}
          </div>
          <h2 className="mt-1.5 text-sm font-semibold leading-snug text-ink" data-testid="galaxy-inspector-title">
            {paper.title}
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            {paper.authors.length > 0 ? paper.authors.join(", ") : t("inspectNone")}
          </p>
          {isFocal ? <p className="mt-1 text-[10px] text-accent/85">{t("inspectFocal")}</p> : null}
        </section>

        <section className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
          <div>
            <p className="text-[9px] uppercase tracking-wide text-muted/70">{t("inspectYear")}</p>
            <p className="text-ink">{paper.year ?? t("inspectNone")}</p>
          </div>
          <div>
            <p className="text-[9px] uppercase tracking-wide text-muted/70">{t("inspectVenue")}</p>
            <p className="break-words text-ink">{paper.venue ?? t("inspectNone")}</p>
          </div>
          <div>
            <p className="text-[9px] uppercase tracking-wide text-muted/70">{t("inspectCitations")}</p>
            <p className="text-ink">
              {paper.citationCount !== null
                ? t("citationCount", { count: paper.citationCount })
                : t("citationsUnknown")}
            </p>
          </div>
          <div>
            <p className="text-[9px] uppercase tracking-wide text-muted/70">{t("inspectSource")}</p>
            <p className="break-words text-ink">
              {paper.providers.length > 0
                ? paper.providers.map((provider) => provenanceProviderLabel(t, provider)).join(", ")
                : paper.inLibrary
                  ? t("providerInternal")
                  : t("externalBadge")}
            </p>
          </div>
        </section>

        <section>
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            {t("expandTitle")}
          </h3>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            {EXPAND_MODES.map((item) => (
              <button
                className="inline-flex min-h-8 items-center justify-center rounded-md border border-border/70 px-2 py-1.5 text-[10px] text-muted transition-colors hover:border-accent/40 hover:text-ink disabled:opacity-50"
                data-testid={`galaxy-expand-${item.mode}`}
                disabled={!writable || expandingPaperId === paper.id}
                key={item.mode}
                onClick={() => onExpand(paper.id, [item.mode])}
                type="button"
              >
                {t(item.key)}
              </button>
            ))}
          </div>
          <button
            className="mt-1.5 inline-flex min-h-8 w-full items-center justify-center rounded-md border border-accent/30 bg-accent/5 px-2 py-1.5 text-[10px] font-medium text-accent transition-colors hover:bg-accent/10 disabled:opacity-50"
            data-testid="galaxy-expand-all"
            disabled={!writable || expandingPaperId === paper.id}
            onClick={() =>
              onExpand(
                paper.id,
                EXPAND_MODES.map((item) => item.mode)
              )
            }
            type="button"
          >
            {expandingPaperId === paper.id ? t("expanding") : t("expandAll")}
          </button>
          {!writable ? (
            <p className="mt-1 text-[10px] text-muted/80">{t("expandNeedsWritable")}</p>
          ) : null}
        </section>

        <section className="flex flex-wrap gap-1.5">
          <button
            className="inline-flex min-h-8 items-center gap-1 rounded-md bg-accent px-2.5 py-1.5 text-[10px] font-semibold text-[#04121a] hover:opacity-90"
            data-testid="galaxy-inspector-center"
            onClick={() => onCameraFocus(paper.id)}
            type="button"
          >
            {t("inspectFocus")}
          </button>
          {!isFocal ? (
            <button
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5 text-[10px] text-muted hover:border-accent/40 hover:text-accent"
              data-testid="galaxy-inspector-explore"
              onClick={() => onExploreFrom(paper.id)}
              type="button"
            >
              {t("inspectExplore")}
            </button>
          ) : null}
          {paper.inLibrary ? (
            <Link
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5 text-[10px] text-muted hover:border-accent/40 hover:text-accent"
              href={`/papers/${encodeURIComponent(paper.id)}?from=library`}
              data-testid="galaxy-inspector-open-paper"
            >
              {t("inspectOpenReader")}
            </Link>
          ) : (
            <button
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-[10px] font-medium text-accent hover:bg-accent/15 disabled:opacity-50"
              data-testid="galaxy-inspector-save"
              disabled={!writable || saveBusy}
              onClick={() => onSave(paper.id)}
              type="button"
            >
              {saveBusy ? t("inspectSaving") : t("inspectSaveLibrary")}
            </button>
          )}
          {paper.inLibrary && paper.externalUrl ? (
            <a
              className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border/70 px-2.5 py-1.5 text-[10px] text-muted hover:border-accent/40 hover:text-accent"
              href={paper.externalUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              {tCommon("sourceLink")}
            </a>
          ) : null}
        </section>
        {saveMessageKey ? (
          <p className="rounded border border-border/60 bg-surface/60 px-2 py-1.5 text-[10px] text-accent" role="status">
            {t(saveMessageKey)}
          </p>
        ) : null}

        {relations.length > 0 ? (
          <section>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              {t("inspectRelations")}
            </h3>
            <ul className="mt-1.5 space-y-1.5">
              {relations.map((edge) => {
                const otherId =
                  edge.sourcePaperId === paper.id ? edge.targetPaperId : edge.sourcePaperId;
                const other = nodesById.get(otherId);
                const explanation = explainRelationship(edge, paper.id);
                return (
                  <li className="rounded-md border border-border/50 bg-surface/40 p-2" key={edge.id}>
                    <button
                      className="text-start text-[11px] font-medium leading-snug text-ink hover:text-accent"
                      onClick={() => onSelectPaper(otherId)}
                      type="button"
                    >
                      {other?.title ?? otherId}
                    </button>
                    <p className="mt-1 text-[10px] leading-snug text-accent/90">
                      {t(explanation.key, explanation.values)}
                    </p>
                    <p className="mt-0.5 text-[9px] text-muted/75">
                      {provenanceProviderLabel(t, edge.sourceProvider)} · {edge.derivationMethod}
                      {edge.score !== null && edge.score !== undefined
                        ? ` · ${t("relationshipScore", { score: formatSimilarityScore(edge.score) })}`
                        : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : (
          <p className="text-[10px] text-muted/80">{t("relationshipNone")}</p>
        )}

        {paper.abstract ? (
          <section>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
              {t("inspectAbstract")}
            </h3>
            <p className="mt-1.5 max-h-48 overflow-y-auto whitespace-pre-line text-[11px] leading-relaxed text-muted">
              {paper.abstract}
            </p>
          </section>
        ) : (
          <p className="text-[10px] text-muted/70">{t("noAbstract")}</p>
        )}

        <section>
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">
            {t("inspectProvenance")}
          </h3>
          <div className="mt-1.5 space-y-1 text-[10px] text-muted">
            {paper.doi ? (
              <p className="break-all">
                <span className="text-muted/70">DOI: </span>
                <a
                  className="text-accent hover:underline"
                  href={`https://doi.org/${paper.doi}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {paper.doi}
                </a>
              </p>
            ) : null}
            {paper.arxivId ? (
              <p>
                <span className="text-muted/70">arXiv: </span>
                <a
                  className="text-accent hover:underline"
                  href={`https://arxiv.org/abs/${paper.arxivId}`}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {paper.arxivId}
                </a>
              </p>
            ) : null}
            {paper.identities.length > 0 ? (
              <ul className="mt-1 space-y-1">
                {paper.identities.map((identity) => (
                  <li
                    className="rounded border border-border/40 bg-surface/30 px-1.5 py-1"
                    key={`${identity.provider}:${identity.externalId}`}
                  >
                    <span className="font-medium text-ink">
                      {provenanceProviderLabel(t, identity.provider)}
                    </span>
                    <span className="block break-all text-muted/80">{identity.externalId}</span>
                    <span className="block text-muted/70">
                      {t("matchMethodLabel")}: {identity.matchMethod} ·{" "}
                      {t("matchConfidenceLabel", {
                        value: formatSimilarityScore(identity.confidence)
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted/70">{t("inspectNone")}</p>
            )}
            {paper.topics.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-1">
                {paper.topics.slice(0, 10).map((topic) => (
                  <span
                    className="rounded bg-surface px-1.5 py-0.5 text-[9px] text-muted"
                    key={topic}
                  >
                    {topic}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
