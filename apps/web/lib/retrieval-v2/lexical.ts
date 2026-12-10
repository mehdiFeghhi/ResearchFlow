/**
 * T3-7/M2 — canonical PostgreSQL lexical retrieval.
 *
 * The only lexical corpus is `DocumentChunk`. The GIN-indexed `searchVector` is
 * built from the M2 application-normalized `searchText` when present (new
 * chunks), falling back to canonical `text` for pre-M2 chunks until they are
 * re-chunked. Queries use the same normalization contract before
 * `websearch_to_tsquery` and `ts_rank_cd`.
 *
 * The SQL is parameterized and bounded; only ids and a rank score leave the
 * database. Authorization and currentness remain canonical SQL predicates,
 * never lexical-ranking side effects.
 */

import { Prisma } from "@prisma/client";
import { normalizeLexicalQuery } from "@paper-viewer/core/lexical-normalization";
import type { RetrievalV2Db } from "./scope";
import { RETRIEVAL_V2_LEXICAL_DEPTH, type RetrievalV2Filters } from "./types";

export type LexicalCandidate = {
  chunkId: string;
  score: number;
};

export type LexicalSearchInput = {
  workspaceId: string;
  chunkSetIds: readonly string[];
  query: string;
  filters?: RetrievalV2Filters;
  depth?: number;
  timeoutMs: number;
};

function pageFilter(filters: RetrievalV2Filters | undefined): Prisma.Sql {
  if (!filters?.pageRange) return Prisma.empty;
  return Prisma.sql`AND c."pageNumber" <= ${filters.pageRange.to} AND c."endPage" >= ${filters.pageRange.from}`;
}

function blockKindFilter(filters: RetrievalV2Filters | undefined): Prisma.Sql {
  const kinds = filters?.blockKinds;
  if (!kinds || kinds.length === 0) return Prisma.empty;
  return Prisma.sql`AND c."blockKind"::text IN (${Prisma.join([...kinds])})`;
}

/**
 * Run one bounded lexical query. It only returns ids from the caller-supplied
 * active chunk sets and re-asserts current pointers in SQL, so a version that
 * changed between eligibility resolution and this query cannot leak an old
 * chunk into the candidate list.
 */
export async function searchLexical(
  input: LexicalSearchInput,
  db: RetrievalV2Db
): Promise<LexicalCandidate[]> {
  const chunkSetIds = [...new Set(input.chunkSetIds.filter((id) => id.length > 0))];
  if (chunkSetIds.length === 0) return [];
  const normalizedQuery = normalizeLexicalQuery(input.query);
  if (normalizedQuery.length === 0) return [];
  const depth = Math.max(1, Math.min(input.depth ?? RETRIEVAL_V2_LEXICAL_DEPTH, RETRIEVAL_V2_LEXICAL_DEPTH));
  const timeoutMs = Math.max(1, Math.trunc(input.timeoutMs));

  const query = Prisma.sql`
    SELECT
      c."id" AS "chunkId",
      ts_rank_cd(c."searchVector", t.q)::float8 AS "score"
    FROM "DocumentChunk" c
    JOIN "DocumentVersion" dv
      ON dv."workspaceId" = c."workspaceId" AND dv."id" = c."documentVersionId"
    JOIN "Document" d
      ON d."workspaceId" = dv."workspaceId" AND d."id" = dv."documentId"
    JOIN "ChunkSet" cs
      ON cs."workspaceId" = c."workspaceId"
      AND cs."id" = c."chunkSetId"
      AND cs."documentVersionId" = c."documentVersionId"
      AND cs."extractionRunId" = c."extractionRunId"
    JOIN "ExtractionRun" er
      ON er."workspaceId" = c."workspaceId"
      AND er."id" = c."extractionRunId"
      AND er."documentVersionId" = c."documentVersionId"
    CROSS JOIN LATERAL (SELECT websearch_to_tsquery('simple', ${normalizedQuery}) AS q) t
    WHERE c."workspaceId" = ${input.workspaceId}
      AND c."chunkSetId" IN (${Prisma.join(chunkSetIds)})
      AND d."currentVersionId" = c."documentVersionId"
      AND dv."status" = 'READY'
      AND dv."activeChunkSetId" = c."chunkSetId"
      AND dv."activeExtractionRunId" = c."extractionRunId"
      AND cs."status" = 'READY'
      AND er."status" = 'SUCCEEDED'
      AND c."searchVector" @@ t.q
      ${pageFilter(input.filters)}
      ${blockKindFilter(input.filters)}
    ORDER BY
      ts_rank_cd(c."searchVector", t.q) DESC,
      dv."paperId" ASC,
      c."pageNumber" ASC,
      c."ord" ASC,
      c."id" ASC
    LIMIT ${depth}
  `;

  return db.$transaction(
    async (tx) => {
      // Bound the statement itself so a pathological FTS plan cannot outlive
      // the request budget. The value is a server constant, not user input.
      await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
      const rows = await tx.$queryRaw<LexicalCandidate[]>(query);
      return rows.map((row) => ({
        chunkId: row.chunkId,
        score: typeof row.score === "number" && Number.isFinite(row.score) ? row.score : 0
      }));
    },
    { maxWait: 1_000, timeout: timeoutMs + 1_000 }
  );
}
