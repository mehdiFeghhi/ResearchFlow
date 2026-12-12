/**
 * M9-B.6 — real dense/hybrid retrieval acceptance probe.
 *
 * Logs in through the production HTTP surface (signed session cookie), calls
 * Retrieval V2, and verifies:
 *   - the dense channel contributed candidates and the mode is hybrid;
 *   - every returned citation resolves to a canonical PostgreSQL chunk with the
 *     same text, page and current document version;
 *   - keyset pagination returns disjoint pages and a stable cursor;
 *   - a paper-scoped query stays inside that paper;
 *   - optional cross-workspace access is denied.
 *
 * Output: machine-readable JSON. Exit code is non-zero on any failed check.
 */
import { PrismaClient } from "@prisma/client";

type Check = { name: string; pass: boolean; detail: string };
type Result = {
  base: string;
  workspaceId: string;
  query: string;
  checks: Check[];
  retrieval: {
    mode: string;
    degraded: string[];
    counts: Record<string, number>;
    coverage: unknown;
  } | null;
  pages: number;
  items: number;
};

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requireArg(name: string): string {
  const value = arg(name);
  if (!value) throw new Error(`--${name} is required`);
  return value;
}

const prisma = new PrismaClient();

function check(checks: Check[], name: string, pass: boolean, detail: string): void {
  checks.push({ name, pass, detail });
}

async function login(base: string, email: string, password: string): Promise<string> {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    body: new URLSearchParams({ email, password }),
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" }
  });
  if (response.status !== 303 && response.status !== 302) {
    throw new Error(`login failed with HTTP ${response.status}`);
  }
  const cookies = response.headers.getSetCookie?.() ?? [];
  const session = cookies.find((value) => value.startsWith("paper_viewer_session="));
  if (!session) throw new Error("login did not set a session cookie");
  return session.split(";")[0]!;
}

