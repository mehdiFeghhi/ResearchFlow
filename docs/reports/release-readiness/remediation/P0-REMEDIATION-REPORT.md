# ResearchFlow v0.1.0 — P0 Release Blocker Remediation Report

**Date:** 2026-12-20
**Base commit:** `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9` (`origin/main`)
**Remediation branch:** `fix/p0-release-blockers`
**Scope:** AUD-01 (chunked request bodies bypass limits), AUD-02 (replacement PDF metadata-only validation), AUD-04 (S3 healthcheck assumes MinIO endpoint), plus closure of independent PR #62 review findings F-01 through F-09 (see §8).
**Companion documents:** [`REQUEST-BODY-LIMITS.md`](./REQUEST-BODY-LIMITS.md), [`PDF-REPLACEMENT-VALIDATION.md`](./PDF-REPLACEMENT-VALIDATION.md), [`S3-HEALTHCHECK-COMPATIBILITY.md`](./S3-HEALTHCHECK-COMPATIBILITY.md), [`INDEPENDENT-PR-62-REVIEW.md`](./INDEPENDENT-PR-62-REVIEW.md) (historical review evidence), [`RELEASE-BLOCKER-REGISTER.md`](../RELEASE-BLOCKER-REGISTER.md), and `evidence/`.

---

## 1. Final verdicts

| Finding | Verdict | Summary |
|---|---|---|
| **AUD-01** | **PASS** | Centralized route-specific limits + streaming-aware bounded readers cover every inbound request parsing path; API routes bypass Next.js proxy body cloning so partial/chunked oversized bodies are rejected early without framework buffering or large-upload truncation; cancellation wait is bounded; API correlation is restored centrally at the route layer without proxy body buffering; regression + live HTTP tests pass. |
| **AUD-02** | **PASS (scoped)** | Replacement upload validates actual bytes with `%PDF-` + `digit.digit` signature gate before storage/DB; `bytes` is now mandatory in `validatePdfUpload` (metadata-only path removed); invalid HTML/truncated/wrong-MIME/oversized content rejected with no persistence; valid replacement, SHA-256/byte-length, read-back and DB concurrency tests pass. This is a signature/version gate, not full structural PDF validation; other pre-existing PDF ingestion paths are tracked separately as F-05. |
| **AUD-04** | **PASS** | Generic S3 healthcheck uses authenticated bucket-scoped SigV4 `HeadBucket` compatible with AWS S3, MinIO, Moto and other S3 services; redirects are never followed (3xx classified misconfigured, credentials never forwarded, original method preserved); IPv6 path-style endpoints use bracketed Host/canonical host and virtual-hosted IPv6 is rejected explicitly; MinIO `/minio/health/ready` is explicit opt-in; redaction, classification, timeouts, exit codes and tests pass. |

**Overall remediation verdict: CONDITIONAL PASS.**

The three findings are fixed and covered by regression tests, and the independent review findings F-01–F-09 are addressed as recorded in §8. The condition is explicit and outside isolated code remediation: live target-environment verification against real AWS S3 (and a real MinIO/Compose deployment) was not performed in this environment (no target credentials/infrastructure; Docker unavailable). Moto and deterministic HTTP-server tests do not claim AWS production verification. PR #62 is not merged by this work; all nine required checks and CodeQL passed on implementation commit `4991f216e2de1f8635e62bc6dfe002c9d01722fe`, while human review/approval remains outstanding (`reviewDecision` empty).

## 2. Runtime and baseline verification

| Item | Verified value |
|---|---|
| Base / `origin/main` | `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9` |
| Working branch | `fix/p0-release-blockers` (created from baseline; `main` untouched) |
| Node.js | `v24.24.0` (satisfies `engines.node >=24.15.0`; isolated binary at `/tmp/opencode/node/bin`) |
| pnpm | `10.30.3` |
| Python | `3.10.12` |
| PostgreSQL | `16.14` (isolated disposable test databases; fresh DB applied all **85** migrations) |
| Moto / boto3 | `5.2.7` / `1.45.5` (Moto used only for S3-compatible local verification) |
| Browser | Google Chrome `159.0.8154.58` via `E2E_CHROMIUM_PATH` (Playwright bundled browser not installed) |
| Next.js | `16.5.3` production build/server |

Evidence: `evidence/runtime-versions.txt`.

## 3. Root causes and implementation summary

