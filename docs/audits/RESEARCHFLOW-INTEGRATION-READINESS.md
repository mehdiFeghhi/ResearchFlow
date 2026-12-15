# ResearchFlow — Integration Readiness and Staged Consolidation Plan

**Date:** 2026-12-15
**Purpose:** prepare the next milestone to consolidate ResearchFlow into one coherent product **without merging to `main` in this milestone**.

## 1. Branch ancestry (verified with `git merge-base --is-ancestor`)

| Branch / ref | HEAD | Relation to `feat/platform-product-milestone` |
|---|---|---|
| `main` / `origin/main` | `d4f2578beaf88da2fcb9de9c9b729131abda5b71` | Ancestor; untouched in this milestone |
| `feat/researchflow-experience-transformation` | `9ee1d9d01db538116d86fb6f68c86b416312228c` | Ancestor (included) |
| `feat/cinematic-research-universe` | `5c8102bb11b1db669c9cd941c5501b678be5b80c` | Ancestor (included) |
| `feat/workstation-ux-audit` | `6984b30856d054ca11ace60c77dff8f0c05e0455` | Ancestor (included) |
| `feat/m10c1-hermes-live-validation` | `b085c72df9a044977643726d9e5e498432d80ade` | Branch HEAD is an ancestor, **but its worktree has uncommitted M10-C1 files** (`context.ts`, `worker.ts`, `context.test.ts`, two scripts) not in this branch |
| `wip/m2-product-vision-docling` | `ff0436b95911db46f3b6c2e5f255042c48f24dd4` | Branch HEAD is an ancestor, **but its worktree has uncommitted WIP changes** (27 files, docs/package/schema-related) not in this branch |
| `feat/platform-product-milestone` | Completion HEAD (see §7) | Feature branch containing UX transformation, Persian carpet, platform milestone, and completion commits |

