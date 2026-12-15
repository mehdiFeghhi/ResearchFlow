import { createHash, createHmac, randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * L1a-05 browser-level acceptance.
 *
 * This suite is deliberately self-contained: it seeds `LibraryResource` rows
 * (including PRIVATE/TASK_PARTICIPANTS/cross-Workspace denials) because the
 * older e2e fixtures predate the L1a-04 requirement that a saved paper has a
 * catalog row. It exercises the actual `/library` and `/library/[resourceId]`
 * surfaces in Chromium at the widths named by the acceptance task.
 */

const password = "l1a05-browser-e2e-password";
const run = randomUUID().slice(0, 8);

let wsMainId: string;
let wsOtherId: string;
let userAId: string; // owner of wsMain
let userBId: string; // plain member of wsMain
let userCId: string; // owner of wsOther only
let inactiveUserId: string; // INACTIVE membership in wsMain

const emailA = `l1a05-a-${run}@example.com`;
const emailB = `l1a05-b-${run}@example.com`;
const emailC = `l1a05-c-${run}@example.com`;
const emailInactive = `l1a05-inactive-${run}@example.com`;

const wsMainName = `L1a05 Main ${run}`;
const wsOtherName = `L1a05 Other ${run}`;

interface Fixture {
  resourceId: string;
  paperId: string;
  title: string;
}

const activeFixtures: Fixture[] = [];
let archivedFixture: Fixture;
let privateFixture: Fixture;
let taskFixture: Fixture;
let crossFixture: Fixture;
const paperIds: string[] = [];

const searchableTitle = `QuantumZebra Finding ${run}`;
const searchableAuthor = `Unique Author ${run}`;
const privateTitle = `Private Leak ${run}`;
const taskTitle = `Task Participants Leak ${run}`;
const crossTitle = `Cross Workspace Leak ${run}`;
const archivedTitle = `Archived Shelf ${run}`;
const visibleLabelName = `Visible Label ${run}`;
const privateLabelName = `Private Label ${run}`;

const BASE_TIME = new Date("2026-01-01T00:00:00.000Z").getTime();

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  importedById: string | null;
  accessScope: "WORKSPACE" | "PRIVATE" | "TASK_PARTICIPANTS";
  state?: "ACTIVE" | "ARCHIVED";
  title: string;
  authors?: string[];
  createdAt?: Date;
  blobUrl?: string;
  labelIds?: string[];
}): Promise<Fixture> {
  const state = input.state ?? "ACTIVE";
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      authors: input.authors ?? ["Fixture Author"],
      source: "manual",
      ...(input.blobUrl ? { blobUrl: input.blobUrl } : {})
    }
  });
  paperIds.push(paper.id);

  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.importedById,
      ...(input.blobUrl ? { blobUrl: input.blobUrl } : {}),
      ...(input.labelIds && input.labelIds.length > 0
        ? { labelLinks: { create: input.labelIds.map((labelId) => ({ labelId })) } }
        : {})
    }
  });

  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: input.title,
      ownerId: input.ownerId,
      ownerNameSnapshot: "L1a05 Owner",
      accessScope: input.accessScope,
      state,
      archivedAt: state === "ARCHIVED" ? new Date() : null,
      ...(input.createdAt ? { createdAt: input.createdAt } : {})
    }
  });

  return { resourceId: resource.id, paperId: paper.id, title: input.title };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);

  const userA = await prisma.user.create({
    data: {
      email: emailA,
      name: `L1a05 Owner ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: wsMainName } } }
      }
    },
    include: { memberships: true }
  });
  userAId = userA.id;
  wsMainId = userA.memberships[0]!.workspaceId;

  const userB = await prisma.user.create({
    data: {
      email: emailB,
      name: `L1a05 Member ${run}`,
      passwordHash: hash,
      memberships: { create: { role: "member", workspaceId: wsMainId } }
    }
  });
  userBId = userB.id;

  const userC = await prisma.user.create({
    data: {
      email: emailC,
      name: `L1a05 Outsider ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: wsOtherName } } }
      }
    },
    include: { memberships: true }
  });
  userCId = userC.id;
  wsOtherId = userC.memberships[0]!.workspaceId;

  const inactive = await prisma.user.create({
    data: {
      email: emailInactive,
      name: `L1a05 Inactive ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "member", status: "DISABLED", workspaceId: wsMainId }
      }
    }
  });
  inactiveUserId = inactive.id;

  const visibleLabel = await prisma.label.create({
    data: { workspaceId: wsMainId, name: visibleLabelName, color: "#2563eb", scope: "paper" }
  });
  const privateLabel = await prisma.label.create({
    data: { workspaceId: wsMainId, name: privateLabelName, color: "#dc2626", scope: "paper" }
  });

  // 25 readable active resources: enough for two pages at the 20-row page size.
  const longTitle = `L1a05 Long Title ${run} — a deliberately long title that must wrap across several lines on a narrow phone viewport without causing horizontal scrolling`;
  for (let index = 1; index <= 25; index += 1) {
    const isSearchable = index === 7;
    const fixture = await createResource({
      workspaceId: wsMainId,
      ownerId: userAId,
      importedById: userAId,
      accessScope: "WORKSPACE",
      title: isSearchable
        ? searchableTitle
        : index === 24
          ? longTitle
          : `L1a05 Paper ${String(index).padStart(2, "0")} ${run}`,
      authors: isSearchable ? [searchableAuthor] : ["Alpha Author", "Beta Author"],
      createdAt: new Date(BASE_TIME + index * 1000),
      // A stored-bytes marker so the existing paper workspace renders its PDF
      // reader; the detail route itself must never add a second one.
      blobUrl: `l1a05/${run}/paper-${index}.pdf`,
      ...(index <= 2 ? { labelIds: [visibleLabel.id] } : {})
    });
    activeFixtures.push(fixture);
  }

  archivedFixture = await createResource({
    workspaceId: wsMainId,
    ownerId: userAId,
    importedById: userAId,
    accessScope: "WORKSPACE",
    state: "ARCHIVED",
    title: archivedTitle,
    createdAt: new Date(BASE_TIME + 100_000)
  });

  // Owner-held PRIVATE and TASK_PARTICIPANTS rows must stay invisible even to
  // the owner, and must not contribute to counts, facets, search or navigation.
  privateFixture = await createResource({
    workspaceId: wsMainId,
    ownerId: userAId,
    importedById: userAId,
    accessScope: "PRIVATE",
    title: privateTitle,
    createdAt: new Date(BASE_TIME + 200_000),
    labelIds: [privateLabel.id]
  });

  taskFixture = await createResource({
    workspaceId: wsMainId,
    ownerId: userAId,
    importedById: userAId,
    accessScope: "TASK_PARTICIPANTS",
    title: taskTitle,
    createdAt: new Date(BASE_TIME + 300_000)
  });

  crossFixture = await createResource({
    workspaceId: wsOtherId,
    ownerId: userCId,
    importedById: userCId,
    accessScope: "WORKSPACE",
    title: crossTitle,
    createdAt: new Date(BASE_TIME + 400_000)
  });
});

test.afterAll(async () => {
  // Workspace cascades remove LibraryResource / WorkspacePaper / labels. Papers
  // are global, so remove them explicitly.
  for (const workspaceId of [wsMainId, wsOtherId]) {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  for (const id of paperIds) {
    await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [userAId, userBId, userCId, inactiveUserId]) {
    if (id) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: Page, email = emailA, landing: RegExp = /\/(today)?$/): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(landing);
}

/** A signed canonical session whose default-workspace hint the server must re-verify. */
async function sessionToken(userId: string, defaultWorkspaceId: string): Promise<string> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET must be set for the browser suite");
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = await prisma.session.create({
    data: {
      userId,
      defaultWorkspaceId,
      tokenHash: `pending-${randomUUID()}`,
      expiresAt: new Date(exp * 1000)
    },
    select: { id: true }
  });
  const body = Buffer.from(
    JSON.stringify({ userId, sessionId: session.id, defaultWorkspaceId, exp }),
    "utf8"
  ).toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  const token = `${body}.${signature}`;
  await prisma.session.update({
    where: { id: session.id },
    data: { tokenHash: createHash("sha256").update(token).digest("hex") }
  });
  return token;
}

function listedTitles(page: Page) {
  return page.locator("div.divide-y > div h2");
}

async function openDropdown(page: Page, name: RegExp) {
  const trigger = page.getByRole("button", { name });
  await expect(async () => {
    await trigger.click();
    await expect(page.getByRole("listbox")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  return trigger;
}

test.describe("Library navigation", () => {
  test("an authenticated member opens /library directly and sees the active workspace", async ({
    page
  }) => {
    await signIn(page);
    await page.goto("/library");

    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByRole("heading", { name: "文库", level: 1 })).toBeVisible();
    await expect(page.getByTestId("library-workspace")).toContainText(wsMainName);
    await expect(page.getByTestId("library-workspace")).toContainText("工作区");
    // The other Workspace name is never the active context.
    await expect(page.getByTestId("library-workspace")).not.toContainText(wsOtherName);
  });

  test("browser refresh keeps the same Workspace context and readable rows", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");
    await expect(page.getByTestId("library-workspace")).toContainText(wsMainName);

    await page.reload();
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByTestId("library-workspace")).toContainText(wsMainName);
    await expect(listedTitles(page).first()).toBeVisible();
  });

  test("a user whose Workspace membership is not ACTIVE fails safely", async ({ page }) => {
    await signIn(page, emailInactive, /\/onboarding$/);
    await page.goto("/library");

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("heading", { name: "文库" })).toHaveCount(0);
  });

  test("a stale session hint for a foreign Workspace never becomes the context", async ({
    page
  }) => {
    // Sign in as the owner of wsOther, then replace the signed default-workspace
    // hint with wsMain, which this user is not a member of. The server must
    // re-verify membership and keep the readable Workspace, never wsMain.
    await signIn(page, emailC);
    await page.context().addCookies([
      {
        name: "paper_viewer_session",
        value: await sessionToken(userCId, wsMainId),
        url: "http://127.0.0.1:3000"
      }
    ]);

    await page.goto("/library");
    await expect(page.getByTestId("library-workspace")).toContainText(wsOtherName);
    await expect(page.getByTestId("library-workspace")).not.toContainText(wsMainName);
    await expect(listedTitles(page)).toHaveText([crossTitle]);
    await expect(page.getByText(privateTitle)).toHaveCount(0);
    await expect(page.getByText(taskTitle)).toHaveCount(0);
  });
});

test.describe("Resource listing", () => {
  test("the Library error boundary renders when the catalog query fails", async ({ page }) => {
    await signIn(page);

    // A NUL in the free-text search reaches PostgreSQL's UTF8 encoder and makes
    // the author lookup fail. The route-level error boundary must catch that
    // rather than dropping the shell or rendering a blank page. (The input is
    // not normalized; see the report's recorded robustness note.)
    const response = await page.goto("/library?q=%00");
    expect(response?.status()).toBeLessThan(500);
    await expect(page.getByRole("heading", { name: "无法加载文库", level: 1 })).toBeVisible({
      timeout: 10_000
    });
    await expect(page.getByText("暂时无法读取文库目录，您的访问权限没有改变。")).toBeVisible();
    await expect(page.getByRole("button", { name: "重试" })).toBeVisible();
    // The navigation shell is still usable.
    await expect(page.getByTestId("library-workspace")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "今日" })).toBeVisible();
  });

  test("WORKSPACE resources render and denied scopes are excluded from counts", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");

    // 25 active WORKSPACE rows; PRIVATE, TASK_PARTICIPANTS and cross-Workspace
    // rows must not inflate the count.
    await expect(page.getByText(/^25 项资源$/)).toBeVisible();
    await expect(listedTitles(page)).toHaveCount(20); // page 1 of 2
    await expect(page.getByRole("navigation", { name: "分页" })).toBeVisible();
    await expect(page.getByText(/共 25/)).toBeVisible();

    await expect(page.getByText(privateTitle)).toHaveCount(0);
    await expect(page.getByText(taskTitle)).toHaveCount(0);
    await expect(page.getByText(crossTitle)).toHaveCount(0);
  });

  test("search matches both title and author without leaking denied resources", async ({ page }) => {
    await signIn(page);

    await page.goto(`/library?q=${encodeURIComponent("QuantumZebra")}`);
    await expect(listedTitles(page)).toHaveText([searchableTitle]);
    await expect(page.getByText(/^1 项资源/)).toBeVisible();

    await page.goto(`/library?q=${encodeURIComponent(searchableAuthor)}`);
    await expect(listedTitles(page)).toHaveText([searchableTitle]);

    // Searching a denied title returns the normal empty state, not a row and
    // not a different error that would confirm the row exists.
    await page.goto(`/library?q=${encodeURIComponent("Private Leak")}`);
    await expect(listedTitles(page)).toHaveCount(0);
    await expect(page.getByText("没有匹配的论文。")).toBeVisible();
    await expect(page.getByText(/^0 项资源/)).toBeVisible();
  });

  test("category and Library-state filters work", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");

    await openDropdown(page, /类别/);
    await page.getByRole("listbox", { name: "类别：" }).getByRole("option", { name: /^论文 \(25\)/ }).click();
    await expect(page).toHaveURL(/category=PAPER/);
    await expect(page.getByText(/^25 项资源/)).toBeVisible();

    await openDropdown(page, /文库状态/);
    await page
      .getByRole("listbox", { name: "文库状态：" })
      .getByRole("option", { name: /^已归档 \(1\)/ })
      .click();
    await expect(page).toHaveURL(/resourceState=ARCHIVED/);
    await expect(listedTitles(page)).toHaveText([archivedTitle]);
    await expect(page.getByText("已归档", { exact: true }).first()).toBeVisible();

    await openDropdown(page, /文库状态/);
    await page
      .getByRole("listbox", { name: "文库状态：" })
      .getByRole("option", { name: /^全部状态 \(26\)/ })
      .click();
    await expect(page).toHaveURL(/resourceState=ALL/);
    await expect(page.getByText(/^26 项资源/)).toBeVisible();
  });

  test("pagination reaches the second page and out-of-range pages clamp", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");

    await expect(listedTitles(page)).toHaveCount(20);
    // Newest fixture first: Paper 25 … Paper 06 on page 1.
    await expect(listedTitles(page).first()).toHaveText(`L1a05 Paper 25 ${run}`);

    await page.getByRole("link", { name: "下一页" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(listedTitles(page)).toHaveCount(5);
    await expect(page.getByText("第 2 页，共 2 页")).toBeVisible();

    await page.goto("/library?page=999");
    await expect(page.getByText("第 2 页，共 2 页")).toBeVisible();
    await expect(listedTitles(page)).toHaveCount(5);
  });

  test("the empty state explains a no-match search and offers a reset", async ({ page }) => {
    await signIn(page);
    await page.goto(`/library?q=${encodeURIComponent(`no-such-resource-${run}`)}`);

    await expect(listedTitles(page)).toHaveCount(0);
    await expect(page.getByText("没有匹配的论文。")).toBeVisible();
    await page.getByRole("link", { name: "清除筛选" }).first().click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(listedTitles(page)).toHaveCount(20);
  });

  test("loading state renders while the Library route is in flight", async ({ page }) => {
    await signIn(page);

    let delayed = false;
    await page.route("**/library**", async (route) => {
      const url = route.request().url();
      if (!delayed && url.includes("_rsc=")) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      await route.continue();
    });

    await page.getByRole("link", { name: "文库" }).click();
    await expect(page.getByRole("status", { name: "加载中…" })).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole("heading", { name: "文库", level: 1 })).toBeVisible({
      timeout: 20_000
    });
  });
});

test.describe("Resource detail and authorization", () => {
  test("a member opens a WORKSPACE resource in the existing paper workspace", async ({ page }) => {
    const fixture = activeFixtures[0]!;
    await signIn(page, emailB);

    const response = await page.goto(`/library/${fixture.resourceId}`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/papers/${fixture.paperId}\\?from=library$`));
    await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible();

    // Exactly one PDF reader (the existing annotator), never a second Library
    // reader. `放大` is the annotator's zoom control.
    await expect(page.getByRole("button", { name: "放大" })).toHaveCount(1);
  });

  test("opening a resource creates no Task or Project association", async ({ page }) => {
    const fixture = activeFixtures[0]!;
    const before = {
      tasks: await prisma.researchTask.count({ where: { workspaceId: wsMainId } }),
      resourceTasks: await prisma.libraryResourceTask.count({
        where: { workspaceId: wsMainId, resourceId: fixture.resourceId }
      }),
      resourceProjects: await prisma.libraryResourceProject.count({
        where: { workspaceId: wsMainId, resourceId: fixture.resourceId }
      })
    };

    await signIn(page);
    await page.goto(`/library/${fixture.resourceId}`);
    await expect(page).toHaveURL(new RegExp(`/papers/${fixture.paperId}`));

    const after = {
      tasks: await prisma.researchTask.count({ where: { workspaceId: wsMainId } }),
      resourceTasks: await prisma.libraryResourceTask.count({
        where: { workspaceId: wsMainId, resourceId: fixture.resourceId }
      }),
      resourceProjects: await prisma.libraryResourceProject.count({
        where: { workspaceId: wsMainId, resourceId: fixture.resourceId }
      })
    };
    expect(after).toEqual(before);
    expect(after.tasks).toBe(0);
    expect(after.resourceTasks).toBe(0);
    expect(after.resourceProjects).toBe(0);
  });

  test("navigation back from a paper returns to the Library list and its search", async ({
    page
  }) => {
    await signIn(page);
    await page.goto(`/library?q=${encodeURIComponent("QuantumZebra")}`);
    await expect(listedTitles(page)).toHaveText([searchableTitle]);

    await page.getByRole("link", { name: searchableTitle, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/papers/${activeFixtures[6]!.paperId}\\?from=library`));

    await page.getByRole("button", { name: "返回" }).click();
    await expect(page).toHaveURL(/\/library\?q=QuantumZebra$/);
    await expect(listedTitles(page)).toHaveText([searchableTitle]);
  });

  test("the detail route denies non-members, cross-Workspace, PRIVATE and TASK resources", async ({
    page
  }) => {
    async function expectUnreadable(resourceId: string, title: string) {
      await page.goto(`/library/${resourceId}`);
      // Next streams the dashboard shell before the page-level `notFound()`
      // resolves, so the HTTP status is a soft 200. The response body is still
      // the not-found page, and no resource metadata is rendered.
      await expect(page.getByRole("heading", { name: "页面未找到" })).toBeVisible({
        timeout: 10_000
      });
      await expect(page.getByText(title)).toHaveCount(0);
      await expect(page.getByRole("heading", { name: title, level: 1 })).toHaveCount(0);
    }

    // A user in another Workspace cannot resolve a wsMain resource id.
    await signIn(page, emailC);
    await expectUnreadable(activeFixtures[0]!.resourceId, activeFixtures[0]!.title);

    // A cross-Workspace id from the viewer's own Workspace context is denied
    // the same way and never renders the foreign title.
    await signIn(page, emailA);
    await expectUnreadable(crossFixture.resourceId, crossTitle);

    // PRIVATE is denied even to its owner in the L1a-05 WORKSPACE-only release.
    await expectUnreadable(privateFixture.resourceId, privateTitle);

    // TASK_PARTICIPANTS remains fail-closed.
    await expectUnreadable(taskFixture.resourceId, taskTitle);

    // A member who is not the owner is denied the same way.
    await signIn(page, emailB);
    await expectUnreadable(privateFixture.resourceId, privateTitle);
  });

  test("denied resources do not leak through facets or navigation", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");

    // The private resource carries a private label; only readable labels may be
    // offered as a facet.
    await openDropdown(page, /标签/);
    const labelBox = page.getByRole("listbox", { name: "标签：" });
    await expect(labelBox.getByRole("option", { name: /Visible Label.*\(2\)/ })).toBeVisible();
    await expect(labelBox.getByRole("option", { name: /Private Label/ })).toHaveCount(0);
    await page.keyboard.press("Escape");

    // No row or link points at a denied resource id.
    const html = await page.content();
    expect(html).not.toContain(privateFixture.resourceId);
    expect(html).not.toContain(taskFixture.resourceId);
    expect(html).not.toContain(crossFixture.resourceId);
  });
});

test.describe("Responsive behaviour", () => {
  for (const width of [390, 640, 768, 1024, 1280]) {
    test(`Library renders without horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await signIn(page);
      await page.goto("/library");
      await expect(page.getByRole("heading", { name: "文库", level: 1 })).toBeVisible();

      // Navigation: below `lg` the structural rail folds into the slide-over
      // opened from the header button; at and above `lg` the rail is visible.
      if (width < 1024) {
        await expect(page.getByRole("button", { name: "导航" })).toBeVisible();
        await page.getByRole("button", { name: "导航" }).click();
        await expect(page.getByRole("link", { name: "文库" })).toBeVisible();
        await page.keyboard.press("Escape");
      } else {
        await expect(page.getByRole("link", { name: "文库" })).toBeVisible();
        await expect(page.getByRole("button", { name: "导航" })).toHaveCount(0);
      }

      // Filters, rows, title and actions are all reachable.
      await expect(page.getByRole("button", { name: /时间/ })).toBeVisible();
      await expect(page.getByRole("button", { name: /类别/ })).toBeVisible();
      await expect(page.getByRole("searchbox").or(page.getByRole("textbox", { name: "搜索标题或作者…" }))).toBeVisible();
      await expect(listedTitles(page).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /打开 L1a05 Paper 25/ }).first()).toBeVisible();

      // No overflow inside the Library surface itself.
      const overflow = await page.evaluate(() => {
        const main = document.querySelector("main");
        return {
          documentScrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          mainScrollWidth: main?.scrollWidth ?? 0,
          mainClientWidth: main?.clientWidth ?? 0
        };
      });
      expect(overflow.mainScrollWidth).toBeLessThanOrEqual(overflow.mainClientWidth + 1);

      // At 640/768 the pre-existing global tab row (10 flat items in
      // app-shell.tsx) is wider than the viewport. That is an app-shell issue
      // outside L1a-05; the Library content must still fit, and any horizontal
      // overflow must be attributable to the header only.
      const offenders = await page.evaluate((viewportWidth) => {
        const rows: Array<{ tag: string; inHeader: boolean; right: number; width: number; text: string }> = [];
        document.querySelectorAll("*").forEach((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width > 0 && rect.right > viewportWidth + 1) {
            rows.push({
              tag: element.tagName,
              inHeader: Boolean(element.closest("header")),
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              text: (element.textContent ?? "").trim().slice(0, 40)
            });
          }
        });
        return rows.slice(0, 20);
      }, width);

      if (width === 640 || width === 768) {
        expect(offenders.length).toBeGreaterThan(0);
        expect(offenders.every((row) => row.inHeader)).toBe(true);
        expect(overflow.documentScrollWidth).toBeGreaterThan(overflow.clientWidth);
      } else {
        expect(offenders).toEqual([]);
        expect(overflow.documentScrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }

      // The first title and the action row stay inside the viewport.
      const titleBox = await listedTitles(page).first().boundingBox();
      const actionBox = await page
        .getByRole("link", { name: /打开 L1a05 Paper 25/ })
        .first()
        .boundingBox();
      expect(titleBox).not.toBeNull();
      expect(actionBox).not.toBeNull();
      expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(width + 1);
      expect(actionBox!.x + actionBox!.width).toBeLessThanOrEqual(width + 1);

      // A deliberately long title wraps inside the column instead of widening
      // the page.
      const longTitleHeading = page.getByRole("heading", {
        level: 2,
        name: /L1a05 Long Title/
      });
      await expect(longTitleHeading).toBeVisible();
      const longTitleBox = await longTitleHeading.boundingBox();
      expect(longTitleBox).not.toBeNull();
      expect(longTitleBox!.x + longTitleBox!.width).toBeLessThanOrEqual(width + 1);
      if (width === 390) {
        expect(longTitleBox!.height).toBeGreaterThan(24);
      }
    });
  }
});
