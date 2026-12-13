import { defineConfig, devices } from "@playwright/test";

// E2E_BASE_URL targets an already-running deployment (production build,
// container, or a shared test host). Without it the suite starts `next dev`
// exactly as before. E2E_CHROMIUM_PATH lets a host use its system Chromium
// when the Playwright browser download is unavailable.
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const chromiumPath = process.env.E2E_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./tests",
  // `next dev` compiles routes on first hit; right after an edit that window
  // regularly blows the 5s default and reads as a flaky suite.
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    // The UI is translated and the locale resolver falls back to `Accept-Language`
    // when no `NEXT_LOCALE` cookie is set. Headless Chrome would otherwise ask for
    // `en-US`, so specs that assert Chinese copy would flip language with the
    // machine's browser defaults. Pinning the context locale makes the whole suite
    // deterministically Chinese; auth.spec opts back into English on its own.
    locale: "zh-CN",
    trace: "on-first-retry",
    ...(chromiumPath
      ? { launchOptions: { executablePath: chromiumPath, args: ["--no-sandbox"] } }
      : {})
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    }
  ],
  ...(process.env.E2E_BASE_URL
    ? {}
    : {
        webServer: {
          command: "pnpm dev",
          url: "http://127.0.0.1:3000",
          reuseExistingServer: true
        }
      })
});
