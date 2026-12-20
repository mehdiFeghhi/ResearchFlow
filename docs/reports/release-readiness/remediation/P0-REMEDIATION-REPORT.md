# ResearchFlow v0.1.0 — P0 Release Blocker Remediation Report

**Date:** 2026-12-20
**Base commit:** `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9` (`origin/main`)
**Remediation branch:** `fix/p0-release-blockers`
**Scope:** AUD-01 (chunked request bodies bypass limits), AUD-02 (replacement PDF metadata-only validation), AUD-04 (S3 healthcheck assumes MinIO endpoint).
**Companion documents:** [`REQUEST-BODY-LIMITS.md`](./REQUEST-BODY-LIMITS.md), [`PDF-REPLACEMENT-VALIDATION.md`](./PDF-REPLACEMENT-VALIDATION.md), [`S3-HEALTHCHECK-COMPATIBILITY.md`](./S3-HEALTHCHECK-COMPATIBILITY.md), [`RELEASE-BLOCKER-REGISTER.md`](../RELEASE-BLOCKER-REGISTER.md), and `evidence/`.

---

## 1. Final verdicts

| Finding | Verdict | Summary |
|---|---|---|
| **AUD-01** | **PASS** | Centralized route-specific limits + streaming-aware bounded readers cover every inbound request parsing path; API routes bypass Next.js proxy body cloning so partial/chunked oversized bodies are rejected early without framework buffering or large-upload truncation; regression + live HTTP tests pass. |
| **AUD-02** | **PASS** | Replacement upload validates actual bytes with `%PDF-` + `digit.digit` signature gate before storage/DB; invalid HTML/truncated/wrong-MIME/oversized content rejected with no persistence; valid replacement, SHA-256/byte-length, read-back and DB concurrency tests pass. |
| **AUD-04** | **PASS** | Generic S3 healthcheck uses authenticated bucket-scoped SigV4 `HeadBucket` compatible with AWS S3, MinIO, Moto and other S3 services; MinIO `/minio/health/ready` is explicit opt-in; redaction, classification, timeouts, exit codes and tests pass. |

**Overall remediation verdict: CONDITIONAL PASS.**

The three findings are fixed and covered by regression tests. The condition is explicit and outside isolated code remediation: live target-environment verification against real AWS S3 (and a real MinIO/Compose deployment) was not performed in this environment (no target credentials/infrastructure; Docker unavailable). Moto and deterministic HTTP-server tests do not claim AWS production verification.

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
- **Implementation:** centralized limits in `apps/web/lib/http/body-limits.ts`; streaming-aware `readJsonBody`, `readFormDataBody`, `readTextBody` in `apps/web/lib/http/request-body.ts`; all API route parsing paths (99 files/calls) and the agent LLM proxy migrated; malformed `Content-Length` safely rejected; 413 consistent; optional-body routes preserve empty-body behavior; API routes excluded from `proxy.ts` matcher so Next receives the original stream and route readers enforce early declared + actual-byte limits; proxy declared check retained as defense-in-depth.
- **Evidence:** `REQUEST-BODY-LIMITS.md`, `evidence/web-vitest.txt`, `evidence/live-http-chunked-checks.txt`.

### AUD-02 — Replacement PDF validation
- **Root cause:** `/api/w/[workspaceId]/files` called `validatePdfUpload` without `bytes`, so only extension/MIME/size metadata were checked; signature helper also accepted malformed `%PDF-` prefixes.
- **Implementation:** route passes actual bytes and pre-checks `file.size`; shared validator requires `%PDF-` followed by `digit.digit` within first 1 KiB (existing tolerance) and rejects empty/oversized/HTML/arbitrary/malformed content before storage/DB; preserves SHA-256, byte length, privacy verification and replacement metadata behavior.
- **Evidence:** `PDF-REPLACEMENT-VALIDATION.md`, `evidence/core-storage-vitest.txt`, `evidence/live-http-chunked-checks.txt`, `evidence/targeted-db-vitest.txt`.

### AUD-04 — S3 healthcheck compatibility
- **Root cause:** `deploy/scripts/healthcheck.py` unconditionally probed `${S3_ENDPOINT}/minio/health/ready`, failing for AWS S3/Moto/other S3-compatible endpoints.
- **Implementation:** generic authenticated bucket-scoped SigV4 `HeadBucket` using existing `S3_*` config (endpoint/region/bucket/path-style/credentials), bounded timeouts, safe classification/detail without credentials or signed URLs, exit codes 0/1/2; MinIO readiness check is opt-in (`--minio-readiness` or `MINIO_HEALTHCHECK=true`) with URL override; Compose MinIO/app healthchecks unchanged; docs/env examples updated.
- **Evidence:** `S3-HEALTHCHECK-COMPATIBILITY.md`, `evidence/python-unittest.txt`, `evidence/healthcheck-live-generic.json`, `evidence/healthcheck-live-minio-enabled.json`, `evidence/healthcheck-moto-run.txt`.

