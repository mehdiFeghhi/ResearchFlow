/**
 * M9-B.1 — lexical channel behaviour on natural-language questions.
 *
 * The canonical lexical channel uses `websearch_to_tsquery`, which ANDs the
 * normalized question terms. This probe measures what that means in practice,
 * without Qdrant or an embedding service: it calls `searchLexical` with the
 * exact dataset question and reports how often the channel returns anything and
 * how often it finds the gold chunk.
 *
 *   M9B1_EVAL_DATABASE_URL=… node …/tsx --tsconfig apps/web/tsconfig.json \
 *     apps/web/eval/m9b1/lexical-natural.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { searchLexical } from "../../lib/retrieval-v2/lexical";

const databaseUrl = process.env.M9B1_EVAL_DATABASE_URL ?? "";
if (!/test|eval/i.test(databaseUrl)) {
  throw new Error("M9B1_EVAL_DATABASE_URL must point at a disposable test/eval database.");
}
const limit = 8;
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

type Dataset = {
  version: string;
  cases: Array<{
    id: string;
    category: string;
    language: string;
    question: string;
    goldChunkKeys: string[];
    expectedOutcome: string;
  }>;
};

const dataset = JSON.parse(
  readFileSync(fileURLToPath(new URL("./dataset.json", import.meta.url)), "utf8")
) as Dataset;

async function main() {
  const workspace = await prisma.workspace.findFirstOrThrow({
    where: { name: { startsWith: "M9-B.1 eval" } },
    orderBy: { createdAt: "desc" }
  });
  const chunks = await prisma.documentChunk.findMany({
    where: { workspaceId: workspace.id },
    select: { id: true, chunkKey: true }
  });
  const keyById = new Map(chunks.map((chunk) => [chunk.id, chunk.chunkKey]));
  const rows: Array<{
    id: string;
    category: string;
    language: string;
    returned: number;
    hits: number;
    recall: number;
  }> = [];
  for (const caseSpec of dataset.cases) {
    if (caseSpec.expectedOutcome !== "answer") continue;
    const candidates = await searchLexical(
      {
        workspaceId: workspace.id,
        paperIds: (await prisma.workspacePaper.findMany({
          where: { workspaceId: workspace.id, state: "visible" },
          select: { paperId: true }
        })).map((row) => row.paperId),
        query: caseSpec.question,
        depth: 50,
        timeoutMs: 10_000
      },
      prisma
    );
    const keys = candidates
      .map((candidate) => keyById.get(candidate.chunkId))
      .filter((key): key is string => Boolean(key));
    const gold = new Set(caseSpec.goldChunkKeys);
    const hits = keys.filter((key) => gold.has(key));
    rows.push({
      id: caseSpec.id,
      category: caseSpec.category,
      language: caseSpec.language,
      returned: keys.length,
      hits: hits.length,
      recall: hits.length / gold.size
    });
  }
  const aggregate = (filter: (row: (typeof rows)[number]) => boolean) => {
    const subset = rows.filter(filter);
    const withResults = subset.filter((row) => row.returned > 0).length;
    const recall = subset.length
      ? subset.reduce((sum, row) => sum + row.recall, 0) / subset.length
      : 0;
    return { cases: subset.length, casesWithAnyResult: withResults, meanRecall: recall };
  };
  const report = {
    version: dataset.version,
    generatedAt: new Date().toISOString(),
    queryMode: "natural-language question, unchanged",
    lexicalSemantics: "websearch_to_tsquery AND of normalized terms",
    limit,
    overall: aggregate(() => true),
    byCategory: Object.fromEntries(
      [...new Set(rows.map((row) => row.category))].map((category) => [
        category,
        aggregate((row) => row.category === category)
      ])
    ),
    byLanguage: Object.fromEntries(
      [...new Set(rows.map((row) => row.language))].map((language) => [
        language,
        aggregate((row) => row.language === language)
      ])
    ),
    cases: rows
  };
  const output = process.env.M9B1_LEXICAL_OUT;
  if (output) writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