### AUD-01 — Request body limits
- **Root cause:** proxy checked only declared `Content-Length`; most route handlers used unbounded `request.json()`/`formData()`/`text()`; only a few routes used bounded readers. Additionally, Next.js 16 clones/buffers matched proxy bodies up to 10 MiB (default) and truncates above that, which both delayed rejection and broke >10 MiB uploads.
- **Implementation:** centralized limits in `apps/web/lib/http/body-limits.ts`; streaming-aware `readJsonBody`, `readFormDataBody`, `readTextBody` in `apps/web/lib/http/request-body.ts`; the 113 route files using shared readers (104 files/110 calls `readJsonBody`, 11 files/11 calls `readFormDataBody`, 1 file/1 call `readTextBody`; 112 of the 113 changed in this PR, with only `papers/ingest` unchanged; across the full PR 196 of 201 API `route.ts` files changed and 5 unchanged) plus the agent LLM proxy; malformed `Content-Length` safely rejected; 413 consistent; optional-body routes preserve empty-body behavior; cancellation waits bounded to 100 ms; API routes excluded from `proxy.ts` matcher so Next receives the original stream and route readers enforce early declared + actual-byte limits; proxy declared check retained as defense-in-depth. API correlation and active-content CSP are applied centrally via `withApiCorrelation` in `apps/web/lib/logging/http.ts` (261 HTTP-method exports across 193 files) alongside `withRequestLogging` (11 exports across 11 files), without matching `/api/*` in the proxy.
- **Evidence:** `REQUEST-BODY-LIMITS.md`, `evidence/web-vitest.txt`, `evidence/live-http-chunked-checks.txt`.

### AUD-02 — Replacement PDF validation
- **Root cause:** `/api/w/[workspaceId]/files` called `validatePdfUpload` without `bytes`, so only extension/MIME/size metadata were checked; signature helper also accepted malformed `%PDF-` prefixes.
- **Implementation:** route passes actual bytes and pre-checks `file.size`; `validatePdfUpload` now requires `bytes: Uint8Array` and rejects missing content at runtime (metadata-only path removed); shared validator requires `%PDF-` followed by `digit.digit` within first 1 KiB (existing tolerance) and rejects empty/oversized/HTML/arbitrary/malformed content before storage/DB; preserves SHA-256, byte length, privacy verification and replacement metadata behavior. It remains a signature/version gate, not a structural PDF parser.
- **Evidence:** `PDF-REPLACEMENT-VALIDATION.md`, `evidence/core-storage-vitest.txt`, `evidence/live-http-chunked-checks.txt`, `evidence/targeted-db-vitest.txt`.

### AUD-04 — S3 healthcheck compatibility
- **Root cause:** `deploy/scripts/healthcheck.py` unconditionally probed `${S3_ENDPOINT}/minio/health/ready`, failing for AWS S3/Moto/other S3-compatible endpoints.
- **Implementation:** generic authenticated bucket-scoped SigV4 `HeadBucket` using existing `S3_*` config (endpoint/region/bucket/path-style/credentials), bounded timeouts, safe classification/detail without credentials or signed URLs, exit codes 0/1/2; no-redirect opener for S3 and `http_json` probes so 301/302/303/307/308 with `Location` are classified misconfigured without contacting the target or forwarding Authorization/API-key headers; path-style IPv6 uses bracketed Host/canonical host and virtual-hosted IPv6 is rejected explicitly; MinIO readiness check is opt-in (`--minio-readiness` or `MINIO_HEALTHCHECK=true`) with URL override; Compose MinIO/app healthchecks unchanged; docs/env examples updated.
- **Evidence:** `S3-HEALTHCHECK-COMPATIBILITY.md`, `evidence/python-unittest.txt`, `evidence/healthcheck-live-generic.json`, `evidence/healthcheck-live-minio-enabled.json`, `evidence/healthcheck-moto-run.txt`.

## 4. Files changed (summary)