All committed feature branches are linear ancestors of `feat/platform-product-milestone`; there are **no independent committed branches needing cherry-picks**. The only unintegrated work is uncommitted WIP in the two other worktrees and the pre-existing untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` in the primary worktree.

## 2. Merge-dependency and conflict assessment

| Surface | Assessment | Integration note |
|---|---|---|
| Prisma schema/migrations | Additive, ordered: `20261215112030_product_milestone_platform_providers_websites`, `20261215134541_website_sync_versioning`, `20261215135000_website_snapshot_access_status`, `20261215141318_website_access_sessions`; all after workstation migration `20261215000000_workstation_ux_journeys_layouts_reports`. Fresh-DB deploy and existing-DB incremental deploy both passed. | No rewrite/duplicate migrations. If WIP-m2 adds migrations later, renumber/order after these and test fresh deploy. |
| Auth/authorization | Modifies existing `User` fields/verification/login/session/workspace creation and adds platform admin role + website session ownership. No second auth/membership system. | Review `lib/workspace-context.ts`, `lib/session.ts`, `lib/platform-admin.ts`, signup/verify routes, `middleware.ts` CSP unchanged. |
| API routes | Mostly new `/api/auth/signup|verify-email|resend-verification`, `/api/profile`, `/api/providers/*`, `/api/admin/*`, `/api/webhooks/resend`, `/api/w/:ws/websites/*`, `/api/w/:ws/providers`, `/api/w/:ws/usage`; modified login/forgot/reset/bootstrap/invitations/invite accept/workspaces/reports/proxy-pdf/settings layout. | Low conflict risk if merging into unchanged main; run route tests and `pnpm -r lint`. |
| Shared UI | Modified app shell/nav, workspace switcher, settings layout/forms, journey model/atlas/experience/story, paper workspace/preview/PDF reader, provider/website components. | Keep Persian Carpet identity; do not accept generic redesign. Visual smoke + responsive matrix after merge. |
| Localization | All six catalogs now complete with identical 2,553 keys each; new namespaces merged in order. | If WIP branches add keys, regroup through `messages.test.ts`; avoid overwriting completed translations. |
| LLM Proxy | Native Anthropic/Gemini adapters + OpenAI-compatible shaping; preserves tool fields; usage/cost accounting. | Validate with local Ollama test and mock provider E2E; paid credentials still needed for live matrix. |
| WebsiteResource/Agent tools | Separate canonical website lane; no Document/Evidence duplication; `WEBSITE` Journey node; website agent tools through existing registry/gateway/policy. | No conflict with paper pipeline; website content not in Qdrant by design. |
| Time Tracking | Existing Workstation time tracking UX unchanged; Agent website refresh/annotation tools do not create human activity sessions. | Keep `activity` tests passing. |
| Docs | New reports in `docs/audits/` and spec sections 22–33; existing reports preserved. | Merge conflicts only if another branch edits same spec sections; consolidate prose, preserve both evidence sets. |
| CI workflows | `.github/workflows/ci.yml` still triggers push only for `main` and `feat/m12-private-beta` plus pull requests; `deploy-smoke.yml` similar. | Integration milestone should add the integration branch/main triggers or rely on PR checks; not changed in this milestone. |

## 3. Recommended integration strategy

Because all committed feature branches are already ancestors of `feat/platform-product-milestone`, **do not cherry-pick them** (that would duplicate commits/migrations) and **do not merge those older branches again**. Recommended staged path in the next milestone (only after explicit authorization to touch `main`):

1. Fetch/verify `origin/main` is still `d4f2578` and `origin/feat/platform-product-milestone` equals the final pushed HEAD; verify the platform worktree is clean.
2. Create a consolidation branch from `main`, e.g. `git switch -c integrate/platform-product-milestone main`, then merge `origin/feat/platform-product-milestone` with a normal merge commit (no force, no rewrite). If `main` has not moved, a fast-forward is also possible, but a merge commit records the integration point and is safer for review.
3. Run the complete verification sequence below on the consolidation branch with a disposable database.
4. Do **not** include the dirty WIP worktrees (`wip-m2`, `feat-m10c1`) in the merge. Review those diffs separately; if accepted, create dedicated follow-up branches after the integration commit, preserve their untracked files, and add new forward migrations only if needed.
5. Preserve `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` in the primary worktree (do not stage/delete it).
6. After consolidation verification is green and reviewed, fast-forward/merge `main` normally (authorized release step) and push only then. No force push.

Fallback if `main` has independent commits by then: merge `main` into the integration branch first, resolve conflicts (expected only docs/schema ordering), re-run migrations fresh and upgrade path, then complete verification.

## 4. Post-merge verification sequence

1. **Install/Generate:** `pnpm install --frozen-lockfile`, `pnpm --filter @paper-viewer/db prisma:generate`, `prisma validate`.
2. **Fresh DB migration:** create disposable PostgreSQL DB, `prisma migrate deploy`, verify 88 tables / all migrations applied; test existing-DB upgrade from pre-milestone snapshot or backup copy; check append-only audit triggers still exist.
3. **Static:** `pnpm -r lint` (4 workspaces); `pnpm --filter @paper-viewer/web build`.
4. **Unit/integration:** `pnpm -r test` (expected 200+ files/1,700+ tests, DB-gated skipped unless envs); run DB-gated suites with disposable DB as needed; run `LIVE_OLLAMA_TEST=1` for local provider; run `WEBSITE_TOOLS_TEST_DATABASE_URL` DB handler test if a DB is provided.
5. **Start production build** with test-compatible env: `SESSION_COOKIE_SECURE=false`, `EMAIL_PROVIDER=file`, `EMAIL_OUTBOX_DIR`, `LLM_KEY_ENCRYPTION_SECRET` (>=32 strong), `LLM_KEY_ENCRYPTION_VERSION=1`, optional `WEBSITE_BROWSER_RENDERING=require|auto` + `WEBSITE_BROWSER_EXECUTABLE_PATH`, and real DB URL.
6. **E2E suites:**
   - `tests/product-milestone.spec.ts` (identity/profile/admin/providers/website/Journey)
   - `tests/website-sync.spec.ts` (13-step synchronization/comparison/integrity)
   - `tests/website-session-render.spec.ts` (JS rendering/SSRF boundary/session encryption/revocation)
   - `tests/pdf-reader-completion.spec.ts`, `tests/preview-pdf.spec.ts`, `tests/pdf-zoom.spec.ts` (reader + proxy rejection)
   - `tests/journey.spec.ts`, `tests/activity-journal.spec.ts`, `tests/journey-positioning-report.spec.ts`, `tests/time-tracking-ux.spec.ts`
   - `tests/auth.spec.ts` (and other legacy suites that remain compatible; `contributions.spec.ts` local HTTP PDF fixture may need the same isolated test transport)
7. **Evidence scripts / browser QA:** rerun axe audit (23 routes), responsive route matrix, localization six-locale check, cross-browser Firefox; capture fresh screenshots under `docs/audits/screenshots/milestone-*`.
8. **Security checks:** confirm unverified access gate, platform admin denial for Workspace ADMIN, secret masking in provider/session APIs, PDF/proxy SSRF rejection, webhook signature rejection, website renderer metadata fetch blocked, no token logs.
9. **Docs:** reconcile conflict-free final reports, final HEAD hashes, test counts, known limitations, confirm `main` untouched until authorized.

### 4.1 Final verification recorded in this milestone (production build, local PostgreSQL)

- Static: `pnpm -r lint` passed for core, storage, db, web; production web build passed.
- Unit/integration: 2,102 passed / 735 skipped (253 files passed / 68 skipped). Explicit DB-backed `website-tools.db.test.ts` 2/2 passed; `LIVE_OLLAMA_TEST=1` real local Ollama test 1/1 passed.
- Browser E2E with local PostgreSQL and production server (`WEBSITE_BROWSER_RENDERING=require`): 28/28 tests passed across 10 specs (`product-milestone`, `website-sync`, `website-session-render`, `pdf-reader-completion`, `preview-pdf`, `pdf-zoom`, `journey`, `activity-journal`, `journey-positioning-report`, `time-tracking-ux`).
- Automated QA evidence: responsive 306/306 checks, zoom 40/40, axe 23 routes 0 violations/0 errors, six-locale rendered validation 60/60 with 0 issues, browser console/response errors 0, Firefox smoke 9/9, WebKit launch blocked by missing host `libavif13`.
- Migrations: `prisma validate` and fresh disposable DB `migrate deploy` passed; existing DB incremental migrations applied.
- Evidence stored in `docs/audits/validation/milestone-4/` and `docs/audits/screenshots/milestone-4/`; reports in `docs/audits/`.

## 5. Operational dependencies for deployment

- PostgreSQL with all migrations; append-only audit triggers; backup strategy.
- Private storage (S3/MinIO or Vercel Blob) for PDFs; unconfigured storage fails closed for uploads/snapshots.
- Transactional email: Resend with verified domain + SPF/DKIM/DMARC, and optional Resend webhook secret; or SMTP relay with TLS; `EMAIL_FROM` canonical.
- LLM providers: `LLM_KEY_ENCRYPTION_SECRET`/version + key rotation history; provider connections via UI/API; optional legacy `LlmConfig`/env fallback.
- Website rendering (optional): `playwright-core` installed + Chromium binary path + `WEBSITE_BROWSER_RENDERING`; all page network routes through `safeFetchUrl`.
- Agent runtime: `AGENT_ENABLED=true` with Hermes/OCI/process sandbox configuration (not enabled in this environment); website tools available through existing Tool Gateway when enabled.
- Observability: optional `LOG_DIR` for durable JSONL live monitor tail; `AUDIT_SPOOL`/drain; `METRICS_TOKEN`; reverse proxy trust settings for rate limits.
- `RESEARCHFLOW_DEPLOYMENT_MODE=production` secret validation; no `SMTP_ALLOW_INSECURE` in production.

## 6. Known integration risks / limitations to carry forward

- Real external email/pay provider validation blocked on credentials/domains.
- Paid provider prompt-cache billing evidence and live native Anthropic/Gemini calls not executed.
- Full Hermes Agent runtime E2E not executed (disabled); handler/unit/DB tests completed.
- Original Paper Review source absent; parity unproven; some advanced PDF annotation tools/mobile WebKit unverified.
- WebKit browser host dependencies missing (`libavif13`); hardware GPU browser performance unmeasured.
- Legacy historical E2E specs not all run; `contributions.spec.ts` may still rely on plain HTTP PDF fixtures.
- CI workflow branch triggers for feature/integration branches not updated.
- Dirty WIP worktrees (`wip-m2`, `feat/m10c1`) must be reviewed separately; do not merge blindly.

## 7. Git delivery state

- Branch: `feat/platform-product-milestone`
- Base at start of completion milestone: `5e76552435ab4f6852fa12c0c1f47a524b079451` (contains UX/product milestone)
- Completion commits (pushed normally to `origin/feat/platform-product-milestone`):
  - `ea2e4f60e43bbc5a66cf4079b5756452d0b6a6f9` — SMTP adapter, bounded retry, signed Resend webhooks
  - `20bcb4db45255bb5fcbbd40feb552306d5e70e94` — native Anthropic/Gemini adapters with tool/cache usage
  - `4b197708a0b1a895332826a563fc1feb5d0a0a34` — immutable website synchronization/change detection/comparison
  - `fdbc35db849ea66723c87a1f9d72019e88b63a77` — Agent website research tools/untrusted boundaries
  - `c0f26900c976aa0510af99836a206607b40d5876` — isolated JS website capture + encrypted user-owned access sessions
  - `33c4e2cbd43039d4c85bed8ea2eab45633ea0400` — PDF reader completion + secure test fixtures
  - `83635cb191fe043ba1ad96f26d9af94ce03e9f5c` — complete six-locale catalogs + axe accessibility fixes
  - final docs/QA commit (includes six-locale German heading fix, browser-render conditional metadata/embed-block integration, responsive settings fixes, deterministic time-tracking assertion, reports, spec sections 31–32, screenshots and validation evidence): see final delivery / `git log -1`; exact HEAD is reported in the completion delivery and `git rev-parse feat/platform-product-milestone`.
- Final completion HEAD: see final delivery message / `git rev-parse feat/platform-product-milestone`. `main` remains `d4f2578beaf88da2fcb9de9c9b729131abda5b71`, untouched; no merge into main; the primary worktree's pre-existing untracked consolidation report remains preserved.


## 8. Final completion and authorized main integration execution (2026-12-15)

This section records execution of the staged plan above after explicit authorization to merge into `main`.

- **Product feature HEAD (pushed):** `feat/platform-product-milestone` at `96767dad9493d7baf2d163d55eea81de342b4ce8`. Completion commits since the prior milestone:
  - `583ba4ee1b52fa51d87c61b9e6ec232c5abe60e0` — workspace settings/member UI, Journey edit/archive/path editing, admin resend/session revocation/workspace detail/health email, website snapshot-bound reports and Markdown export, localization/error/not-found/no-access/usage/tool labels, migration `20261216090000_admin_session_revocation`, product completion E2E.
  - `a15aea6e3e9b6cac6ee706dc86678fb52a1ac3ab` — Hermes plugin website tools (v1.4.0, 36 tools), gateway website report/note binding, process-driver memory/skills config parity, CI website-tools DB env, real local Hermes evidence.
  - `f75e07d9a44316e50571a560cf48236f06de0954` — Enter/Space dropdown selection, synchronous deliverable draft reset/keyed form, shared stable-test navigation fixture and legacy fixture/selector stabilization.
  - `dfacaaf41707e9a02589faa3593a9ddcbdb59598` — final completion reports, spec sections 32–33, milestone-5 QA evidence and 31 screenshots.
  - `96767dad9493d7baf2d163d55eea81de342b4ce8` — narrow `.gitignore` exceptions and tracked Admin logs page/API source routes that the broad `**/logs/` pattern had excluded.
  - `b07807b7c05e3d8457dae6c24b3a91a1aa8c5f88` — CI fixes after first PR run: host-or-subdomain matching for medium/substack/arxiv with lookalike-host tests, and dropping `WebsiteAnnotation.visibility` before dropping `Visibility` in the destructive P3-T01 upgrade fixture.
- **Integration branch:** `integrate/platform-product-milestone` created from `origin/main` (`d4f2578beaf88da2fcb9de9c9b729131abda5b71`), with normal merge commits `663d5a891773be8c5f6857c48d7d9e9ffee5fdfc` and `5cfca47b92264374950268d0a01668ebbfe0f6ce`. No force-push, reset, clean, or history rewrite was used.
- **Post-merge validation on the merged tree:**
  - Frozen install and Prisma generate/validate passed.
  - Fresh disposable DB: all 80 migrations applied, 88 tables, schema diff clean. Upgrade from the 74-migration `main` baseline to 80 migrations succeeded with schema diff clean.
  - `pnpm -r lint` passed.
  - `pnpm -r test`: **2,102 passed / 736 skipped** (253 files passed / 68 skipped): storage 2/2, core 246/246, db 110 passed/205 skipped, web 1,744 passed/531 skipped.
  - Explicit DB-gated checks: website tools 2/2, Agent actions 14/14; `LIVE_OLLAMA_TEST=1` 1/1.
  - Production build passed and now includes `/admin/logs` and `/api/admin/logs`.
  - Canonical Chromium E2E: **41/41 passed** across 13 specs (`product-milestone`, `product-completion`, `website-sync`, `website-session-render`, `pdf-reader-completion`, `preview-pdf`, `pdf-zoom`, `journey`, `journey-positioning-report`, `activity-journal`, `time-tracking-ux`, `members-page`, `task-draft-safety`).
  - Refreshed milestone-5 QA on the merged build: responsive 324/324 checks, zoom 48/48, axe 27 routes (22 English + 5 Persian RTL) 0 violations/0 errors, localization 78/78 route-locale checks with 0 issues, browser console/response errors 0, Firefox 11/11 route checks (one expected SSE navigation-abort console entry when leaving `/admin/monitor`), 31 screenshots; WebKit launch remains host-blocked by missing `libavif13`.
- **Authorized release merge:** direct pushes to `main` were declined by the repository ruleset (PR required + 8 required checks). PR #23 was opened from `integrate/platform-product-milestone` to `main`, fixed the CI-surfaced upgrade fixture/CodeQL findings forward in `b07807b`, passed all 8 required checks plus CodeQL on final head `0bb3796`, and merged normally with merge commit `7e86b8e1cee1441194c16a41a23466f54efc6b1a`. Local `main` was synchronized to `origin/main` and verified equal in tree to the validated integration branch; final hashes are verified with `git merge-base --is-ancestor`, remote ref checks and clean-worktree checks.
- **Preserved unrelated work:** other worktrees (`feat-cinematic-universe`, `feat-experience-transformation`, `feat-m10c1`, `wip-m2`, `workstation-ux`) and the primary checkout's pre-existing untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` were left untouched. Dirty M10-C1/WIP-m2 changes remain unmerged and require separate review.
