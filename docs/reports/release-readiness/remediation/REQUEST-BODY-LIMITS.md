# AUD-01 — Request Body Limits Remediation

**Status:** PASS (code remediation and regression coverage complete)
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
2. **Actual-byte enforcement:** JSON/text readers consume `request.body` through a reader, count bytes per chunk, and stop as soon as the total would exceed the limit. They cancel the reader immediately (`reader.cancel()`), release the lock, and return 413. They never buffer the entire oversized body.
3. **Multipart enforcement without a second buffer:** `readFormDataBody` pipes the request stream through a byte-counting `ReadableStream` into `Response.formData()`. The source reader is cancelled when a chunk would cross the limit; no second full-body copy is created by our code. Legitimate multipart and urlencoded requests preserve normal `FormData` semantics.
4. **Consistent error shape:** all bounded readers return `{ ok: false, status: 413 | 400, error }`; `bodyErrorResponse` emits JSON `{ "error": ... }` with `cache-control: no-store`. Internal exceptions are not exposed.
5. **Empty/optional bodies:** empty JSON/text bodies return 400 `Request body is required`; routes whose body is genuinely optional (`analyze`, `reprocess`, annotation `share`, task `archive`/`withdraw`, timer `stop`) use `allowEmpty: true`, preserving prior empty-body behavior.
6. **Aborted client streams:** a stream error/abort returns 400 `Request body could not be read` without leaking the underlying error.
7. **Upload size preservation:** PDF routes still enforce `MAX_PDF_UPLOAD_MB` on the file itself; replacement upload checks `file.size` before `arrayBuffer()`.

### 2.3 Route coverage

Every route parser under `apps/web/app/api/**` and the agent LLM proxy was migrated to the shared readers:

- 87 route files use `readJsonBody`
- 11 route files use `readFormDataBody`
- 1 route file uses `readTextBody`
- `apps/web/lib/agent/llm-proxy.ts` uses `readJsonBody`
- Admin/ingest/annotation routes that already used `readJsonBody` were retained and now benefit from malformed-header handling and consistent responses.

A repository-wide search confirms there are no remaining direct `request.json()`, `request.formData()`, `request.text()`, `request.arrayBuffer()` or `request.body` consumers in `apps/web/app` or `apps/web/lib` other than the outbound provider body in `llm-proxy.ts` (not inbound). Routes with no body parser were audited and do not consume request bodies. The optional external-research server (`apps/web/lib/external-research/server.ts`) already had its own bounded reader and was not changed.

### 2.4 Next.js proxy interaction

`apps/web/proxy.ts` matcher now excludes `/api/*`:

```ts
matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)"]
```

Why: Next.js clones/buffers matched request bodies before invoking a proxy and truncates at `experimental.proxyClientMaxBodySize` (default 10 MiB). Excluding API routes lets route handlers receive the original request stream, so the bounded readers above truly stream, reject early, and do not truncate legitimate uploads. The proxy's declared-size check remains as defense-in-depth if an API request is ever invoked through it directly; it is no longer the primary API enforcement path.

Page requests still receive the per-request nonce CSP and correlation headers. Static security headers from `next.config.mjs` still apply to API responses. API routes wrapped with `withRequestLogging` still emit correlation headers generated from headers or fresh IDs; unwrapped API routes no longer receive proxy-injected `x-request-id` response headers (documented residual below).

## 3. Regression tests

Added/updated tests:

- `apps/web/lib/http/request-body.test.ts` — normal JSON/multipart; declared oversized rejection before stream read; chunked within/above limit; exact limit and limit−1; malformed `Content-Length`; empty body; optional empty body; aborted client stream; multipart streaming rejection with source cancellation; normal multipart and chunked upload parsing; text reader.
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
| Web unit/integration | `pnpm --filter @paper-viewer/web exec vitest run --reporter=dot` | **234 files passed, 55 skipped; 1,959 tests passed, 556 skipped (2,515 total)** |
| Core | `pnpm --filter @paper-viewer/core exec vitest run --reporter=dot` | **25 files passed; 249 passed** |
| Storage | `pnpm --filter @paper-viewer/storage exec vitest run --reporter=dot` | **2 files passed; 2 passed** |
| Web typecheck | `pnpm --filter @paper-viewer/web lint` | **exit 0** |
| Core typecheck | `pnpm --filter @paper-viewer/core exec tsc -p tsconfig.json --noEmit` | **exit 0** |
| Production build | `pnpm --filter @paper-viewer/web build` | **exit 0, no warnings/errors** |
| Live production server (Next 16.5.3, isolated PostgreSQL 16.14, Moto 5.2.7) | `docs/reports/release-readiness/remediation/evidence/live-http-chunked-checks.txt` | Partial declared 100 MB body (only 1 KB sent) → 413 in ~0.02 s; partial chunked 20 KB chunk (no end chunk) → 413 in ~0.01 s; signup/login/verify/bootstrap/workspace oversized chunked → 413; within-limit login 303; workspace presence 200; 12 MiB PDF upload accepted untruncated (DB `byteLength=12582912`). |

Evidence files: `evidence/web-vitest.txt`, `evidence/core-storage-vitest.txt`, `evidence/typecheck-and-compile.txt`, `evidence/production-build.txt`, `evidence/live-http-chunked-checks.txt`.

## 5. Residual limitations

- **Framework boundary:** API routes must remain outside the Next.js proxy matcher. If a future change re-adds `/api/*` to the matcher, Next.js will clone/buffer bodies again (default 10 MiB) and can truncate large uploads; that would require explicit `experimental.proxyClientMaxBodySize` sizing and re-validation.
- **Correlation headers on unwrapped API routes:** excluding API routes from the proxy means unwrapped API handlers no longer get proxy-injected `x-request-id`/`traceparent` response headers. Wrapped handlers still do; static security headers still apply. This is an observability trade-off accepted to prevent body buffering/truncation.
- **Memory bound:** the route limit is still an in-memory bound for JSON/form parsing (up to the configured upload limit for PDFs); reverse-proxy body limits remain an operator responsibility and should be compatible with `MAX_PDF_UPLOAD_MB` (e.g., 60 MB in prior staging).
- **Multipart overhead:** 1 MiB framing allowance is generous for the accepted field set; an upload whose file bytes are within `MAX_PDF_UPLOAD_MB` but whose multipart framing exceeds the allowance is rejected with 413.
- **No full-framework body parser replacement:** this work bounds every application parsing path and the edge declared check; it does not replace Next.js internals.