- **New shared modules/tests:** `apps/web/lib/http/body-limits.ts`, `apps/web/lib/http/request-body.ts` (expanded with bounded cancellation), `apps/web/lib/http/request-body.test.ts`, `apps/web/lib/http/proxy-body-limit.test.ts`, `apps/web/lib/logging/http.ts` (centralized `withApiCorrelation` + active-content CSP), `apps/web/lib/logging/http.test.ts`, `apps/web/app/api/auth/signup/route.test.ts`, `apps/web/app/api/auth/verify-email/route.test.ts`, `apps/web/app/api/w/[workspaceId]/activity/presence/route.test.ts`, `apps/web/app/api/internal/agent/tools/[toolName]/route.test.ts`, `deploy/scripts/test_healthcheck.py`.
- **API routes migrated to bounded readers:** all route handlers under `apps/web/app/api/**` that parse JSON/form/text bodies (including auth/bootstrap/invitations, papers/comments/annotations, settings, providers, workspace routes, and agent routes); `apps/web/lib/agent/llm-proxy.ts` and `apps/web/lib/agent/errors.ts` (`PAYLOAD_TOO_LARGE` 413).
- **API correlation:** all 261 previously unwrapped HTTP-method exports under `apps/web/app/api/**/route.ts` now use `withApiCorrelation` across 193 files; the 11 existing `withRequestLogging` exports across 11 files remain (272 HTTP-method exports total, 0 unwrapped); `/api/*` stays excluded from the proxy matcher; the Agent tool gateway uses the wrapper context id for HTTP correlation and an optional normalized body `requestId` as the gateway/tool-call idempotency key (`AgentToolCall.gatewayRequestId`).
- **Security-sensitive edits:** `apps/web/proxy.ts` (matcher excludes `/api/*`; declared check retained as defense-in-depth; page/API header difference documented), `apps/web/app/api/w/[workspaceId]/files/route.ts` (actual bytes validation), `apps/web/app/api/papers/route.ts` (bounded multipart/JSON), `apps/web/app/api/webhooks/resend/route.ts` (bounded text), `packages/core/src/upload-validation.ts` (signature version check; mandatory bytes), `deploy/scripts/healthcheck.py` (generic S3 HeadBucket + no-redirect probes + IPv6 handling + opt-in MinIO readiness).
- **Docs/config:** `.env.example`, `deploy/env/production.env.example`, `docs/operations/OPERATIONS-GUIDE.md`, new `docs/reports/release-readiness/remediation/` documents and evidence, new `docs/reports/release-readiness/RELEASE-BLOCKER-REGISTER.md`.
- **Tests updated:** `apps/web/app/api/auth/login/route.test.ts`, `apps/web/app/api/papers/route.test.ts`, `apps/web/app/api/w/[workspaceId]/files/route.test.ts`, `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.test.ts`, `packages/core/tests/upload-validation.test.ts`, `deploy/scripts/test_healthcheck.py`.

The complete path list is available in the PR diff and `evidence/files-changed.txt`.

## 5. Verification results

| Area | Command | Result |
|---|---|---|
| Web unit/integration | `pnpm --filter @paper-viewer/web exec vitest run --reporter=dot` | **235 files passed / 55 skipped; 1,966 passed / 556 skipped (2,522 total)** — follow-up run recorded in `evidence/findings-closure-verification.txt`; prior-head log remains in `evidence/web-vitest.txt` |
| Core | `pnpm --filter @paper-viewer/core exec vitest run --reporter=dot` | **25 files passed; 250 passed** (17 upload-validation tests) |
| Storage | `pnpm --filter @paper-viewer/storage exec vitest run --reporter=dot` | **2 files passed; 2 passed** |
| Targeted PostgreSQL integration | `PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL=… ADMIN_QA_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/paper-file-replacement.db.test.ts lib/admin/invitation-concurrency.db.test.ts lib/admin/service.test.ts --reporter=dot` | **3 files passed; 34 passed** (includes Admin invitation concurrency, replacement DB constraints, Admin pagination/service) — `evidence/targeted-db-vitest.txt` |
| Packages DB suite | `pnpm --filter @paper-viewer/db exec vitest run --reporter=dot` | **17 files passed / 16 skipped; 110 passed / 205 skipped** — `evidence/packages-db-vitest.txt` |
| Deployment/Python tests | `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` | **33 passed** (23 healthcheck including redirect-with-Location, known-answer SigV4 and IPv6 tests; 10 existing backup/restore/image-policy tests) |
| Typecheck/compile | `pnpm --filter @paper-viewer/web lint`; core `tsc --noEmit`; `python3 -m py_compile deploy/scripts/healthcheck.py deploy/scripts/test_healthcheck.py` | **all exit 0** — `evidence/typecheck-and-compile.txt` |
| Production build | `pnpm --filter @paper-viewer/web build` | **exit 0; no warnings/errors** — `evidence/production-build.txt` |
| Live production server (Next 16.5.3, isolated PostgreSQL, Moto) | Python HTTP client against `http://127.0.0.1:3100` | Partial declared 100 MB body (1 KB sent) → 413 in ~0.02 s; partial chunked 20 KB chunk (no end chunk) → 413 in ~0.01 s; oversized chunked signup/login/verify/bootstrap/workspace → 413; within-limit login 303, workspace presence 200; 12 MiB PDF upload accepted untruncated; invalid replacement PDFs → 400; valid replacement 1 MiB → 200 and read-back SHA-256 matches; unauthenticated download → 401 — `evidence/live-http-chunked-checks.txt` |
| Playwright Admin security + IV-01/IV-02 | `E2E_BASE_URL=… E2E_CHROMIUM_PATH=/usr/bin/google-chrome pnpm --filter @paper-viewer/web exec playwright test tests/admin-security-regression.spec.ts tests/admin-overflow-regression.spec.ts --workers=1` | **15 passed, 0 failed** — `evidence/playwright-admin.txt` |
| Playwright workspace isolation | `… playwright test tests/workspace-isolation.spec.ts --workers=1` | **12 passed, 0 failed** — `evidence/playwright-workspace-isolation.txt` |
| Healthcheck live generic | `python3 deploy/scripts/healthcheck.py --env-file … --app-url http://127.0.0.1:3100 --skip-systemd` | **exit 0**, `ok: true`, `s3: healthy`, `minio-readiness: disabled` — `evidence/healthcheck-live-generic.json` |
| Healthcheck MinIO opt-in | same + `--minio-readiness` | **exit 1**, `failures: ["minio-readiness"]` (Moto 404), `s3: healthy` — `evidence/healthcheck-live-minio-enabled.json` |
| Review-finding regression tests (F-01/F-02/F-03/F-07/F-09) | Targeted Python unittest; `pnpm --filter @paper-viewer/web exec vitest run lib/http/request-body.test.ts lib/logging/http.test.ts 'app/api/internal/agent/tools/[toolName]/route.test.ts'`; `pnpm --filter @paper-viewer/core exec vitest run tests/upload-validation.test.ts` | **33 Python passed; 30 targeted web passed (3 files); 17 core passed** |

