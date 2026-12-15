# ResearchFlow — Final Product Completion Audit

**Date:** 2026-12-15
**Branch:** `feat/platform-product-milestone`
**Scope:** full product completion, deep validation, stabilization and release integration preparation.

## Verdict

**PASS WITH DOCUMENTED LIMITATIONS** for in-repository product completion and validation. External credential/hardware/runtime blockers are listed explicitly in §5.

## 1. What was inspected

The actual source, Prisma schema and 80 migrations, 191 API route handlers, 43 page routes, UI components, localization catalogs, Agent/Hermes plugin, test suites and real browser behavior were inspected. The product was exercised against a production build, local PostgreSQL, Qdrant, Redis and Ollama, and through real Chromium/Firefox browser sessions.

## 2. Gaps found and closed in this completion pass

| # | Area | Gap found | Fix delivered | Evidence |
|---|---|---|---|---|
| 1 | Workspace lifecycle | Rename/archive/restore/delete APIs existed but had no UI; archived workspaces were hard to recover | Added `/w/[workspaceId]/settings` with owner-only rename, archive/restore, typed-confirmation delete, member/general links and archived read-only notice; linked from switcher/profile | `product-completion.spec.ts`, responsive/zoom/axe evidence |
| 2 | Members settings | Page rendered duplicate member/invitation lists and `MembersManager` used hardcoded English; admins saw controls the API would refuse | Consolidated to one SSR-rendered localized manager, owner-only roles/removal, admin invitation revocation, duplicate self-named email fixed | `members-page.spec.ts`, `product-completion.spec.ts`, 6-locale catalogs |
| 3 | Research Journey | Journey rename/describe/archive/restore and path rename/recolor were API-only | Wired Journey edit/archive controls in selector and path edit/color form in manage view; localized all 6 locales | `product-completion.spec.ts`, `journey*.spec.ts` |
| 4 | Admin Console | Duplicate `h1` on every admin route; no invitation resend; no session revocation without suspension; no workspace detail | Single page `h1`; resend issues fresh token and revokes old link; session revoke action; workspace detail with memberships/counts/audit; email health check | `product-completion.spec.ts`, 27-route axe |
| 5 | Website reports | Website snapshots could be read/annotated, but a human could not create a report bound to a website snapshot; report Markdown export absent | Added snapshot-bound report creation form; reports page links website-bound reports back to canonical resource; added Markdown copy/download | `product-completion.spec.ts` (combined PDF+Website Journey) |
| 6 | Agent/Hermes | Gateway had website tools but Hermes plugin did not register them; `create_report_draft` advertised website binding but ignored it; process sandbox ignored memory/skills enable flags | Added six website tools to plugin manifest/schemas; implemented gateway website report/note binding; honored memory/skills flags in process driver; localized tool labels | Plugin 11 tests, DB handler test 14/14, real local Hermes run evidence |
| 7 | Keyboard/UI | Library filter dropdown accepted arrow keys but Enter/Space did not choose an option | Added Enter/Space activation with navigation | `library-filters.spec.ts` arrow/Enter scenario |
| 8 | Task draft safety | Deliverable draft was cleared only in a post-paint effect and could remain visible after task switch | Synchronous layout effect reset + keyed deliverable form; deterministic URL wait in spec | `task-draft-safety.spec.ts` 8/8 |
| 9 | Localization | Usage table headers hardcoded English; project/activity error boundaries and no-access/not-found pages hardcoded English; `Tool` labels for website tools missing; browser title stayed "Paper Viewer" | Added all keys to six complete catalogs (2,705 flattened keys per locale), localized metadata/errors/not-found/no-access; tool labels localized | `messages.test.ts` 13/13; 78/78 rendered locale checks |
| 10 | Error/reliability | No root error/not-found page; no admin workspace detail; SSE monitor console-abort noise documented | Added localized `app/error.tsx`, `app/not-found.tsx`; workspace detail; SSE abort documented as expected navigation behavior | Build, axe, responsive, console audit |
| 11 | CI/DB coverage | CI DB-gated environment omitted website tool handler DB suite | Added `WEBSITE_TOOLS_TEST_DATABASE_URL` to CI DB test environment | `.github/workflows/ci.yml` |
| 12 | Packaging/admin logs (found during integration) | Broad `**/logs/` ignore rule excluded `app/admin/logs/page.tsx` and `app/api/admin/logs/route.ts` from commits, so a fresh checkout/build lacked the Admin logs surface and Link prefetch stalled | Added narrow `.gitignore` source exceptions and tracked both files (`96767da`) | Fresh integration build lists `/admin/logs` and `/api/admin/logs`; 7/7 admin/product-completion specs passed; 41/41 canonical E2E passed |

