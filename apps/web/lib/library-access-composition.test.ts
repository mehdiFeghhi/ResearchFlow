import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

async function source(relativePath: string): Promise<string> {
  return readFile(resolve(webRoot, relativePath), "utf8");
}

/**
 * L1a-04 path guard. Behavioural proof lives in
 * library-access-composition.db.test.ts; this test fails if a known paper
 * surface loses its resolver composition.
 */
describe("L1a-04 access composition path coverage", () => {
  it("composes the central paper predicate for saved papers", async () => {
    const sql = await source("lib/paper-access.ts");
    expect(sql).toContain("canReadLibraryResourceForPaper");
    expect(sql).toContain("workspacePaper");
  });

  it("composes direct Paper content routes", async () => {
    const files = [
      "app/api/papers/[paperId]/file/route.ts",
      "app/api/papers/[paperId]/proxy-pdf/route.ts",
      "app/api/papers/[paperId]/arxiv-pdf/route.ts",
      "app/api/papers/[paperId]/save/route.ts",
      "app/api/papers/[paperId]/download/route.ts"
    ];
    for (const file of files) {
      expect(await source(file), file).toMatch(/canAccessPaperForUser|canMutatePaperForUser/);
    }
    // L1a-07 moved the archive mutation to the lifecycle service, which
    // re-resolves the resource before changing state.
    const remove = await source("app/api/papers/[paperId]/remove/route.ts");
    expect(remove).toContain("archiveLibraryResourceForPaper");
  });

  it("composes annotation, comment, label, reading-state, chat and analysis routes", async () => {
    const files = [
      "app/api/papers/[paperId]/annotations/route.ts",
      "app/api/papers/[paperId]/annotations/[annotationId]/route.ts",
      "app/api/papers/[paperId]/annotations/[annotationId]/area-image/route.ts",
      "app/api/papers/[paperId]/comments/route.ts",
      "app/api/papers/[paperId]/comments/[commentId]/route.ts",
      "app/api/papers/[paperId]/labels/route.ts",
      "app/api/papers/[paperId]/reading-state/route.ts",
      "app/api/papers/[paperId]/chat/route.ts",
      "app/api/papers/[paperId]/analyze/route.ts"
    ];
    for (const file of files) {
      const sql = await source(file);
      expect(sql, file).toMatch(/libraryResourceReadScopeWhere|canAccessPaperForUser|canMutatePaperForUser/);
    }
  });

  it("filters Library, Paper, Topic, Project, Report, Researcher, Task and Today list surfaces", async () => {
    const files = [
      "app/(dashboard)/library/page.tsx",
      "app/(dashboard)/papers/[paperId]/page.tsx",
      "app/(dashboard)/topics/page.tsx",
      "app/w/[workspaceId]/projects/page.tsx",
      "app/(dashboard)/reports/page.tsx",
      "app/(dashboard)/researchers/page.tsx",
      "app/(dashboard)/tasks/page.tsx",
      "app/(dashboard)/today/page.tsx",
      "app/(dashboard)/conferences/catalog-list.tsx"
    ];
    for (const file of files) {
      const sql = await source(file);
      expect(sql, file).toMatch(/libraryResourceReadScopeWhere|listReadableLibraryPaperIds|canAccessPaperForUser|viewerId/);
    }
  });

  it("filters project counts, project paper refs and retrieval candidates", async () => {
    const project = await source("lib/projects.ts");
    const retrieval = await source("lib/retrieval.ts");
    expect(project).toContain("libraryResourceReadScopeWhere");
    expect(retrieval).toContain("canAccessPaperForUser");
    expect(retrieval).toContain("libraryResourceReadScopeWhere");
  });

  it("filters contribution history, activities, reports and task anchors", async () => {
    const contributions = await source("lib/contributions.ts");
    const activities = await source("app/api/activities/route.ts");
    const reports = await source("lib/research-outputs.ts");
    const tasks = await source("lib/research-tasks.ts");
    const discussions = await source("lib/discussions.ts");
    expect(contributions).toContain("listReadableLibraryPaperIds");
    expect(activities).toContain("listReadableLibraryPaperIds");
    expect(reports).toContain("libraryResourceReadScopeWhere");
    expect(tasks).toContain("libraryResourceReadScopeWhere");
    expect(discussions).toContain("libraryResourceReadScopeWhere");
    const taskApi = await source("app/api/tasks/route.ts");
    const taskDetail = await source("app/api/tasks/[taskId]/route.ts");
    expect(taskApi).toContain("serializeTaskForViewer");
    expect(taskDetail).toContain("serializeTaskForViewer");
  });

  it("filters File and Topic association routes", async () => {
    const files = [
      "app/api/w/[workspaceId]/files/route.ts",
      "app/api/w/[workspaceId]/files/[fileId]/route.ts",
      "app/api/w/[workspaceId]/papers/[paperId]/project/route.ts",
      "app/api/w/[workspaceId]/papers/[paperId]/topics/route.ts",
      "app/api/w/[workspaceId]/papers/[paperId]/topics/[topicId]/route.ts",
      "app/api/w/[workspaceId]/topics/[topicId]/papers/route.ts",
      "app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.ts"
    ];
    for (const file of files) {
      const sql = await source(file);
      expect(sql, file).toMatch(/canAccessPaperForUser|canMutatePaperForUser|libraryResourceReadScopeWhere|listReadableLibraryPaperIds|viewerId/);
    }
  });

  it("does not leave production callers on the old un-scoped canAccessPaper", async () => {
    const paperAccess = await source("lib/paper-access.ts");
    expect(paperAccess).not.toMatch(/export async function canAccessPaper\(/);
    const files = [
      "app/api/papers/[paperId]/file/route.ts",
      "app/api/papers/[paperId]/save/route.ts",
      "app/(dashboard)/papers/[paperId]/page.tsx",
      "lib/retrieval.ts"
    ];
    for (const file of files) {
      expect(await source(file), file).not.toContain("canAccessPaper(");
    }
  });
});