### Skipped tests
- Web: 556 skipped tests (existing DB/provider/optional-feature gates; same skip class as baseline; targeted PostgreSQL suites were run separately with disposable DB URLs).
- Packages DB: 205 skipped (require external DB env URLs or optional providers; targeted suites run separately).
- Full release-critical Playwright suite was not rerun; only the Admin security/overflow and workspace-isolation specs relevant to this remediation and regression checks were executed. CI remains authoritative for the full matrix.

## 6. Cross-cutting security review

1. **AQ-01 Admin authorization regression remains passing:** `tests/admin-security-regression.spec.ts` (including unauthorized HTML/RSC canary checks, API authorization matrix, session expiry/suspension/revocation/demotion, CSRF, audit recording) passed within the 15/15 Admin Playwright run.
2. **IV-01 overflow regression remains passing:** `tests/admin-overflow-regression.spec.ts` passed in the same run.
3. **IV-02 provider pagination regression remains passing:** Admin provider pagination tests passed in `admin-security-regression.spec.ts` and `apps/web/lib/admin/service.test.ts`.
4. **Workspace isolation remains intact:** `tests/workspace-isolation.spec.ts` 12/12 passed; no authorization, workspace-context, PlatformAdmin, session, CSRF, private-file authorization or audit-integrity logic was weakened.
5. **Request stream semantics:** no route body is consumed by `proxy.ts`; API routes bypass Next proxy cloning so body streams reach route readers; bounded readers request cancellation immediately and bound the wait to 100 ms; live partial-body tests prove early 413 without waiting for body completion; 12 MiB upload proves no 10 MiB framework truncation.
6. **PDF validation/orphans:** invalid uploads never call storage or Prisma; `validatePdfUpload` now requires bytes (metadata-only path removed); storage failures do not mutate DB; DB transactions roll back; existing content-addressed object-retention policy is preserved and documented; other PDF ingestion paths are tracked separately as F-05 and not claimed as validated.
7. **S3 credential handling:** no credentials, Authorization headers, or signed URLs appear in healthcheck output; tests assert access key/signing value/Authorization/signature redaction; no root/global credentials required; redirects are never followed so credentials are not forwarded; IPv6 path-style Host/canonical host is bracketed and virtual-hosted IPv6 is rejected explicitly.
8. **API correlation/CSP:** all API route handlers run through centralized correlation (`withApiCorrelation` or `withRequestLogging`) using normalized/generated ids; Agent tool gateway no longer trusts raw `x-request-id` or unnormalized body `requestId`; API responses receive correlation headers and active-content CSP while pages keep the per-request nonce CSP; static security headers remain for both.
9. **No unrelated changes:** AUD-03/AUD-05/AUD-06/AUD-07/AUD-08 and other prior residuals are out of scope for this PR and remain unchanged; F-05 is recorded as a separate tracked finding.

