# AUD-01 — Request Body Limits Remediation

**Status:** PASS (code remediation and regression coverage complete; independent-review follow-ups F-02, F-08 and F-09 closed)
**Finding:** Chunked or length-unknown request bodies bypassed the declared `Content-Length` size limits on authentication endpoints and many API routes.
**Base commit:** `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9`
**Branch:** `fix/p0-release-blockers`

---

## 1. Root cause

1. `apps/web/proxy.ts` only compared the declared `Content-Length` header against a hard-coded limit (2 MiB default, 64 MiB upload). A chunked request or a request without `Content-Length` passed the check; many route handlers then called `request.json()`, `request.formData()` or `request.text()`, which buffer the entire body before validation.
2. Only a few routes (`admin`, `papers/ingest`, `papers/[paperId]/annotations`, and the LLM proxy) used a bounded reader; the remaining 100+ parsing paths did not.
3. A deeper Next.js 16 behavior was reproduced during remediation: when an API request matches `proxy.ts`, Next.js clones/buffers the request body before invoking the proxy (`experimental.proxyClientMaxBodySize`, default 10 MiB), waits for the body to finish before finalizing the response, and truncates bodies above that limit. With the default 10 MiB clone limit, a legitimate PDF upload larger than 10 MiB was silently truncated even though the application allows 50 MiB by default. Keeping API routes inside the proxy matcher therefore defeats streaming rejection and breaks large uploads.

## 2. Implementation

### 2.1 Centralized limits

`apps/web/lib/http/body-limits.ts` defines the route-specific limits shared by the proxy defense-in-depth check and the route-level readers:

| Route class | Limit | Rationale |
|---|---:|---|
| `/api/auth/signup` JSON | 16 KiB | Small credential JSON; unchanged from prior declared limit. |
| `/api/auth/verify-email` JSON | 8 KiB | Single token field; unchanged from prior declared limit. |
| `/api/auth/*` forms, `/api/bootstrap` | 16 KiB | Small credential forms; unchanged from prior declared limit. |
| `/api/profile` PATCH JSON | 16 KiB | Profile fields only; unchanged from prior declared limit. |
| Invitations, preferences, comments, reading-state, chat, labels, settings/llm, `/api/papers` URL JSON | 64 KiB | Small structured/form payloads that never need multi-megabyte bodies. |
| Default JSON API routes | 2 MiB (configurable via `MAX_JSON_BODY_BYTES`, 1 KiB–64 MiB) | Existing documented default. |
| `/api/papers/ingest` JSON | 4 MiB | Existing ingest batch limit. |
| `/api/papers/[paperId]/annotations` JSON | 1 MiB | Existing annotation limit. |
| Agent LLM proxy `/api/internal/agent/llm/v1/chat/completions` | 1 MiB | Existing `MAX_BODY_BYTES`. |
| Agent tool gateway `/api/internal/agent/tools/[toolName]` | 256 KiB | Existing tool-call limit. |
| `/api/webhooks/resend` text | 64 KiB | Existing webhook raw-body limit. |
| PDF multipart `/api/papers`, `/api/w/[workspaceId]/files` | `MAX_PDF_UPLOAD_MB` (default 50 MiB) + 1 MiB multipart framing | Legitimate PDFs plus multipart overhead; the file itself remains capped at `MAX_PDF_UPLOAD_MB`. |

### 2.2 Streaming-aware bounded readers

`apps/web/lib/http/request-body.ts` provides:

- `readJsonBody(request, { maxBytes?, allowEmpty? })`
- `readFormDataBody(request, { maxBytes? })`
- `readTextBody(request, { maxBytes? })`
- `parseContentLengthHeader`, `declaredBodyError`, `bodyErrorResponse`, `payloadTooLarge`, and the compatibility `declaredBodyTooLarge` / `formBodyTooLarge` helpers.

Behavior:

1. **Declared-size gate first:** a valid `Content-Length` above the route limit is rejected with HTTP 413 before reading the stream. Malformed, negative, fractional, comma-joined or non-numeric `Content-Length` values are rejected with HTTP 400 `Invalid Content-Length header` instead of being treated as absent.
2. **Actual-byte enforcement:** JSON/text readers consume `request.body` through a reader, count bytes per chunk, and stop as soon as the total would exceed the limit. They request cancellation of the reader immediately, wait at most `CANCEL_TIMEOUT_MS` (100 ms) for cancellation to settle, release the lock, and return 413. They never buffer the entire oversized body, and a stalled underlying `cancel()` promise cannot delay the 413 indefinitely.
3. **Multipart enforcement without a second buffer:** `readFormDataBody` pipes the request stream through a byte-counting `ReadableStream` into `Response.formData()`. The source reader cancellation is requested when a chunk would cross the limit and bounded by the same 100 ms timeout before the bounded stream errors; no second full-body copy is created by our code. Legitimate multipart and urlencoded requests preserve normal `FormData` semantics.
4. **Consistent error shape:** all bounded readers return `{ ok: false, status: 413 | 400, error }`; `bodyErrorResponse` emits JSON `{ "error": ... }` with `cache-control: no-store`. Internal exceptions are not exposed.
5. **Empty/optional bodies:** empty JSON/text bodies return 400 `Request body is required`; routes whose body is genuinely optional (`analyze`, `reprocess`, annotation `share`, task `archive`/`withdraw`, timer `stop`) use `allowEmpty: true`, preserving prior empty-body behavior.
6. **Aborted client streams:** a stream error/abort returns 400 `Request body could not be read` without leaking the underlying error.
7. **Upload size preservation:** PDF routes still enforce `MAX_PDF_UPLOAD_MB` on the file itself; replacement upload checks `file.size` before `arrayBuffer()`.

### 2.3 Route coverage

Every route parser under `apps/web/app/api/**` and the agent LLM proxy was migrated to the shared readers. Independently verified counts on the current tree:

- 104 route files / 110 calls use `readJsonBody`
- 11 route files / 11 calls use `readFormDataBody`
- 1 route file / 1 call uses `readTextBody`
- 113 route files use the shared readers in total (3 route files use more than one reader)
- 112 of the 113 shared-reader `route.ts` files were changed in this PR; only `apps/web/app/api/papers/ingest/route.ts` is unchanged. The other three files that already used shared readers before the PR (`admin/invitations`, `admin/users/[userId]`, `papers/[paperId]/annotations`) were changed by the F-02 `withApiCorrelation` migration even though their reader calls were unchanged.
- Across the full PR diff, 196 of the 201 `apps/web/app/api/**/route.ts` files were changed and 5 were unchanged (all `withRequestLogging`-only: `auth/logout`, `conferences/sync`, `papers/ingest`, `tasks/[taskId]/cancel`, `w/[workspaceId]/invitations/[id]`).
- `apps/web/lib/agent/llm-proxy.ts` uses `readJsonBody` for the inbound request body

A repository-wide search confirms there are no remaining direct `request.json()`, `request.formData()`, `request.text()`, `request.arrayBuffer()`, `request.blob()`, `request.bytes()` or `request.body` consumers under `apps/web/app/api` or `apps/web/lib` other than the bounded reader implementation itself and the outbound provider request body in `llm-proxy.ts` (not inbound). Routes with no body parser were audited and do not consume request bodies. The optional external-research server (`apps/web/lib/external-research/server.ts`) already had its own bounded reader and was not changed.

### 2.4 Next.js proxy interaction

`apps/web/proxy.ts` matcher now excludes `/api/*`:

```ts
matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)"]
```

Why: Next.js clones/buffers matched request bodies before invoking a proxy and truncates at `experimental.proxyClientMaxBodySize` (default 10 MiB). Excluding API routes lets route handlers receive the original request stream, so the bounded readers above truly stream, reject early, and do not truncate legitimate uploads. The proxy's declared-size check remains as defense-in-depth if an API request is ever invoked through it directly; it is no longer the primary API enforcement path.