## 4. Files changed (summary)

- **New shared modules/tests:** `apps/web/lib/http/body-limits.ts`, `apps/web/lib/http/request-body.ts` (expanded), `apps/web/lib/http/request-body.test.ts`, `apps/web/lib/http/proxy-body-limit.test.ts`, `apps/web/app/api/auth/signup/route.test.ts`, `apps/web/app/api/auth/verify-email/route.test.ts`, `apps/web/app/api/w/[workspaceId]/activity/presence/route.test.ts`, `deploy/scripts/test_healthcheck.py`.
- **API routes migrated to bounded readers:** all route handlers under `apps/web/app/api/**` that parse JSON/form/text bodies (including auth/bootstrap/invitations, papers/comments/annotations, settings, providers, workspace routes, and agent routes); `apps/web/lib/agent/llm-proxy.ts` and `apps/web/lib/agent/errors.ts` (`PAYLOAD_TOO_LARGE` 413).
- **Security-sensitive edits:** `apps/web/proxy.ts` (matcher excludes `/api/*`; declared check retained as defense-in-depth), `apps/web/app/api/w/[workspaceId]/files/route.ts` (actual bytes validation), `apps/web/app/api/papers/route.ts` (bounded multipart/JSON), `apps/web/app/api/webhooks/resend/route.ts` (bounded text), `packages/core/src/upload-validation.ts` (signature version check), `deploy/scripts/healthcheck.py` (generic S3 HeadBucket + opt-in MinIO readiness).
- **Docs/config:** `.env.example`, `deploy/env/production.env.example`, `docs/operations/OPERATIONS-GUIDE.md`, new `docs/reports/release-readiness/remediation/` documents and evidence, new `docs/reports/release-readiness/RELEASE-BLOCKER-REGISTER.md`.
- **Tests updated:** `apps/web/app/api/auth/login/route.test.ts`, `apps/web/app/api/papers/route.test.ts`, `apps/web/app/api/w/[workspaceId]/files/route.test.ts`, `packages/core/tests/upload-validation.test.ts`.

The complete path list is available in the PR diff and `evidence/files-changed.txt`.

## 5. Verification results

| Area | Command | Result |
|---|---|---|
| Web unit/integration | `pnpm --filter @paper-viewer/web exec vitest run --reporter=dot` | **234 files passed / 55 skipped; 1,959 passed / 556 skipped (2,515 total)** — `evidence/web-vitest.txt` |
| Core | `pnpm --filter @paper-viewer/core exec vitest run --reporter=dot` | **25 files passed; 249 passed** — `evidence/core-storage-vitest.txt` |
| Storage | `pnpm --filter @paper-viewer/storage exec vitest run --reporter=dot` | **2 files passed; 2 passed** |
| Targeted PostgreSQL integration | `PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL=… ADMIN_QA_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/paper-file-replacement.db.test.ts lib/admin/invitation-concurrency.db.test.ts lib/admin/service.test.ts --reporter=dot` | **3 files passed; 34 passed** (includes Admin invitation concurrency, replacement DB constraints, Admin pagination/service) — `evidence/targeted-db-vitest.txt` |
| Packages DB suite | `pnpm --filter @paper-viewer/db exec vitest run --reporter=dot` | **17 files passed / 16 skipped; 110 passed / 205 skipped** — `evidence/packages-db-vitest.txt` |
| Deployment/Python tests | `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` | **25 passed** (15 healthcheck + existing backup/restore/image-policy) — `evidence/python-unittest.txt` |
| Typecheck/compile | `pnpm --filter @paper-viewer/web lint`; core `tsc --noEmit`; `python3 -m py_compile deploy/scripts/healthcheck.py deploy/scripts/test_healthcheck.py` | **all exit 0** — `evidence/typecheck-and-compile.txt` |
| Production build | `pnpm --filter @paper-viewer/web build` | **exit 0; no warnings/errors** — `evidence/production-build.txt` |
| Live production server (Next 16.5.3, isolated PostgreSQL, Moto) | Python HTTP client against `http://127.0.0.1:3100` | Partial declared 100 MB body (1 KB sent) → 413 in ~0.02 s; partial chunked 20 KB chunk (no end chunk) → 413 in ~0.01 s; oversized chunked signup/login/verify/bootstrap/workspace → 413; within-limit login 303, workspace presence 200; 12 MiB PDF upload accepted untruncated; invalid replacement PDFs → 400; valid replacement 1 MiB → 200 and read-back SHA-256 matches; unauthenticated download → 401 — `evidence/live-http-chunked-checks.txt` |
| Playwright Admin security + IV-01/IV-02 | `E2E_BASE_URL=… E2E_CHROMIUM_PATH=/usr/bin/google-chrome pnpm --filter @paper-viewer/web exec playwright test tests/admin-security-regression.spec.ts tests/admin-overflow-regression.spec.ts --workers=1` | **15 passed, 0 failed** — `evidence/playwright-admin.txt` |
| Playwright workspace isolation | `… playwright test tests/workspace-isolation.spec.ts --workers=1` | **12 passed, 0 failed** — `evidence/playwright-workspace-isolation.txt` |
| Healthcheck live generic | `python3 deploy/scripts/healthcheck.py --env-file … --app-url http://127.0.0.1:3100 --skip-systemd` | **exit 0**, `ok: true`, `s3: healthy`, `minio-readiness: disabled` — `evidence/healthcheck-live-generic.json` |
| Healthcheck MinIO opt-in | same + `--minio-readiness` | **exit 1**, `failures: ["minio-readiness"]` (Moto 404), `s3: healthy` — `evidence/healthcheck-live-minio-enabled.json` |