## 7. Remaining risks and explicitly unverified production conditions

- **Unverified target AWS S3:** AUD-04 was verified against deterministic AWS-compatible HTTP responses and Moto, not live AWS. Before production acceptance, run `deploy/scripts/healthcheck.py` against the real target `S3_ENDPOINT`/bucket with the bucket-scoped identity (see `S3-HEALTHCHECK-COMPATIBILITY.md` §5).
- **Unverified live MinIO/Compose first-use:** Docker is unavailable locally; Compose startup behavior was not re-executed. `docker-compose.prod.yml` healthchecks were not changed; CI Deployment smoke remains the authoritative Compose check.
- **API correlation/CSP trade-off:** excluding `/api/*` from `proxy.ts` preserves static security headers and page CSP/correlation; API correlation is now provided centrally at the route layer (`withApiCorrelation`/`withRequestLogging`) and active-content API responses get a restrictive CSP. Page responses keep the per-request nonce CSP; JSON/PDF/CSV/SSE/image API responses intentionally do not carry the page nonce CSP.
- **Full release-critical Playwright suite** was not rerun locally (only the 27 relevant Admin + workspace-isolation tests); full CI matrix remains required before merge/release.
- **PDF signature gate and F-05:** not a full PDF parser; leading junk within 1 KiB, header-only files and embedded `%PDF-x.y` headers are tolerated as documented. Other PDF ingestion paths (arXiv download, PDF snapshot fetch, legacy migration) still do not validate actual PDF bytes; tracked separately as F-05 (pre-existing, not expanded in this PR).
- **Existing content-addressed retention:** objects written before later metadata failure are retained by design; rejected uploads never write objects.
- **Healthcheck implementation:** stdlib SigV4 `HeadBucket` rather than a Python SDK dependency; respects the same `S3_*` configuration as the app; operator must ensure the bucket-scoped identity has `HeadBucket`/`ListBucket` permission. Redirects are not followed; virtual-hosted-style requests with IPv6 endpoint literals are rejected (use path-style). DNS resolver timeout remains outside `urllib` socket timeout.
- **Cancellation bound:** oversized-request cancellation wait is capped at 100 ms; cancellation is still requested immediately, and a late cancel settlement is handled without unhandled rejection.
- **Other audit findings** (AUD-03, AUD-05, AUD-06, AUD-07, AUD-08) are not addressed by this PR.

## 8. Independent PR #62 review findings closure (F-01–F-09)

The independent review report is preserved unchanged as historical evidence at `INDEPENDENT-PR-62-REVIEW.md`. The findings below were re-mediated on the same branch without merging PR #62.

