import createNextIntlPlugin from "next-intl/plugin";

// Environment loading: Next only reads .env files from this directory, and the
// monorepo's single .env lives at the repo root — the root package.json scripts
// (dev, build, db:*, test:e2e) load it with dotenv-cli before any process
// starts. Nothing here can do that job: `experimental.envDir` was never a real
// Next option, and variables injected while this config is evaluated get wiped
// when Next resets the worker environment to its startup snapshot.

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const isProduction = process.env.NODE_ENV === "production";

/**
 * Baseline browser hardening. ResearchFlow renders user-supplied PDFs and
 * annotations, so clickjacking and injected-script containment matter even in
 * a self-hosted deployment.
 *
 * The Content-Security-Policy is set per request by proxy.ts so it can
 * carry a fresh script nonce. A static header here would force
 * `'unsafe-inline'` and defeat that control. Styles still allow inline
 * attributes (React `style={{…}}` and the annotation renderer); that exception
 * is documented in docs/audits/M12-PRIVATE-BETA-READINESS-REPORT.md.
 *
 * These static headers apply to page and API responses. `/api/*` bypasses
 * proxy.ts so request bodies are not buffered; API route handlers add
 * correlation headers and a restrictive CSP for active content types via the
 * centralized wrapper in lib/logging/http.ts (see docs/reports/release-readiness/
 * remediation/REQUEST-BODY-LIMITS.md).
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : [])
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@paper-viewer/core", "@paper-viewer/db", "@paper-viewer/storage"],
  // playwright-core is an optional server-side website renderer; keep it
  // external so Next does not bundle its browser driver.
  serverExternalPackages: ["playwright-core"],
  // The development status badge overlaps the Workstation rail and appears in
  // every visual-regression screenshot. Production never renders it.
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders
      }
    ];
  }
};

export default withNextIntl(nextConfig);