Page requests still receive the per-request nonce CSP and correlation headers from `proxy.ts`. Static security headers from `next.config.mjs` apply to both page and API responses.

Because `/api/*` bypasses the proxy, API correlation is handled centrally at the route layer by `withApiCorrelation` in `apps/web/lib/logging/http.ts` (261 HTTP-method exports across 193 API route files) alongside the existing `withRequestLogging` wrapper (11 exports across 11 files). Both use the same `requestContextFromHeaders` normalizer: safe inbound `x-request-id`/`traceparent` values are preserved, unsafe or missing values are replaced with generated ids, the handler runs in the correlated log context, and responses carry `x-request-id`, `x-trace-id` and `traceparent`. The wrapper never reads, clones or buffers the request body. The Agent tool gateway uses the normalized wrapper context id for HTTP correlation (`x-request-id` response header and log context); an optional valid body `requestId` is normalized and used as the gateway/tool-call idempotency key (`AgentToolCall.gatewayRequestId`) and takes precedence for that field when supplied. The two identifiers therefore differ only when a caller explicitly sends a distinct valid body `requestId`; the bundled Hermes plugin does not send one, so its gateway idempotency key falls back to the wrapper correlation id.

Intentional page/API response-header difference: page responses use the proxy's per-request nonce `Content-Security-Policy`; API responses rely on the static headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, production HSTS) plus a restrictive `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` CSP added by the API wrapper only when the response content type is active document content (HTML, XML, SVG, JavaScript). JSON, PDF, image, CSV and SSE responses do not carry the page nonce CSP. No API route intentionally renders active HTML/script content; the active-content rule covers the annotation area-image route (which can return `image/svg+xml` from stored image data) and any future HTML/XML response.

## 3. Regression tests

Added/updated tests:

- `apps/web/lib/http/request-body.test.ts` — normal JSON/multipart; declared oversized rejection before stream read; chunked within/above limit; exact limit and limit−1; malformed `Content-Length`; empty body; optional empty body; aborted client stream; multipart streaming rejection with source cancellation; normal multipart and chunked upload parsing; text reader; bounded cancellation when JSON or multipart source `cancel()` never settles (413 returned promptly, cancellation requested).
- `apps/web/lib/logging/http.test.ts` — correlation wrapper normalizes unsafe inbound request ids, preserves safe ids/W3C traceparent, runs handlers in the correlated context, works for no-argument handlers, and adds active-content CSP only for active content types.
- `apps/web/app/api/internal/agent/tools/[toolName]/route.test.ts` — Agent tool gateway replaces unsafe `x-request-id` with a generated normalized id, preserves safe ids, normalizes body `requestId`, keeps HTTP correlation separate from a caller-supplied gateway idempotency key, and returns correlation headers.
- `apps/web/lib/http/proxy-body-limit.test.ts` — proxy declared 413 for auth JSON/form, malformed header 400, chunked pass-through, upload vs URL JSON limits, API matcher exclusion and page CSP.
- `apps/web/app/api/auth/signup/route.test.ts` — chunked and declared 413, within-limit validation.
- `apps/web/app/api/auth/login/route.test.ts` — chunked multipart within limit succeeds; chunked/declared oversized 413 with no DB/bcrypt call.
- `apps/web/app/api/auth/verify-email/route.test.ts` — chunked oversized 413; within-limit processing.
- `apps/web/app/api/w/[workspaceId]/activity/presence/route.test.ts` — representative workspace endpoint: chunked/declared oversized 413 with service not called; within-limit chunked 200.
- `apps/web/app/api/papers/route.test.ts` and `apps/web/app/api/w/[workspaceId]/files/route.test.ts` — chunked/declared oversized multipart 413 before storage; legitimate large PDF within limit; SHA-256 preservation.

## 4. Verification evidence

All commands were executed under Node.js `v24.24.0` (meeting `engines.node >=24.15.0`), pnpm `10.30.3`, Python `3.10.12`.