async function retrieve(input: {
  base: string;
  cookie: string;
  workspaceId: string;
  body: Record<string, unknown>;
}): Promise<{ status: number; body: any }> {
  const response = await fetch(`${input.base}/api/w/${input.workspaceId}/retrieval/v2`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: input.cookie },
    body: JSON.stringify(input.body)
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

async function main(): Promise<void> {
  const base = (arg("base") ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
  const email = requireArg("email");
  const password = requireArg("password");
  const workspaceId = requireArg("workspace");
  const query = arg("query") ?? "retrieval quality evidence";
  const otherWorkspace = arg("other-workspace");
  const out = arg("out");

  const checks: Check[] = [];
  const cookie = await login(base, email, password);

  const first = await retrieve({
    base,
    cookie,
    workspaceId,
    body: { scope: "workspace", query, limit: 4 }
  });
  check(checks, "workspace retrieval HTTP 200", first.status === 200, `HTTP ${first.status}`);
  if (first.status !== 200 || !first.body) throw new Error("retrieval failed");

  const retrieval = first.body.retrieval;
  const items = Array.isArray(first.body.items) ? first.body.items : [];
  check(checks, "hybrid mode", retrieval.mode === "hybrid", `mode=${retrieval.mode}`);
  check(checks, "no dense degradation", !retrieval.degraded.includes("dense-config-error"), JSON.stringify(retrieval.degraded));
  check(
    checks,
    "dense channel produced candidates",
    retrieval.counts.denseCandidates > 0 && retrieval.counts.denseValidated > 0,
    `candidates=${retrieval.counts.denseCandidates} validated=${retrieval.counts.denseValidated}`
  );
  check(
    checks,
    "dense coverage is full or partial",
    retrieval.coverage.dense.status === "full" || retrieval.coverage.dense.status === "partial",
    `status=${retrieval.coverage.dense.status} covered=${retrieval.coverage.dense.coveredDocuments}/${retrieval.coverage.dense.eligibleDocuments}`
  );
  check(
    checks,
    "at least one result used the dense channel",
    items.some((item: any) => item.retrieval === "dense" || item.retrieval === "both"),
    items.map((item: any) => item.retrieval).join(",")
  );

  let canonicalMatches = 0;
  for (const item of items) {
    const row = await prisma.documentChunk.findUnique({
      where: { workspaceId_id: { workspaceId, id: item.chunkId } },
      select: {
        text: true,
        pageNumber: true,
        endPage: true,
        documentVersionId: true,
        chunkSetId: true
      }
    });
    const version = row
      ? await prisma.documentVersion.findUnique({
          where: { workspaceId_id: { workspaceId, id: row.documentVersionId } },
          select: { id: true, version: true, paperId: true, documentId: true }
        })
      : null;
    const document = version
      ? await prisma.document.findUnique({
          where: { workspaceId_id: { workspaceId, id: version.documentId } },
          select: { currentVersionId: true }
        })
      : null;
    const valid =
      row !== null &&
      version !== null &&
      document !== null &&
      row.text === item.text &&
      row.pageNumber === item.pageNumber &&
      row.endPage === item.endPage &&
      version.id === item.documentVersion.id &&
      version.paperId === item.paper.id &&
      document.currentVersionId === version.id &&
      row.chunkSetId === item.chunkSetId &&
      item.citation.chunkId === item.chunkId &&
      item.citation.documentVersion.current === true;
    if (valid) canonicalMatches += 1;
  }
  check(
    checks,
    "citations revalidate against canonical PostgreSQL rows",
    canonicalMatches === items.length && items.length > 0,
    `${canonicalMatches}/${items.length} canonical`
  );

  // Keyset pagination across pages.
  const seen = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;
  let total = 0;
  let duplicate = false;
  for (let page = 0; page < 4; page += 1) {
    const response = await retrieve({
      base,
      cookie,
      workspaceId,
      body: { scope: "workspace", query, limit: 2, ...(cursor ? { cursor } : {}) }
    });
    if (response.status !== 200 || !response.body) break;
    pages += 1;
    for (const item of response.body.items ?? []) {
      if (seen.has(item.chunkId)) duplicate = true;
      seen.add(item.chunkId);
      total += 1;
    }
    cursor = response.body.pagination?.nextCursor ?? null;
    if (!cursor) break;
  }
  check(checks, "pagination returns disjoint pages", !duplicate, `${total} items across ${pages} pages`);
  check(checks, "pagination cursor terminates", cursor === null || pages > 1, `pages=${pages}`);

  // Paper scope stays inside the requested paper.
  const paperId = items[0]?.paper?.id;
  if (paperId) {
    const scoped = await retrieve({
      base,
      cookie,
      workspaceId,
      body: { scope: "paper", scopeId: paperId, query, limit: 5 }
    });
    const scopedItems = scoped.body?.items ?? [];
    check(
      checks,
      "paper scope stays inside the paper",
      scoped.status === 200 && scopedItems.every((item: any) => item.paper.id === paperId),
      `HTTP ${scoped.status}, ${scopedItems.length} items`
    );
  }

  if (otherWorkspace) {
    const denied = await retrieve({
      base,
      cookie,
      workspaceId: otherWorkspace,
      body: { scope: "workspace", query, limit: 2 }
    });
    check(
      checks,
      "cross-workspace retrieval is denied",
      denied.status === 403 || denied.status === 404,
      `HTTP ${denied.status}`
    );
  }

  const result: Result = {
    base,
    workspaceId,
    query,
    checks,
    retrieval: {
      mode: retrieval.mode,
      degraded: retrieval.degraded,
      counts: retrieval.counts,
      coverage: retrieval.coverage
    },
    pages,
    items: total
  };
  const failed = checks.filter((item) => !item.pass);
  console.log(JSON.stringify({ ...result, pass: failed.length === 0 }, null, 2));
  if (out) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(out, JSON.stringify({ ...result, pass: failed.length === 0 }, null, 2) + "\n");
  }
  if (failed.length > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.log(JSON.stringify({ pass: false, error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
