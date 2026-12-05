import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * P3-T01 static guards.
 *
 * The behavioural proof runs against disposable PostgreSQL databases in
 * `annotation-visibility.db.test.ts` and `annotation-visibility-upgrade.test.ts`.
 * This test fails fast if the schema/migration loses the approved T01 shape,
 * or if any application read path starts consulting the new columns before
 * P3-T02 deliberately implements enforcement.
 */
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const schemaPath = resolve(here, "../prisma/schema.prisma");
const migrationPath = resolve(
  here,
  "../prisma/migrations/20261126120000_annotation_visibility/migration.sql"
);

async function source(path: string): Promise<string> {
  return readFile(path, "utf8");
}

function annotationBlock(schema: string): string {
  const match = schema.match(/model Annotation \{[\s\S]*?\n\}/);
  if (!match) {
    throw new Error("Annotation model not found");
  }
  return match[0];
}

/**
 * Test fixtures may create or count Annotation/Comment rows directly to arrange
 * a scenario; they are not production access paths. The visibility guard scans
 * production sources only, so `*.test.ts`, `*.db.test.ts`, `*.spec.ts` and
 * files under a tests/test directory are excluded. Production enforcement is
 * unchanged: the same unguarded Prisma call in a non-test source is still
 * reported below.
 */
function isTestSourceFile(path: string): boolean {
  const normalized = path.split("\\").join("/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  return (
    /\.(test|spec)\.[cm]?[tj]sx?$/.test(base) ||
    /(^|\/)(__tests__|tests?)\//.test(normalized)
  );
}

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(path)));
    } else if (
      [".ts", ".tsx"].includes(extname(entry.name)) &&
      !isTestSourceFile(path)
    ) {
      files.push(path);
    }
  }
  return files;
}

describe("P3-T01 visibility schema", () => {
  it("defines the approved Visibility enum", async () => {
    const schema = await source(schemaPath);
    expect(schema).toMatch(/enum Visibility \{[\s\S]*PERSONAL[\s\S]*WORKSPACE[\s\S]*\}/);
  });

  it("adds visibility with a WORKSPACE default and nullable sharedAt", async () => {
    const model = annotationBlock(await source(schemaPath));
    expect(model).toMatch(/visibility\s+Visibility\s+@default\(WORKSPACE\)/);
    expect(model).toMatch(/sharedAt\s+DateTime\?/);
  });

  it("adds the two approved visibility indexes", async () => {
    const model = annotationBlock(await source(schemaPath));
    expect(model).toMatch(/@@index\(\[workspaceId, visibility, authorId\]\)/);
    expect(model).toMatch(/@@index\(\[workspaceId, paperId, visibility\]\)/);
  });

  it("does not introduce any out-of-scope field in Annotation", async () => {
    const model = annotationBlock(await source(schemaPath));
    expect(model).not.toMatch(/sharedById/);
    expect(model).not.toMatch(/authorNameSnapshot/);
    expect(model).not.toMatch(/archivedAt/);
    expect(model).not.toMatch(/archivedById/);
  });
});

describe("P3-T01 visibility migration", () => {
  it("creates the enum, both columns and both indexes", async () => {
    const sql = await source(migrationPath);
    expect(sql).toMatch(/CREATE TYPE "Visibility" AS ENUM \('PERSONAL', 'WORKSPACE'\)/);
    expect(sql).toMatch(
      /ADD COLUMN "visibility" "Visibility" NOT NULL DEFAULT 'WORKSPACE'/
    );
    expect(sql).toMatch(/ADD COLUMN "sharedAt" TIMESTAMP\(3\)/);
    expect(sql).toMatch(
      /CREATE INDEX "Annotation_workspaceId_visibility_authorId_idx"[\s\S]*"workspaceId", "visibility", "authorId"/
    );
    expect(sql).toMatch(
      /CREATE INDEX "Annotation_workspaceId_paperId_visibility_idx"[\s\S]*"workspaceId", "paperId", "visibility"/
    );
  });

  it("is additive and does not rewrite or remove data", async () => {
    const sql = await source(migrationPath);
    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\b/i);
    expect(sql).not.toMatch(/UPDATE "Annotation"/);
  });

  it("does not add out-of-scope attribution, archive or entity fields", async () => {
    const sql = await source(migrationPath);
    const statements = sql.replace(/--.*$/gm, "");
    expect(statements).not.toMatch(/sharedById/);
    expect(statements).not.toMatch(/authorNameSnapshot/);
    expect(statements).not.toMatch(/actorNameSnapshot/);
    expect(statements).not.toMatch(/archivedAt/);
    expect(statements).not.toMatch(/CREATE TABLE/);
    expect(statements).not.toMatch(/KnowledgeNode/);
    expect(statements).not.toMatch(/Note|Finding/);
  });
});

