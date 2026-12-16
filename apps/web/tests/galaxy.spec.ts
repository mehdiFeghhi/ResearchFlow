import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * Literature Discovery Galaxy end-to-end scenarios.
 *
 * Fixtures are seeded in the real database with real PostgreSQL foreign keys.
 * External providers are expected to be disabled in the E2E server environment
 * (GALAXY_OPENALEX_ENABLED=false, GALAXY_CROSSREF_ENABLED=false,
 * GALAXY_ARXIV_ENABLED=false) so the suite exercises the self-hosted internal
 * Library path and graceful provider-unavailable handling deterministically.
 */
const password = "galaxy-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `galaxy-e2e-${run}@example.test`;
const screenshotDir = path.resolve(process.cwd(), "../../docs/reports/galaxy-visual-qa");

let userId: string;
let workspaceId: string;
let journeyId: string;
let journeyPathId: string;
let paperA: { paperId: string; resourceId: string; title: string };
let paperB: { paperId: string; resourceId: string; title: string };
let paperC: { paperId: string; resourceId: string; title: string };
let paperD: { paperId: string; resourceId: string; title: string };
let layoutBefore: { x: number; z: number };

async function seedPaper(
  label: string,
  input: {
    title: string;
    authors: string[];
    abstract: string;
    venue: string;
    year: number;
    citationCount: number;
    doi: string;
  }
): Promise<{ paperId: string; resourceId: string; title: string }> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      authors: input.authors,
      abstract: input.abstract,
      source: "galaxy-e2e",
      sourceId: `${run}-${label}`,
      doi: input.doi,
      venue: input.venue,
      citationCount: input.citationCount,
      citationCountSource: "openalex",
      publishedAt: new Date(Date.UTC(input.year, 0, 15))
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, importedById: userId }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: input.title,
      description: input.abstract,
      ownerId: userId,
      ownerNameSnapshot: "Galaxy Owner",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
  return { paperId: paper.id, resourceId: resource.id, title: input.title };
}