| Check | Command | Result |
|---|---|---|
| Web unit/integration | `pnpm --filter @paper-viewer/web exec vitest run --reporter=dot` | **235 files passed, 55 skipped; 1,966 tests passed, 556 skipped (2,522 total)** |
| Core | `pnpm --filter @paper-viewer/core exec vitest run --reporter=dot` | **25 files passed; 250 passed** |
| Storage | `pnpm --filter @paper-viewer/storage exec vitest run --reporter=dot` | **2 files passed; 2 passed** |
| Web typecheck | `pnpm --filter @paper-viewer/web lint` | **exit 0** |
| Core typecheck | `pnpm --filter @paper-viewer/core exec tsc -p tsconfig.json --noEmit` | **exit 0** |
| Production build | `pnpm --filter @paper-viewer/web build` | **exit 0, no warnings/errors** |
| Live production server (Next 16.5.3, isolated PostgreSQL 16.14, Moto 5.2.7) | `docs/reports/release-readiness/remediation/evidence/live-http-chunked-checks.txt` | Partial declared 100 MB body (only 1 KB sent) → 413 in ~0.02 s; partial chunked 20 KB chunk (no end chunk) → 413 in ~0.01 s; signup/login/verify/bootstrap/workspace oversized chunked → 413; within-limit login 303; workspace presence 200; 12 MiB PDF upload accepted untruncated (DB `byteLength=12582912`). |

Evidence files: `evidence/findings-closure-verification.txt` (follow-up run), `evidence/web-vitest.txt`, `evidence/core-storage-vitest.txt`, `evidence/typecheck-and-compile.txt`, `evidence/production-build.txt`, `evidence/live-http-chunked-checks.txt`.

## 5. Residual limitations

- **Framework boundary:** API routes must remain outside the Next.js proxy matcher. If a future change re-adds `/api/*` to the matcher, Next.js will clone/buffer bodies again (default 10 MiB) and can truncate large uploads; that would require explicit `experimental.proxyClientMaxBodySize` sizing and re-validation.
- **Page vs API headers:** API routes bypass the proxy's nonce CSP; they keep static security headers and receive a restrictive CSP for active content types from the correlation wrapper. JSON/PDF/CSV/SSE/image API responses do not carry the page nonce CSP by design.
- **Cancellation bound (F-09):** oversized-request responses wait at most 100 ms for the underlying `cancel()` promise before returning 413/erroring the bounded stream. Cancellation is still requested immediately; a late cancel settlement is handled and does not become an unhandled rejection.
- **Memory bound:** the route limit is still an in-memory bound for JSON/form parsing (up to the configured upload limit for PDFs); reverse-proxy body limits remain an operator responsibility and should be compatible with `MAX_PDF_UPLOAD_MB` (e.g., 60 MB in prior staging).
- **Multipart overhead:** 1 MiB framing allowance is generous for the accepted field set; an upload whose file bytes are within `MAX_PDF_UPLOAD_MB` but whose multipart framing exceeds the allowance is rejected with 413.
- **No full-framework body parser replacement:** this work bounds every application parsing path and the edge declared check; it does not replace Next.js internals.
- **Framework redirect/error response headers (F-02 observation):** `redirect()` from `next/navigation` throws a `NEXT_REDIRECT` control-flow error, and unhandled handler exceptions propagate through `withApiCorrelation`/`withRequestLogging` unchanged. Next.js generates the resulting redirect or 500 response outside the route wrapper, so those framework-generated responses do not carry `x-request-id`/`x-trace-id`/`traceparent`. Affected API routes are the nine files calling `redirect()` (`auth/login`, `auth/logout`, `auth/forgot-password`, `auth/reset-password`, `bootstrap`, `invitations/[token]/accept`, `settings/preferences`, `members/invitations`, `papers/[paperId]/reading-state`) plus unhandled-error responses. Inbound handler logs still carry the normalized context, and redirect/error semantics are preserved. Adding headers would require converting those routes to explicit `NextResponse.redirect` responses or changing framework error handling; this low-severity observability limitation is accepted for the current release scope rather than risking behavior changes.
