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
 * a self-hosted deployment. Next.js emits inline bootstrap scripts, and the
 * PDF viewer uses a blob worker, hence the two documented exceptions. There is
 * no nonce pipeline yet; replacing `'unsafe-inline'` with a nonce is a P1
 * follow-up (see the audit's SEC-04).
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  `connect-src 'self'${isProduction ? "" : " ws: wss:"}`
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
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