## 3. Canonical architecture confirmation

- No second User, Workspace, Project, Journey, LibraryResource, ReadingReport, Provider or Document model was introduced.
- The only schema change is additive: `AuditAction.USER_SESSIONS_REVOKED` migration `20261216090000_admin_session_revocation`.
- Journey remains distinct from Knowledge Graph; PDF/website lanes remain canonical (`Document`/`Evidence` for papers, `WebsiteResource`/`WebsiteSnapshot` for websites); website snapshots are not silently forced into paper retrieval.
- All privileged authorization remains server-side (workspace membership, ownership, platform role separation, destination-bound encrypted credentials, SSRF/XSS protections).
- Progress/annotations/reports preserve snapshot provenance; website report creation binds immutable snapshot IDs.

## 4. Validation summary

- `pnpm -r lint`: pass (4 workspaces).
- `pnpm -r test`: 2,102 passed / 736 skipped (253 files passed / 68 skipped).
- Explicit DB-gated tests: `website-tools.db.test.ts` 2/2; `agent-actions.db.test.ts` 14/14; `LIVE_OLLAMA_TEST=1` 1/1.
- Fresh disposable DB: 80 migrations applied, 88 tables, schema diff clean, 43 Triggers present.
- Canonical Chromium E2E: 41/41 across 13 specs (product-milestone, product-completion, website-sync, website-session-render, pdf-reader-completion, preview-pdf, pdf-zoom, journey, journey-positioning-report, activity-journal, time-tracking-ux, members-page, task-draft-safety).
- Real browser QA: responsive 324/324, zoom 48/48, axe 27 routes 0 violations/0 errors, localization 78/78 with 0 issues, console errors 0, Firefox 11/11 routes.
- Real local Hermes + Ollama run: website tools and snapshot-bound report creation succeeded; cancellation succeeded.
- Legacy historical E2E specs not in the canonical set still contain outdated fixture/selector assumptions (for example pre-L1a `LibraryResource` absence, old shell nav labels, old session cookie format, modal/label renames); they are documented as test-harness debt rather than silently claimed passing.

## 5. Honest remaining limitations

- Real external email delivery requires provider credentials, verified domain and real recipient; SMTP TLS relay handshake not validated externally.
- Paid provider live calls and real cache-hit billing evidence require paid credentials; only local Ollama was executed for real.
- Full OCI Hermes runtime/sandbox execution remains deployment-gated; local validation used the development process sandbox driver with `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true` (not a production tenant boundary). Local `qwen2.5:7b-instruct` completed website tools but produced Hermes' honest "No reply" warning after tool-only turns; streaming cancellation produced a partial assistant message.
- Original Paper Review source unavailable; full historical reader parity unprovable; advanced annotation geometry/stamp/ink/shape tools absent.
- Interactive remote authenticated browser login/CAPTCHA not implemented; explicit encrypted user-owned header session only.
- WebKit/Playwright launch blocked by missing host `libavif13`; Firefox smoke only 11 routes; no physical mobile/tablet or manual screen-reader certification; headless WebGL uses software rendering (no hardware-GPU FPS claim).
- Website snapshots intentionally not indexed into Qdrant/paper Document Intelligence.


## 6. Post-merge integration verification (2026-12-15)

The completion commit (`dfacaaf`) was merged normally into an integration branch created from `origin/main` (`d4f2578`). Validation on that merged tree caught the ignored Admin logs page/API packaging gap above; it was fixed in `96767da`, re-merged, rebuilt, and revalidated. Final merged-tree results: frozen install; Prisma validate/generate; fresh DB 80 migrations/88 tables with no drift; 74→80 migration upgrade from the main baseline with no drift; lint pass; 2,102 passed / 736 skipped unit/integration tests; DB-gated website-tools 2/2 and agent-actions 14/14; live local Ollama 1/1; production build; **41/41 canonical Chromium E2E**; refreshed milestone-5 QA (324/324 responsive, 48/48 zoom, 27-route axe 0 violations/errors, 78/78 six-locale checks with 0 issues, 0 console errors). The first PR CI run then surfaced two real issues that were fixed forward in `b07807b`: strict host-or-subdomain website family classification (CodeQL) and dropping `WebsiteAnnotation.visibility` before the shared enum in the destructive P3-T01 upgrade fixture; all 8 required GitHub Actions checks plus CodeQL passed on final PR head `0bb3796`, and PR #23 merged normally into `main` as `7e86b8e`. Full ledger and limitations are in `RESEARCHFLOW-FINAL-INTEGRATION-REPORT.md`.