/**
 * P3-T02-R1 — static visibility enforcement guard.
 *
 * The previous guard only matched `export async function GET` / `page.tsx`
 * files and accepted the helper *name* anywhere in the file. That allowed five
 * realistic bypasses (audit F-04): a helper mentioned in a comment, raw SQL,
 * arrow-function GETs, repository modules under `lib`/`db/src`, and Server
 * Components not named `page.tsx`. It also ignored write handlers, which is
 * exactly where F-01–F-03 lived.
 *
 * The replacement analyzes comment-stripped source instead of file names. Any
 * file that reads Annotation/Comment — through a Prisma model method, a raw SQL
 * query, a filtered relation count, or a direct-id lookup inside a write
 * handler — must call a central predicate *inside each read call*, not merely
 * mention it. The P3-T01 schema/migration assertions above are untouched.
 */

type CodeState = "code" | "line" | "block" | "single" | "double" | "template";

/** Removes // and /*…*\/ comments while preserving string/template contents. */
function stripComments(code: string): string {
  let out = "";
  let state: CodeState = "code";
  let i = 0;
  while (i < code.length) {
    const ch = code[i]!;
    const next = code[i + 1];
    switch (state) {
      case "code": {
        if (ch === "/" && next === "/") {
          out += "  ";
          state = "line";
          i += 2;
        } else if (ch === "/" && next === "*") {
          out += "  ";
          state = "block";
          i += 2;
        } else if (ch === "'" || ch === '"' || ch === "`") {
          out += ch;
          state = ch === "'" ? "single" : ch === '"' ? "double" : "template";
          i += 1;
        } else {
          out += ch;
          i += 1;
        }
        break;
      }
      case "line": {
        if (ch === "\n") {
          out += "\n";
          state = "code";
        }
        i += 1;
        break;
      }
      case "block": {
        if (ch === "*" && next === "/") {
          out += "  ";
          state = "code";
          i += 2;
        } else {
          out += ch === "\n" ? "\n" : " ";
          i += 1;
        }
        break;
      }
      default: {
        const quote = state === "single" ? "'" : state === "double" ? '"' : "`";
        if (ch === "\\") {
          out += ch + (next ?? "");
          i += 2;
        } else {
          out += ch;
          if (ch === quote) state = "code";
          i += 1;
        }
        break;
      }
    }
  }
  return out;
}

/** The parenthesized argument span of a call, ignoring quoted parentheses. */
function argumentSpan(code: string, openParen: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openParen; i < code.length; i += 1) {
    const ch = code[i]!;
    if (quote) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return code.slice(openParen, i + 1);
    }
  }
  return code.slice(openParen);
}