| Finding | Severity | Disposition | Evidence |
|---|---|---|---|
| **F-01** | High | **FIXED** — S3 and `http_json` probes use `_NO_REDIRECT_OPENER` (`_NoRedirectHandler.redirect_request` returns `None`); redirects are never followed, original method is preserved, 301/302/303/307/308 with `Location` classify as `misconfigured`, redirect targets are never contacted, and SigV4/API-key headers are not forwarded. Qdrant uses the same `http_json` no-redirect path. | `deploy/scripts/healthcheck.py`; tests `test_redirects_with_location_are_not_followed_or_forwarded`, `test_http_json_does_not_follow_redirects_or_forward_api_key`, `test_qdrant_redirect_is_not_healthy_and_target_is_not_contacted`; Python suite 33 passed. |
| **F-02** | Medium | **FIXED** — `/api/*` remains excluded from `proxy.ts`; centralized `withApiCorrelation` wrapper in `apps/web/lib/logging/http.ts` applied to 261 API method exports across 193 files (11 existing `withRequestLogging` exports across 11 files remain; 272 exports total, 0 unwrapped), normalizing inbound `x-request-id`/trace ids via shared `requestContextFromHeaders` and returning consistent `x-request-id`/`x-trace-id`/`traceparent`; Agent tool gateway uses the wrapper context id for HTTP correlation and normalizes an optional body `requestId` as the gateway idempotency key; active-content API responses (HTML/XML/SVG/JS) receive restrictive CSP; page vs API header difference documented. | `apps/web/lib/logging/http.ts`, route exports under `apps/web/app/api/**/route.ts`, `apps/web/app/api/internal/agent/tools/[toolName]/route.ts`, `apps/web/proxy.ts`, `apps/web/next.config.mjs`; tests `lib/logging/http.test.ts`, agent route test; targeted web tests passed (see §5). |
| **F-03** | Low | **FIXED** — IPv6 path-style endpoints use bracketed `Host`/URL authority and SigV4 canonical host (`[::1]:9000`); virtual-hosted IPv6 is rejected in `parse_s3_config` with a clear `HealthcheckConfigError` and guarded in `build_s3_head_bucket_request`; IPv4/DNS signing unchanged and known-answer verified. | `deploy/scripts/healthcheck.py`; tests `test_path_style_ipv6_endpoint_uses_bracketed_host`, `test_virtual_hosted_ipv6_endpoint_is_rejected_explicitly`, `test_sigv4_signature_matches_known_answer_vectors`. |
| **F-04** | CI-blocking | **FIXED** — removed clear-text credential fixture writes from `deploy/scripts/test_healthcheck.py`; env-file parsing uses non-sensitive values; `main` redaction/exit-code tests patch `load_env` in memory; no hard-coded production-like credentials remain. On implementation commit `4991f216e2de1f8635e62bc6dfe002c9d01722fe`, all nine required checks passed, including CodeQL run `50644635254` and the GitHub code-scanning `CodeQL` check (`156272682073`), with zero open code-scanning alerts. | `deploy/scripts/test_healthcheck.py`; Python suite 33 passed; `py_compile` exit 0; GitHub checks on exact head green. |
| **F-05** | Medium (pre-existing, out of scope of PR #62) | **FIXED IN FOLLOW-UP** — arXiv download (`apps/web/app/api/papers/[paperId]/download/route.ts`), PDF snapshot (`apps/web/lib/pdf-snapshot.ts`) and legacy migration (`apps/web/lib/legacy-migration.ts`) now validate downloaded bytes with the canonical `validatePdfBytes` signature/size gate before `storePrivatePdf`; rejected content is not persisted and legacy sources are preserved. Resolved in the v0.1.0 release-readiness follow-up PR. | `PDF-REPLACEMENT-VALIDATION.md` §5; `RELEASE-BLOCKER-REGISTER.md` tracked findings; `V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`. |
| **F-06** | Low | **FIXED** — `validatePdfUpload` now requires `bytes: Uint8Array` (metadata-only path removed) with runtime guard `PDF content is required.`; signature/version gate limitations (header-only and embedded-header acceptance) explicitly tested and documented. | `packages/core/src/upload-validation.ts`; `packages/core/tests/upload-validation.test.ts` 17 passed; core suite 250 passed. |
| **F-07** | Low | **FIXED** — added redirect-with-`Location` cases (301/302/303/307/308, no target contact, no credential forwarding, method preservation), known-answer SigV4 signature vectors (path-style, virtual-hosted, IPv6), and IPv6 path-style/virtual-hosted tests. | `deploy/scripts/test_healthcheck.py`; Python suite 33 passed. |
| **F-08** | Low | **FIXED** — final documentation reconciliation: 104 files/110 calls `readJsonBody`, 11 files/11 calls `readFormDataBody`, 1 file/1 call `readTextBody`, 113 route files using shared readers (3 use more than one); 112 of those 113 changed in this PR (only `papers/ingest` unchanged); full PR route diff: 196 of 201 `apps/web/app/api/**/route.ts` changed and 5 unchanged (all `withRequestLogging`-only); 261 `withApiCorrelation` exports across 193 files + 11 `withRequestLogging` exports across 11 files = 272 HTTP-method exports, 0 unwrapped; `request.body` wording corrected to exclude the bounded reader itself. | Tracked-file enumeration (`git ls-files` + Python regex counts) and `git diff --name-only 1eaa89b..ebf1d6b`; updated documentation. |
| **F-09** | Low | **FIXED** — bounded cancellation `cancelReaderWithTimeout` (100 ms) used for JSON/text and multipart source cancellation and bounded-stream cancel; a stalled underlying `cancel()` cannot delay 413 indefinitely, cancellation is still requested immediately, late rejection is handled, and timer is cleared on settlement. | `apps/web/lib/http/request-body.ts`; tests `returns 413 promptly when the underlying cancel() never settles` and `returns 413 promptly when multipart source cancellation never settles`; targeted web tests passed. |