### Skipped tests
- Web: 556 skipped tests (existing DB/provider/optional-feature gates; same skip class as baseline; targeted PostgreSQL suites were run separately with disposable DB URLs).
- Packages DB: 205 skipped (require external DB env URLs or optional providers; targeted suites run separately).
- Full release-critical Playwright suite was not rerun; only the Admin security/overflow and workspace-isolation specs relevant to this remediation and regression checks were executed. CI remains authoritative for the full matrix.

## 6. Cross-cutting security review

1. **AQ-01 Admin authorization regression remains passing:** `tests/admin-security-regression.spec.ts` (including unauthorized HTML/RSC canary checks, API authorization matrix, session expiry/suspension/revocation/demotion, CSRF, audit recording) passed within the 15/15 Admin Playwright run.
2. **IV-01 overflow regression remains passing:** `tests/admin-overflow-regression.spec.ts` passed in the same run.
3. **IV-02 provider pagination regression remains passing:** Admin provider pagination tests passed in `admin-security-regression.spec.ts` and `apps/web/lib/admin/service.test.ts`.
4. **Workspace isolation remains intact:** `tests/workspace-isolation.spec.ts` 12/12 passed; no authorization, workspace-context, PlatformAdmin, session, CSRF, private-file authorization or audit-integrity logic was weakened.
5. **Request stream semantics:** no route body is consumed by `proxy.ts`; API routes bypass Next proxy cloning so body streams reach route readers; bounded readers cancel sources on limit; live partial-body tests prove early 413 without waiting for body completion; 12 MiB upload proves no 10 MiB framework truncation.
6. **PDF validation/orphans:** invalid uploads never call storage or Prisma; storage failures do not mutate DB; DB transactions roll back; existing content-addressed object-retention policy is preserved and documented.
7. **S3 credential handling:** no credentials, Authorization headers, or signed URLs appear in healthcheck output; tests assert access key/secret/Authorization/signature redaction; no root/global credentials required.
8. **No unrelated changes:** AUD-03/AUD-05/AUD-06/AUD-07/AUD-08 and other prior residuals are out of scope for this PR and remain unchanged.

## 7. Remaining risks and explicitly unverified production conditions

- **Unverified target AWS S3:** AUD-04 was verified against deterministic AWS-compatible HTTP responses and Moto, not live AWS. Before production acceptance, run `deploy/scripts/healthcheck.py` against the real target `S3_ENDPOINT`/bucket with the bucket-scoped identity (see `S3-HEALTHCHECK-COMPATIBILITY.md` §5).
- **Unverified live MinIO/Compose first-use:** Docker is unavailable locally; Compose startup behavior was not re-executed. `docker-compose.prod.yml` healthchecks were not changed; CI Deployment smoke remains the authoritative Compose check.
- **API proxy correlation trade-off:** excluding `/api/*` from `proxy.ts` preserves static security headers and page CSP/correlation, and wrapped API routes still emit correlation headers; unwrapped API responses no longer receive proxy-injected `x-request-id`/`traceparent`. This is an explicit observability trade-off to avoid Next body buffering/truncation.
- **Full release-critical Playwright suite** was not rerun locally (only the 27 relevant Admin + workspace-isolation tests); full CI matrix remains required before merge/release.
- **PDF signature gate:** not a full PDF parser; leading junk within 1 KiB and embedded `%PDF-x.y` are tolerated as before; malformed headers/truncated headers are rejected.
- **Existing content-addressed retention:** objects written before later metadata failure are retained by design; rejected uploads never write objects.
- **Healthcheck implementation:** stdlib SigV4 `HeadBucket` rather than a Python SDK dependency; respects the same `S3_*` configuration as the app; operator must ensure the bucket-scoped identity has `HeadBucket`/`ListBucket` permission.
- **Other audit findings** (AUD-03, AUD-05, AUD-06, AUD-07, AUD-08) are not addressed by this PR.
