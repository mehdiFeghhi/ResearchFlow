"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { paperSourceHref } from "@/lib/retrieval-source-link";

const EVIDENCE_KEYS = {
  none: "researchEvidenceNone",
  limited: "researchEvidenceLimited",
  supported: "researchEvidenceSupported"
} as const;

const CONFIDENCE_KEYS = {
  low: "researchConfidenceLow",
  medium: "researchConfidenceMedium",
  high: "researchConfidenceHigh"
} as const;

export type AgentCitationView = {
  handle: string;
  index: number;
  paper: { id: string; title: string };
  document: { id: string };
  chunkId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  excerpt: string;
  retrievalMethod: string;
};

export type AgentStructureView = {
  findings?: Array<{ text: string; evidence?: string[]; unverified?: boolean }>;
  limitations?: string[];
  confidence?: "low" | "medium" | "high" | null;
  nextSteps?: string[];
};

export type AgentContentJson = {
  structured?: AgentStructureView | null;
  citations?: AgentCitationView[];
  citationValidation?: {
    requestedHandles?: string[];
    citedHandles?: string[];
    rejectedHandles?: string[];
    structuredValid?: boolean;
    structuredError?: string | null;
  };
  evidenceSufficiency?: "none" | "limited" | "supported";
};

export type AgentMessageView = {
  id: string;
  role: string;
  status: string;
  content: string;
  citations?: AgentCitationView[] | null;
  contentJson?: AgentContentJson | null;
  seq: number;
  createdAt: string;
  runId: string | null;
};

function CitationLink({
  citation,
  label,
  testId = "agent-inline-citation"
}: {
  citation: AgentCitationView;
  label: string;
  testId?: string;
}) {
  return (
    <Link
      href={paperSourceHref(citation.paper.id, citation.pageNumber, "agent")}
      className="mx-0.5 inline-block rounded bg-accent/10 px-1 text-xs font-medium text-accent hover:underline"
      dir="ltr"
      title={`${citation.paper.title} · p. ${citation.pageNumber}`}
      data-testid={testId}
    >
      [{label}]
    </Link>
  );
}

export function AgentResearchMessage({ message }: { message: AgentMessageView }) {
  const t = useTranslations("agent");
  const citations = (message.citations ?? message.contentJson?.citations ?? []).filter(
    (citation): citation is AgentCitationView => Boolean(citation && citation.handle)
  );
  const byHandle = new Map(citations.map((citation) => [citation.handle, citation]));
  const structured = message.contentJson?.structured ?? null;
  const rejected = message.contentJson?.citationValidation?.rejectedHandles ?? [];
  const sufficiency = message.contentJson?.evidenceSufficiency ?? (citations.length === 0 ? "none" : "limited");

  // Render `[E1]` as a numbered link to its canonical source. Unknown handles
  // are left as plain text rather than silently turning into a citation.
  const rendered = message.content.split(/(\[E\d{1,4}\])/g).map((part, position) => {
    const match = /^\[(E\d{1,4})\]$/.exec(part);
    if (!match) {
      return (
        <span dir="auto" key={position}>
          {part}
        </span>
      );
    }
    const citation = byHandle.get(match[1]!);
    if (!citation) {
      return (
        <bdi key={position}>
          {part}
        </bdi>
      );
    }
    return <CitationLink key={position} citation={citation} label={String(citation.index)} />;
  });

  return (
    <article className="space-y-2" data-testid="agent-assistant-message">
      <div className="flex items-center gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("assistant")}</p>
        {message.status === "PARTIAL" ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
            {t("messageStatusPartial")}
          </span>
        ) : null}
        {message.status === "FAILED" ? (
          <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">
            {t("messageStatusFailed")}
          </span>
        ) : null}
      </div>

      <div className="whitespace-pre-wrap text-start text-sm leading-relaxed" data-testid="agent-message-content">
        {rendered}
      </div>

      {structured?.findings?.length ? (
        <section className="rounded-md border border-border bg-background p-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
            {t("researchFindings")}
          </h3>
          <ul className="space-y-1 text-sm">
            {structured.findings.map((finding, index) => (
              <li key={index} className="flex gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                <span dir="auto">
                  {finding.text}
                  {(finding.evidence ?? []).map((handle) => {
                    const citation = byHandle.get(handle);
                    return citation ? (
                      <CitationLink
                        key={handle}
                        citation={citation}
                        label={String(citation.index)}
                        testId="agent-finding-citation"
                      />
                    ) : null;
                  })}
                  {finding.unverified ? (
                    <span className="ms-1 text-xs text-amber-700">{t("researchUnverifiedFinding")}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {structured?.limitations?.length ? (
        <section className="rounded-md border border-amber-200 bg-amber-50 p-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-amber-800">
            {t("researchLimitations")}
          </h3>
          <ul className="list-disc space-y-0.5 ps-4 text-sm text-amber-900">
            {structured.limitations.map((limitation, index) => (
              <li dir="auto" key={index}>{limitation}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {structured?.nextSteps?.length ? (
        <section className="text-sm">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
            {t("researchNextSteps")}
          </h3>
          <ul className="list-disc space-y-0.5 ps-4">
            {structured.nextSteps.map((step, index) => (
              <li dir="auto" key={index}>{step}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-muted/10 px-1.5 py-0.5" data-testid="agent-evidence-status">
          {t(EVIDENCE_KEYS[sufficiency])}
        </span>
        {structured?.confidence ? (
          <span className="rounded bg-muted/10 px-1.5 py-0.5">
            {t("researchConfidence")}: {t(CONFIDENCE_KEYS[structured.confidence])}
          </span>
        ) : null}
        {rejected.length > 0 ? (
          <span className="text-amber-700" data-testid="agent-citation-warning">
            {t("researchRejected", { count: rejected.length })}
          </span>
        ) : null}
      </div>

      {citations.length > 0 ? (
        <section className="rounded-md border border-border bg-background p-3" data-testid="agent-sources">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            {t("researchSources")}
          </h3>
          <ol className="space-y-2 text-sm">
            {citations.map((citation) => (
              <li key={citation.handle} className="space-y-1" data-testid="agent-source">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-xs font-mono text-muted">[{citation.index}]</span>
                  <Link
                    href={paperSourceHref(citation.paper.id, citation.pageNumber, "agent")}
                    className="font-medium text-accent hover:underline"
                    data-testid="agent-source-link"
                    dir="auto"
                  >
                    {citation.paper.title}
                  </Link>
                  <span className="inline-block text-xs text-muted" dir="ltr">
                    {citation.pageNumber === citation.endPage
                      ? t("researchPage", { page: citation.pageNumber })
                      : t("researchPages", { from: citation.pageNumber, to: citation.endPage })}
                  </span>
                  {citation.sectionPath ? (
                    <span className="text-xs text-muted" dir="auto">{citation.sectionPath}</span>
                  ) : null}
                </div>
                <p className="line-clamp-3 text-start text-xs text-muted" dir="auto">{citation.excerpt}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <p className="text-xs text-muted" data-testid="agent-no-sources">
          {t("researchNoSources")}
        </p>
      )}
    </article>
  );
}
