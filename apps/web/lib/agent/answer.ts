/**
 * M9-B — evidence-grounded answer materialization.
 *
 * Hermes produces presentation text. This module turns the evidence handles it
 * cites into canonically validated citations:
 *
 *   1. parse an optional strict `researchflow` JSON block;
 *   2. extract `[E<n>]` handles from the text;
 *   3. revalidate every handle against this run's evidence ledger, the current
 *      chunk pointers and live paper access;
 *   4. drop invalid handles from the text (recording them), never inventing a
 *      claim-to-source relationship;
 *   5. persist only the surviving canonical references.
 *
 * The raw answer is preserved if structured output is malformed.
 */
import type { AgentEvidence, Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { revalidateEvidenceChunk, type CanonicalChunkView } from "./tools/evidence-store";

type Db = PrismaClient;

const MAX_STRUCTURED_FINDINGS = 20;
const MAX_STRUCTURED_LIST = 12;
const MAX_DISPLAY_CHARS = 200_000;

export const RESEARCH_ANSWER_FENCE = "researchflow";

const handleSchema = z.string().regex(/^E\d{1,4}$/);

const structuredSchema = z
  .object({
    findings: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(2_000),
            evidence: z.array(handleSchema).max(20).optional()
          })
          .strict()
      )
      .max(MAX_STRUCTURED_FINDINGS)
      .optional(),
    limitations: z.array(z.string().trim().min(1).max(1_000)).max(MAX_STRUCTURED_LIST).optional(),
    confidence: z.enum(["low", "medium", "high"]).optional(),
    nextSteps: z.array(z.string().trim().min(1).max(500)).max(MAX_STRUCTURED_LIST).optional()
  })
  .strict();

export type ResearchFinding = {
  text: string;
  evidence: string[];
  /** True when the model attached references but none survived validation. */
  unverified: boolean;
};

export type ResearchAnswerStructure = {
  findings: ResearchFinding[];
  limitations: string[];
  confidence: "low" | "medium" | "high" | null;
  nextSteps: string[];
};

export type AgentCitation = {
  handle: string;
  index: number;
  paper: { id: string; title: string };
  document: { id: string };
  documentVersionId: string;
  chunkSetId: string;
  chunkId: string;
  pageNumber: number;
  endPage: number;
  sectionPath: string | null;
  excerpt: string;
  charStart: number | null;
  charEnd: number | null;
  bbox: Prisma.JsonValue | null;
  retrievalMethod: string;
  rrfScore: number | null;
};

export type CitationValidation = {
  requestedHandles: string[];
  citedHandles: string[];
  rejectedHandles: string[];
  structuredValid: boolean;
  structuredError: string | null;
};

export type GroundedAnswer = {
  text: string;
  citations: AgentCitation[];
  structured: ResearchAnswerStructure | null;
  validation: CitationValidation;
  evidenceSufficiency: "none" | "limited" | "supported";
  contentJson: Prisma.InputJsonValue;
};

export function extractStructuredBlock(raw: string): {
  text: string;
  structuredJson: unknown | null;
  malformedBlock: boolean;
} {
  const fence = new RegExp("```" + RESEARCH_ANSWER_FENCE + "\\s*([\\s\\S]*?)```", "i");
  const match = fence.exec(raw);
  if (!match) return { text: raw, structuredJson: null, malformedBlock: false };
  const text = `${raw.slice(0, match.index)}${raw.slice(match.index + match[0].length)}`.trimEnd();
  try {
    return { text, structuredJson: JSON.parse(match[1]!.trim()), malformedBlock: false };
  } catch {
    return { text, structuredJson: null, malformedBlock: true };
  }
}

/**
 * Citation markers. The prompt asks for `[E1]`, but local models sometimes emit
 * `(E1)`; both are accepted because every handle is still validated against the
 * run's evidence ledger before it becomes a citation. Anything that does not
 * match a recorded handle is dropped.
 */
const HANDLE_PATTERN = /\[(E\d{1,4})\]/g;

/** `(E1)` and markdown-bold `**E1**` are normalized to the canonical `[E1]`. */
const HANDLE_VARIANTS: ReadonlyArray<RegExp> = [
  /\((E\d{1,4})\)/g,
  /\*\*(E\d{1,4})\*\*/g
];

export function normalizeHandleMarkers(text: string): string {
  let normalized = text;
  for (const variant of HANDLE_VARIANTS) {
    normalized = normalized.replace(variant, "[$1]");
  }
  return normalized;
}

export function extractHandleOrder(text: string): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  const pattern = new RegExp(HANDLE_PATTERN.source, "g");
  const normalized = normalizeHandleMarkers(text);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const handle = match[1]!;
    if (!seen.has(handle)) {
      seen.add(handle);
      order.push(handle);
    }
  }
  return order;
}

function handleOrdinal(handle: string): number {
  return Number(handle.slice(1));
}

function sanitizeText(raw: string): string {
  const text = raw.trim();
  return text.length <= MAX_DISPLAY_CHARS ? text : `${text.slice(0, MAX_DISPLAY_CHARS - 3)}...`;
}

