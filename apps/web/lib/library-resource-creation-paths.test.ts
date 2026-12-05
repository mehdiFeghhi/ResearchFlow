import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * L1a-02 path guard: every production WorkspacePaper creation/state-transition
 * route must call the shared LibraryResource synchronization helper inside the
 * same transaction. Behavioural proof lives in
 * packages/db/tests/library-resource-backfill.db.test.ts.
 */
const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

async function source(relativePath: string): Promise<string> {
  return readFile(resolve(webRoot, relativePath), "utf8");
}

describe("LibraryResource creation/state path coverage", () => {
  it("synchronizes the upload creation path inside its transaction", async () => {
    const sql = await source("app/api/papers/route.ts");
    expect(sql).toContain("@paper-viewer/db/library-resources");
    expect(sql).toContain("@/lib/paper-publication");
    expect(sql).toContain("publishPaperOnce");
    // Global Paper creation belongs to the shared identity service, not the route.
    expect(sql).not.toContain("tx.paper.create");
    expect(sql).toContain("ensureLibraryResourceForWorkspacePaper(tx");
    expect(sql.indexOf("ensureLibraryResourceForWorkspacePaper(tx")).toBeGreaterThan(
      sql.indexOf("tx.workspacePaper.create")
    );
  });

  it("synchronizes the ingest upsert path inside its transaction", async () => {
    const sql = await source("app/api/papers/ingest/route.ts");
    expect(sql).toContain("@paper-viewer/db/library-resources");
    expect(sql).toContain("@/lib/paper-publication");
    expect(sql).toContain("withPaperForWorkspace");
    expect(sql).not.toContain("prisma.paper.create");
    expect(sql).toContain("tx.workspacePaper.upsert");
    expect(sql.indexOf("ensureLibraryResourceForWorkspacePaper(tx")).toBeGreaterThan(
      sql.indexOf("tx.workspacePaper.upsert")
    );
  });

  it("synchronizes save creation and refuses to revive an archived resource", async () => {
    const sql = await source("app/api/papers/[paperId]/save/route.ts");
    expect(sql).toContain("@paper-viewer/db/library-resources");
    expect(sql).toContain("ensureLibraryResourceForWorkspacePaper(tx");
    expect(sql).toContain("ARCHIVED_RESOURCE");
    expect(sql).not.toContain("syncLibraryResourceState(tx");
    expect(sql.match(/\$transaction/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("delegates the archive transition to the audited lifecycle service", async () => {
    const sql = await source("app/api/papers/[paperId]/remove/route.ts");
    expect(sql).toContain("archiveLibraryResourceForPaper");
    expect(sql).toContain("libraryManagementErrorResponse");
    expect(sql).toContain("confirm: true");
  });
});