async function seedCitation(sourcePaperId: string, targetPaperId: string) {
  await prisma.paperRelationship.create({
    data: {
      sourcePaperId,
      targetPaperId,
      type: "CITES",
      score: null,
      sourceProvider: "openalex",
      derivationMethod: "provider_references",
      evidence: { provider: "openalex", relation: "references", fixture: run }
    }
  });
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      name: "Galaxy Researcher",
      passwordHash: hash,
      memberships: {
        create: {
          role: "owner",
          workspace: { create: { name: `Galaxy E2E ${run}` } }
        }
      }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;

  paperA = await seedPaper("a", {
    title: `Galaxy Focal Paper ${run}`,
    authors: ["Ada Lovelace", "Grace Hopper"],
    abstract:
      "Graph retrieval systems combine dense vectors with scholarly citation exploration for literature discovery.",
    venue: "NeurIPS 2024",
    year: 2024,
    citationCount: 42,
    doi: `10.5555/galaxy-a-${run}`
  });
  paperB = await seedPaper("b", {
    title: `Galaxy Reference Paper ${run}`,
    authors: ["Ada Lovelace"],
    abstract:
      "Dense vectors and graph retrieval approaches support scholarly citation exploration and discovery.",
    venue: "NeurIPS 2024",
    year: 2022,
    citationCount: 17,
    doi: `10.5555/galaxy-b-${run}`
  });
  paperC = await seedPaper("c", {
    title: `Galaxy Citing Paper ${run}`,
    authors: ["Alan Turing"],
    abstract: "A follow-up study citing the focal galaxy paper in a different venue.",
    venue: "ICML 2025",
    year: 2025,
    citationCount: 3,
    doi: `10.5555/galaxy-c-${run}`
  });
  paperD = await seedPaper("d", {
    title: `Galaxy Distant Paper ${run}`,
    authors: ["Ada Lovelace"],
    abstract: "A distant work cited by the reference paper and discovered only after expansion.",
    venue: "NeurIPS 2024",
    year: 2021,
    citationCount: 9,
    doi: `10.5555/galaxy-d-${run}`
  });
  await seedCitation(paperA.paperId, paperB.paperId);
  await seedCitation(paperC.paperId, paperA.paperId);
  await seedCitation(paperB.paperId, paperD.paperId);

  // Scenario E: same canonical paper discovered through two providers.
  await prisma.paperExternalIdentity.createMany({
    data: [
      {
        paperId: paperA.paperId,
        provider: "openalex",
        externalId: `W-galaxy-a-${run}`,
        doi: `10.5555/galaxy-a-${run}`,
        matchMethod: "new_canonical_record",
        confidence: 1,
        provenance: { provider: "OPENALEX", topics: ["Graph retrieval"], recordProvenance: "e2e.fixture" },
        normalizedTitle: paperA.title.toLowerCase(),
        publicationYear: 2024,
        firstAuthor: "lovelace"
      },
      {
        paperId: paperA.paperId,
        provider: "crossref",
        externalId: `10.5555/galaxy-a-${run}`,
        doi: `10.5555/galaxy-a-${run}`,
        matchMethod: "doi",
        confidence: 1,
        provenance: { provider: "CROSSREF", topics: ["Citation analysis"], recordProvenance: "e2e.fixture" },
        normalizedTitle: paperA.title.toLowerCase(),
        publicationYear: 2024,
        firstAuthor: "lovelace"
      }
    ]
  });

  // Keep the scenario deterministic for any server environment: external
  // providers are disabled for this workspace so the internal Library path and
  // graceful provider-unavailable handling are always exercised.
  await prisma.galaxyProviderConfig.createMany({
    data: ["openalex", "crossref", "arxiv", "semantic_scholar"].map((provider) => ({
      workspaceId,
      provider,
      enabled: false,
      updatedById: userId
    }))
  });

  const journey = await prisma.journey.create({
    data: {
      workspaceId,
      name: `Galaxy Journey ${run}`,
      createdById: userId,
      createdByNameSnapshot: "Galaxy Researcher"
    }
  });
  journeyId = journey.id;
  const pathRow = await prisma.journeyPath.create({
    data: {
      workspaceId,
      journeyId,
      ownerId: userId,
      ownerNameSnapshot: "Galaxy Researcher",
      name: "Reading Path",
      colorKey: "teal"
    }
  });
  journeyPathId = pathRow.id;
  await prisma.journeyPathNode.createMany({
    data: [
      {
        workspaceId,
        pathId: journeyPathId,
        entityType: "PAPER",
        entityId: paperA.paperId,
        status: "ACTIVE",
        position: 0
      },
      {
        workspaceId,
        pathId: journeyPathId,
        entityType: "PAPER",
        entityId: paperB.paperId,
        status: "PLANNED",
        position: 1
      }
    ]
  });
  const layout = await prisma.journeyNodeLayout.create({
    data: {
      workspaceId,
      journeyId,
      ownerKey: "shared",
      entityType: "PAPER",
      entityId: paperA.paperId,
      x: 5.5,
      z: -3.25,
      version: 1,
      updatedById: userId,
      updatedByNameSnapshot: "Galaxy Researcher"
    }
  });
  layoutBefore = { x: layout.x, z: layout.z };
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.paper
    .deleteMany({
      where: {
        id: { in: [paperA.paperId, paperB.paperId, paperC.paperId, paperD.paperId] }
      }
    })
    .catch(() => undefined);
  await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function openLibraryForPaper(page: Page, title: string): Promise<void> {
  await page.goto(`/library?q=${encodeURIComponent(title)}`);
  await expect(page.getByRole("link", { name: title, exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: title, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/papers/${paperA.paperId}\\?from=library`));
}

async function waitForGalaxy(page: Page): Promise<void> {
  const explorer = page.getByTestId("galaxy-explorer");
  await expect(explorer).toBeVisible();
  await expect
    .poll(async () => explorer.getAttribute("data-paper-id"))
    .toBeTruthy();
  await expect(page.locator('[data-testid^="galaxy-list-node-"]').first()).toBeAttached();
}

function visibleJourneyPortal(page: Page) {
  return page.locator('[data-testid="journey-galaxy-portal"]:visible').first();
}

async function openJourneyPortal(page: Page): Promise<void> {
  await page.goto(
    `/w/${workspaceId}/journey?journeyId=${journeyId}&layout=shared&entityType=PAPER&entityId=${paperA.paperId}`
  );
  await expect(page.getByTestId("journey-experience")).toBeVisible();
  const portal = visibleJourneyPortal(page);
  await expect(portal).toBeVisible();
  await expect(portal.getByTestId("galaxy-portal")).toBeVisible();
  await expect(portal.getByTestId("portal-focal-node")).toBeVisible();
}

test.describe.serial("Literature Discovery Galaxy E2E", () => {
  test("Scenario A — Library entry, portal inspection, full Galaxy, expansion and return to Library", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await openLibraryForPaper(page, paperA.title);

    const portal = page.getByTestId("galaxy-portal");
    await expect(portal).toBeVisible();
    await expect(portal).toHaveAttribute("data-paper-id", paperA.paperId);
    const neighbor = portal.getByTestId("portal-neighbor-node").first();
    await expect(neighbor).toBeVisible();
    await neighbor.hover();
    await expect(portal).toContainText(/Galaxy (Reference|Citing) Paper/);
    await neighbor.click();

    await portal.getByTestId("portal-enter").click();
    await waitForGalaxy(page);
    await expect(page.getByTestId("galaxy-explorer")).toHaveAttribute("data-paper-id", paperA.paperId);
    await expect(page.getByTestId("galaxy-explorer")).toHaveAttribute("data-origin", "library");
    await expect(page.getByTestId("galaxy-list-node-" + paperB.paperId)).toBeVisible();

    // Expand references (external providers disabled: graceful no-source notice).
    await page.getByTestId("galaxy-tab-list").click();
    await page.getByTestId("galaxy-list-node-" + paperA.paperId).click();
    await page.getByTestId("galaxy-expand-REFERENCES").click();
    await expect(page.getByTestId("galaxy-notice")).toBeVisible();

    // Select another paper and explore its neighborhood, revealing the multi-hop paper.
    await page.getByTestId("galaxy-list-node-" + paperB.paperId).click();
    await expect(page.getByTestId("galaxy-inspector-title")).toContainText(paperB.title);
    await page.getByTestId("galaxy-inspector-explore").click();
    await expect
      .poll(async () => page.getByTestId("galaxy-explorer").getAttribute("data-paper-id"))
      .toBe(paperB.paperId);
    await page.getByTestId("galaxy-tab-list").click();
    await expect(page.getByTestId("galaxy-list-node-" + paperD.paperId)).toBeVisible();
    await page.getByTestId("galaxy-list-node-" + paperD.paperId).click();
    await expect(page.getByTestId("galaxy-inspector-title")).toContainText(paperD.title);

    // Deliberate return restores the Library query context.
    await page.getByTestId("galaxy-return").click();
    await expect(page).toHaveURL(/\/library/);
    const url = new URL(page.url());
    expect(url.searchParams.get("q")).toBe(paperA.title);
    await expect(page.locator("div.divide-y > div", { hasText: paperA.title }).first()).toBeVisible();
  });

  test("Scenario B — Research Journey paper node portal and return with Journey context preserved", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await openJourneyPortal(page);

    const journeyUrlBefore = page.url();
    const portal = visibleJourneyPortal(page).getByTestId("galaxy-portal");
    await portal.getByTestId("portal-enter").click();
    await waitForGalaxy(page);
    const explorer = page.getByTestId("galaxy-explorer");
    await expect(explorer).toHaveAttribute("data-paper-id", paperA.paperId);
    await expect(explorer).toHaveAttribute("data-origin", "journey");
    await page.getByTestId("galaxy-list-node-" + paperB.paperId).click();
    await page.getByTestId("galaxy-inspector-explore").click();
    await expect
      .poll(async () => explorer.getAttribute("data-paper-id"))
      .toBe(paperB.paperId);
    await page.getByTestId("galaxy-return").click();

    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/journey\\?`));
    const url = new URL(page.url());
    expect(url.searchParams.get("journeyId")).toBe(journeyId);
    expect(url.searchParams.get("layout")).toBe("shared");
    expect(url.searchParams.get("entityType")).toBe("PAPER");
    expect(url.searchParams.get("entityId")).toBe(paperA.paperId);
    await expect(page.getByTestId("journey-experience")).toBeVisible();
    await expect(page.locator('[data-testid="node-details"]:visible').first()).toContainText(paperA.title);
    const layoutAfter = await prisma.journeyNodeLayout.findFirst({
      where: { journeyId, entityType: "PAPER", entityId: paperA.paperId, ownerKey: "shared" }
    });
    expect({ x: layoutAfter?.x, z: layoutAfter?.z }).toEqual(layoutBefore);
    expect(journeyUrlBefore).toContain(`journeyId=${journeyId}`);
  });

  test("Scenario C — same canonical paper and Galaxy implementation from Library and Journey entry points", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await openLibraryForPaper(page, paperA.title);
    const libraryPortalPaperId = await page
      .getByTestId("galaxy-portal")
      .getAttribute("data-paper-id");
    expect(libraryPortalPaperId).toBe(paperA.paperId);
    await page.getByTestId("portal-enter").click();
    await waitForGalaxy(page);
    const canonicalFromLibrary = await page.evaluate(
      async ({ ws, paperId }) => {
        const response = await fetch(
          `/api/w/${ws}/galaxy?paperId=${encodeURIComponent(paperId)}`,
          { headers: { accept: "application/json" } }
        );
        const payload = (await response.json()) as { focalPaperId: string };
        return payload.focalPaperId;
      },
      { ws: workspaceId, paperId: paperA.paperId }
    );
    expect(canonicalFromLibrary).toBe(paperA.paperId);
    await page.getByTestId("galaxy-return").click();
    await expect(page).toHaveURL(/\/library/);

    await openJourneyPortal(page);
    const journeyPortalPaperId = await visibleJourneyPortal(page)
      .getByTestId("galaxy-portal")
      .getAttribute("data-paper-id");
    expect(journeyPortalPaperId).toBe(libraryPortalPaperId);
    await visibleJourneyPortal(page).getByTestId("portal-enter").click();
    await waitForGalaxy(page);
    await expect(page.getByTestId("galaxy-explorer")).toHaveAttribute("data-paper-id", paperA.paperId);
    const canonicalFromJourney = await page.evaluate(
      async ({ ws, paperId }) => {
        const response = await fetch(
          `/api/w/${ws}/galaxy?paperId=${encodeURIComponent(paperId)}`,
          { headers: { accept: "application/json" } }
        );
        const payload = (await response.json()) as { focalPaperId: string };
        return payload.focalPaperId;
      },
      { ws: workspaceId, paperId: paperA.paperId }
    );
    expect(canonicalFromJourney).toBe(canonicalFromLibrary);
    await expect(page.getByTestId("galaxy-focal-title")).toContainText(paperA.title);
  });

  test("Scenario D — external providers unavailable: internal exploration remains functional and errors are graceful", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await page.goto(
      `/w/${workspaceId}/galaxy?paperId=${paperA.paperId}&origin=library`
    );
    await waitForGalaxy(page);
    await expect(page.getByTestId("galaxy-list-node-" + paperB.paperId)).toBeVisible();
    await expect(page.getByTestId("galaxy-list-node-" + paperC.paperId)).toBeVisible();
    // Local shared-metadata relationships are derived from real canonical metadata.
    await page.getByTestId("galaxy-tab-filters").click();
    await expect(page.getByTestId("galaxy-filter-type-SHARED_AUTHOR")).toBeVisible();

    await page.getByTestId("galaxy-tab-search").click();
    await page.getByTestId("galaxy-search-scope-scholarly").click();
    await page.getByTestId("galaxy-search-input").fill(`Galaxy Reference Paper ${run}`);
    await page.getByTestId("galaxy-search-submit").click();
    // Internal Library results remain available even when external providers are disabled.
    await expect(
      page.getByTestId(`galaxy-search-result-internal-${paperB.paperId}`)
    ).toBeVisible();

    await page.getByTestId("galaxy-tab-list").click();
    await page.getByTestId("galaxy-list-node-" + paperA.paperId).click();
    await page.getByTestId("galaxy-expand-REFERENCES").click();
    await expect(page.getByTestId("galaxy-notice")).toBeVisible();

    // Provider status drawer shows graceful disabled status with licensing info.
    await page.getByTestId("galaxy-open-sources").click();
    await expect(page.getByTestId("galaxy-drawer-sources")).toBeVisible();
    await expect(page.getByTestId("galaxy-provider-openalex")).toContainText("OpenAlex");
    await expect(page.getByTestId("galaxy-provider-openalex")).toContainText(/Disabled|Unavailable|不可用|已禁用/);
    await page.getByTestId("galaxy-drawer-close").click();
    await page.getByTestId("galaxy-return").click();
    await expect(page.getByTestId("galaxy-explorer")).toHaveCount(0);
  });

  test("Scenario E — identity resolution maps multiple provider records to one canonical Paper and preserves provenance", async ({
    page
  }) => {
    await signIn(page);
    await page.goto(
      `/w/${workspaceId}/galaxy?paperId=${paperA.paperId}&origin=library`
    );
    await waitForGalaxy(page);
    const resolved = await page.evaluate(
      async ({ ws, run }) => {
        const results = [];
        for (const [provider, externalId] of [
          ["openalex", `W-galaxy-a-${run}`],
          ["crossref", `10.5555/galaxy-a-${run}`]
        ] as const) {
          const response = await fetch(`/api/w/${ws}/galaxy/resolve`, {
            method: "POST",
            headers: { "content-type": "application/json", accept: "application/json" },
            body: JSON.stringify({ provider, externalId })
          });
          results.push({ status: response.status, body: await response.json() });
        }
        return results as Array<{ status: number; body: { paperId?: string; ok?: boolean } }>;
      },
      { ws: workspaceId, run }
    );
    expect(resolved[0]?.status).toBe(200);
    expect(resolved[1]?.status).toBe(200);
    expect(resolved[0]?.body.paperId).toBe(paperA.paperId);
    expect(resolved[1]?.body.paperId).toBe(paperA.paperId);

    const identities = await prisma.paperExternalIdentity.findMany({
      where: { externalId: { in: [`W-galaxy-a-${run}`, `10.5555/galaxy-a-${run}`] } }
    });
    expect(identities).toHaveLength(2);
    expect(new Set(identities.map((row) => row.paperId))).toEqual(new Set([paperA.paperId]));
    expect(identities.map((row) => row.provider).sort()).toEqual(["crossref", "openalex"]);
    expect(identities.every((row) => row.provenance !== null)).toBe(true);
    await expect(page.getByTestId("galaxy-inspector")).toContainText(paperA.title);
    await expect(page.getByTestId("galaxy-inspector")).toContainText(/OpenAlex|Crossref/);
  });

  test("Visual QA screenshots — desktop, expanded, inspector, search, return, mobile and RTL", async ({
    page,
    context
  }) => {
    fs.mkdirSync(screenshotDir, { recursive: true });
    const shot = async (name: string) => {
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(screenshotDir, name), fullPage: false });
    };

    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);

    // Library list with Galaxy entry link.
    await page.goto(`/library?q=${encodeURIComponent(paperA.title)}`);
    await expect(page.getByTestId(`library-galaxy-link-${paperA.paperId}`)).toBeVisible();
    await shot("01-library-list.png");

    // Library paper with compact live Galaxy Portal.
    await openLibraryForPaper(page, paperA.title);
    const portal = page.getByTestId("galaxy-portal");
    await expect(portal.getByTestId("portal-focal-node")).toBeVisible();
    await portal.getByTestId("portal-neighbor-node").first().hover();
    await shot("02-library-paper-portal.png");

    // Full Galaxy initial state.
    await portal.getByTestId("portal-enter").click();
    await waitForGalaxy(page);
    await expect(page.getByTestId("galaxy-list-node-" + paperB.paperId)).toBeVisible();
    await shot("03-galaxy-initial.png");

    // Paper inspection state.
    await page.getByTestId("galaxy-tab-list").click();
    await page.getByTestId("galaxy-list-node-" + paperB.paperId).click();
    await expect(page.getByTestId("galaxy-inspector-title")).toContainText(paperB.title);
    await shot("04-galaxy-inspector.png");

    // Search state with scopes clearly distinguished.
    await page.getByTestId("galaxy-tab-search").click();
    await page.getByTestId("galaxy-search-input").fill("Galaxy");
    await page.getByTestId("galaxy-search-scope-scholarly").click();
    await page.getByTestId("galaxy-search-submit").click();
    await shot("05-galaxy-search.png");

    // Expanded graph (multi-hop paper loaded after exploring from reference).
    await page.getByTestId("galaxy-tab-list").click();
    await page.getByTestId("galaxy-list-node-" + paperB.paperId).click();
    await page.getByTestId("galaxy-inspector-explore").click();
    await expect
      .poll(async () => page.getByTestId("galaxy-explorer").getAttribute("data-paper-id"))
      .toBe(paperB.paperId);
    await page.getByTestId("galaxy-tab-list").click();
    await expect(page.getByTestId("galaxy-list-node-" + paperD.paperId)).toBeVisible();
    await page.getByTestId("galaxy-list-node-" + paperD.paperId).click();
    await shot("06-galaxy-expanded.png");

    // Return-to-origin state (back in Library with query preserved).
    await page.getByTestId("galaxy-return").click();
    await expect(page).toHaveURL(/\/library/);
    await shot("07-return-library.png");

    // Research Journey with Galaxy Portal.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openJourneyPortal(page);
    await shot("08-journey-portal.png");

    // Mobile Galaxy layout (functional, panel toggles available).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/w/${workspaceId}/galaxy?paperId=${paperA.paperId}&origin=library`);
    await waitForGalaxy(page);
    await expect(page.getByTestId("galaxy-mobile-tab-list")).toBeVisible();
    await shot("09-galaxy-mobile.png");
    await page.getByTestId("galaxy-mobile-tab-list").click();
    await expect(page.getByTestId("galaxy-left-panel")).toBeVisible();
    await shot("10-galaxy-mobile-panel.png");

    // RTL layout (Persian) using the existing locale cookie.
    await page.setViewportSize({ width: 1440, height: 900 });
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "fa", domain: "127.0.0.1", path: "/" }
    ]);
    await page.goto(`/w/${workspaceId}/galaxy?paperId=${paperA.paperId}&origin=library`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await waitForGalaxy(page);
    await shot("11-galaxy-rtl-fa.png");
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "zh", domain: "127.0.0.1", path: "/" }
    ]);
  });
});
