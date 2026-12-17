import { test as base, expect } from "@playwright/test";

/**
 * Shared browser-test fixture.
 *
 * Next.js App Router production rendering briefly keeps a server-streamed tree
 * alongside the hydrated tree during the first frames after a document
 * navigation. The product removes the extra tree automatically, but a
 * Playwright locator that runs in that window can hit a transient strict-mode
 * duplicate. Waiting a short settle interval after document navigations keeps
 * legacy specs deterministic without weakening their assertions.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    const settle = async () => {
      await page.waitForLoadState("domcontentloaded").catch(() => undefined);
      // Wait for the root client provider to commit hydration before actions
      // that rely on client-side router transitions or refreshes.
      await page
        .waitForFunction(
          () => document.documentElement.dataset.rfHydrated === "true",
          undefined,
          { timeout: 5000 }
        )
        .catch(() => undefined);
      await page.waitForTimeout(500);
    };
    const originalGoto = page.goto.bind(page);
    page.goto = (async (
      url: Parameters<typeof page.goto>[0],
      options?: Parameters<typeof page.goto>[1]
    ) => {
      const response = await originalGoto(url, options);
      await settle();
      return response;
    }) as typeof page.goto;

    const originalReload = page.reload.bind(page);
    page.reload = (async (options?: Parameters<typeof page.reload>[0]) => {
      const response = await originalReload(options);
      await settle();
      return response;
    }) as typeof page.reload;

    const originalGoBack = page.goBack.bind(page);
    page.goBack = (async (options?: Parameters<typeof page.goBack>[0]) => {
      const response = await originalGoBack(options);
      await settle();
      return response;
    }) as typeof page.goBack;

    const originalGoForward = page.goForward.bind(page);
    page.goForward = (async (options?: Parameters<typeof page.goForward>[0]) => {
      const response = await originalGoForward(options);
      await settle();
      return response;
    }) as typeof page.goForward;

    await use(page);
  }
});

export { expect };
export type { APIRequestContext, Browser, BrowserContext, Locator, Page } from "@playwright/test";