/** String/template literal passed to a raw-SQL call, including generics. */
function literalAfter(code: string, index: number): string | null {
  let i = index;
  while (/\s/.test(code[i] ?? "")) i += 1;
  if (code[i] === "<") {
    let depth = 0;
    while (i < code.length) {
      if (code[i] === "<") depth += 1;
      else if (code[i] === ">") {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
      i += 1;
    }
    while (/\s/.test(code[i] ?? "")) i += 1;
  }
  const quote = code[i];
  if (quote !== "`" && quote !== "'" && quote !== '"') return null;
  i += 1;
  let literal = "";
  while (i < code.length) {
    const ch = code[i]!;
    if (ch === "\\") {
      literal += ch + (code[i + 1] ?? "");
      i += 2;
      continue;
    }
    if (ch === quote) return literal;
    literal += ch;
    i += 1;
  }
  return literal;
}

const MODEL_READ =
  /\b(?:prisma|db|tx)\.(annotation|comment)\.(findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|count|aggregate|groupBy)\s*\(/g;
const RAW_SQL = /\$(?:queryRaw|executeRaw)(?:Unsafe)?\b/g;
const CENTRAL_HELPER_CALL = /\bvisible(?:Annotation|Comment)Where\s*\(/;
const ANNOTATION_LINK_COUNT = /\bannotationLinks\s*:\s*\{/;

type ReadAnalysis = {
  reads: boolean;
  guarded: boolean;
  unguardedCalls: number;
  reasons: string[];
};

function analyzeContributionReads(code: string): ReadAnalysis {
  const reasons: string[] = [];
  const unguarded: string[] = [];

  for (const match of code.matchAll(MODEL_READ)) {
    const open = match.index! + match[0].length - 1;
    const span = argumentSpan(code, open);
    reasons.push(`model read: ${match[0].trim()}`);
    if (!CENTRAL_HELPER_CALL.test(span)) unguarded.push(span);
  }
  for (const match of code.matchAll(RAW_SQL)) {
    const literal = literalAfter(code, match.index! + match[0].length);
    if (literal && /\b(?:Annotation|Comment)\b/.test(literal)) {
      reasons.push("raw SQL read of Annotation/Comment");
    }
  }
  if (ANNOTATION_LINK_COUNT.test(code)) {
    reasons.push("filtered annotationLinks count");
  }

  const helperCalledSomewhere = CENTRAL_HELPER_CALL.test(code);
  return {
    reads: reasons.length > 0,
    guarded: helperCalledSomewhere && unguarded.length === 0,
    unguardedCalls: unguarded.length,
    reasons
  };
}

describe("P3-T02 visibility enforcement guard", () => {
  it("documents the view cookie as a UI-only lens", async () => {
    const text = await source(resolve(repoRoot, "apps/web/lib/view-mode.ts"));
    expect(text).toMatch(/UI-only lens/);
    expect(text).toMatch(/never reveal content/);
  });

  it("requires a central helper call in every annotation/comment read, including write handlers", async () => {
    const roots = [
      resolve(repoRoot, "apps/web/app"),
      resolve(repoRoot, "apps/web/lib"),
      resolve(repoRoot, "apps/web/components"),
      resolve(repoRoot, "packages/db/src")
    ];
    const files = (await Promise.all(roots.map(listSourceFiles))).flat();
    expect(files.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    let readFiles = 0;
    for (const file of files) {
      const analysis = analyzeContributionReads(stripComments(await source(file)));
      if (analysis.reads) {
        readFiles += 1;
        if (!analysis.guarded) offenders.push(file);
      }
    }
    expect(readFiles).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("excludes test fixtures from the production-source scan", async () => {
    const files = await listSourceFiles(resolve(repoRoot, "apps/web/lib"));
    expect(files.some((file) => file.endsWith(".test.ts"))).toBe(false);
    expect(files.some((file) => file.endsWith(".test.tsx"))).toBe(false);
    expect(files.some((file) => file.endsWith(".db.test.ts"))).toBe(false);
    expect(files.some((file) => file.endsWith("/paper-identity.ts"))).toBe(true);

    expect(isTestSourceFile("/repo/apps/web/lib/library-resource-removal.db.test.ts")).toBe(true);
    expect(isTestSourceFile("/repo/apps/web/components/library-remove-button.test.tsx")).toBe(true);
    expect(isTestSourceFile("/repo/apps/web/lib/paper-identity.ts")).toBe(false);
  });

  it("still detects unguarded production Prisma access", () => {
    const analysis = analyzeContributionReads(
      "export async function GET() { return prisma.annotation.findMany({ where: {} }); }"
    );
    expect(analysis.reads).toBe(true);
    expect(analysis.guarded).toBe(false);
    expect(analysis.unguardedCalls).toBeGreaterThan(0);
  });

  it("detects representative bypass fixtures instead of trusting helper names", () => {
    const bypasses = [
      {
        name: "helper name only in a comment",
        code: '// visibleAnnotationWhere(user.id) is applied below\nexport async function GET() { return prisma.annotation.findMany({ where: {} }); }'
      },
      {
        name: "raw SQL read of the Annotation table",
        code: 'export async function GET() { return prisma.$queryRaw`SELECT * FROM "Annotation" WHERE "workspaceId" = ${workspaceId}`; }'
      },
      {
        name: "arrow-function GET handler",
        code: "export const GET = async () => prisma.comment.findMany({ where: {} });"
      },
      {
        name: "repository module under lib",
        code: "export async function loadAnnotations() { return prisma.annotation.findMany({ where: {} }); }"
      },
      {
        name: "Server Component not named page.tsx",
        code: "export default async function CommentList() { return (await prisma.comment.findMany({ where: {} })).map((c) => c.body); }"
      },
      {
        name: "direct-id lookup inside a PATCH handler",
        code: "export async function PATCH() { return prisma.comment.findUnique({ where: { id } }); }"
      },
      {
        name: "count/aggregate derived metadata",
        code: "export async function GET() { return prisma.annotation.count({ where: {} }); }"
      },
      {
        name: "helper called outside the read call does not guard it",
        code: "const guard = visibleAnnotationWhere(user.id);\nexport async function GET() { return prisma.annotation.findMany({ where: {} }); }"
      }
    ];

    for (const fixture of bypasses) {
      const analysis = analyzeContributionReads(stripComments(fixture.code));
      expect(analysis.reads, `${fixture.name}: read must be detected`).toBe(true);
      expect(analysis.guarded, `${fixture.name}: must be reported as unguarded`).toBe(false);
    }

    const legitimate = [
      "export async function GET() { return prisma.annotation.findMany({ where: { ...visibleAnnotationWhere(user.id) } }); }",
      "export async function PATCH() { return prisma.comment.findFirst({ where: { id, ...visibleCommentWhere(user.id) } }); }"
    ];
    for (const code of legitimate) {
      const analysis = analyzeContributionReads(stripComments(code));
      expect(analysis.reads).toBe(true);
      expect(analysis.guarded).toBe(true);
    }
  });
});