function buildCitation(
  handle: string,
  index: number,
  evidence: AgentEvidence,
  chunk: CanonicalChunkView
): AgentCitation {
  return {
    handle,
    index,
    paper: { id: chunk.paperId, title: chunk.paperTitle },
    document: { id: chunk.documentId },
    documentVersionId: chunk.documentVersionId,
    chunkSetId: chunk.chunkSetId,
    chunkId: chunk.chunkId,
    pageNumber: chunk.pageNumber,
    endPage: chunk.endPage,
    sectionPath: chunk.sectionPath,
    excerpt: evidence.excerpt,
    charStart: chunk.charStart,
    charEnd: chunk.charEnd,
    bbox: chunk.bbox,
    retrievalMethod: evidence.retrievalMethod,
    rrfScore: evidence.rrfScore
  };
}

/**
 * Validate citations and build the canonical presentation record. This is
 * intentionally independent of the provider and the UI.
 */
export async function groundAnswer(input: {
  db: Db;
  runId: string;
  workspaceId: string;
  userId: string;
  output: string;
}): Promise<GroundedAnswer> {
  const raw = typeof input.output === "string" ? input.output : "";
  const extracted = extractStructuredBlock(raw);

  const parsedStructured = extracted.structuredJson
    ? structuredSchema.safeParse(extracted.structuredJson)
    : null;

  // A finding may cite evidence that is not repeated in the prose. Validate
  // the union so a structured finding cannot point at an unvalidated handle,
  // while prose-only handles keep their first-appearance order.
  const inlineHandles = extractHandleOrder(extracted.text);
  const structuredHandles = parsedStructured?.success
    ? [
        ...new Set(
          (parsedStructured.data.findings ?? []).flatMap((finding) => finding.evidence ?? [])
        )
      ]
    : [];
  const requestedHandles = [...new Set([...inlineHandles, ...structuredHandles])];
  const structuredValid = parsedStructured ? parsedStructured.success : extracted.structuredJson === null;
  const structuredError = parsedStructured && !parsedStructured.success
    ? parsedStructured.error.issues[0]?.message ?? "invalid structured answer"
    : extracted.malformedBlock
      ? "malformed researchflow block"
      : null;

  const evidenceByOrdinal = new Map<number, AgentEvidence>();
  if (requestedHandles.length > 0) {
    const rows = await input.db.agentEvidence.findMany({
      where: { runId: input.runId, ordinal: { in: requestedHandles.map(handleOrdinal) } }
    });
    for (const row of rows) evidenceByOrdinal.set(row.ordinal, row);
  }

  const validated = new Map<string, { evidence: AgentEvidence; chunk: CanonicalChunkView }>();
  const rejected: string[] = [];
  for (const handle of requestedHandles) {
    const evidence = evidenceByOrdinal.get(handleOrdinal(handle));
    if (!evidence) {
      rejected.push(handle);
      continue;
    }
    const chunk = await revalidateEvidenceChunk({
      db: input.db,
      workspaceId: input.workspaceId,
      userId: input.userId,
      evidence
    });
    if (!chunk) {
      rejected.push(handle);
      continue;
    }
    validated.set(handle, { evidence, chunk });
  }

  let text = normalizeHandleMarkers(extracted.text);
  if (rejected.length > 0) {
    // A rejected reference must never be presented as support: remove the
    // marker and record it in the validation report. The surrounding sentence
    // is left intact so the answer is still readable.
    for (const handle of rejected) {
      text = text.split(`[${handle}]`).join("");
    }
    text = text.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trimEnd();
  }
  text = sanitizeText(text);

  const citations: AgentCitation[] = [];
  const indexByHandle = new Map<string, number>();
  for (const handle of [...new Set([...extractHandleOrder(text), ...structuredHandles])]) {
    const found = validated.get(handle);
    if (!found) continue;
    const index = citations.length + 1;
    citations.push(buildCitation(handle, index, found.evidence, found.chunk));
    indexByHandle.set(handle, index);
  }

  let structured: ResearchAnswerStructure | null = null;
  if (parsedStructured?.success) {
    const value = parsedStructured.data;
    const findings: ResearchFinding[] = [];
    for (const finding of value.findings ?? []) {
      const requested = finding.evidence ?? [];
      const kept = requested.filter((handle) => indexByHandle.has(handle));
      findings.push({
        text: finding.text,
        evidence: kept,
        unverified: requested.length > 0 && kept.length === 0
      });
    }
    structured = {
      findings,
      limitations: value.limitations ?? [],
      confidence: value.confidence ?? null,
      nextSteps: value.nextSteps ?? []
    };
  }

  const citedEvidence = citations
    .map((citation) => validated.get(citation.handle)?.evidence)
    .filter((evidence): evidence is AgentEvidence => Boolean(evidence));
  if (citedEvidence.length > 0) {
    await input.db.agentEvidence.updateMany({
      where: { runId: input.runId, id: { in: citedEvidence.map((evidence) => evidence.id) } },
      data: { cited: true, validatedAt: new Date() }
    });
  }

  const evidenceSufficiency: GroundedAnswer["evidenceSufficiency"] =
    citations.length === 0 ? "none" : citations.length === 1 ? "limited" : "supported";

  const validation: CitationValidation = {
    requestedHandles,
    citedHandles: citations.map((citation) => citation.handle),
    rejectedHandles: rejected,
    structuredValid: structured !== null || (structuredValid && extracted.structuredJson === null),
    structuredError
  };

  return {
    text,
    citations,
    structured,
    validation,
    evidenceSufficiency,
    contentJson: {
      structured,
      citations,
      citationValidation: validation,
      evidenceSufficiency
    } as Prisma.InputJsonValue
  };
}
