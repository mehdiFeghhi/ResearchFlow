# M1 — Final Candidate Regression Report

**Report date:** 2026-12-17
**Validated code candidate:** `f94316aaa232cdd917182b211509acb603f787a1` (`main` after PR #40; application code identical to `062aae44af4a05e8c7eda91f6d234eb656378bdb` — PR #40 changed only `deploy/qdrant/Dockerfile` and `.github/workflows/deploy-smoke.yml`; the final documentation/report PR follows on top)
**Release status:** **No `v0.1.0` tag or GitHub Release was created.** M1 validation is against the untagged candidate; release publication remains a separate explicit release-manager action.
**Related reports:** [`M1-BLOCKER-RESOLUTION-REPORT.md`](./M1-BLOCKER-RESOLUTION-REPORT.md), [`M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md), [`M1-DEPENDENCY-SECURITY-REPORT.md`](../security/M1-DEPENDENCY-SECURITY-REPORT.md), [`M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md)

## 1. Environment and isolation

- Validation host: Linux x86_64; local Node v24.13.0, pnpm 10.30.3; PostgreSQL 16.14 on `127.0.0.1:5432`; private MinIO on `127.0.0.1:19000`; Chromium via `/usr/bin/google-chrome`; local Ollama on `127.0.0.1:11434` for Agent validation.
- CI uses Node 22, PostgreSQL 16, and Ubuntu runners; local Node differs only for host tooling, not the production build/runtime definition.
- All database work used fresh disposable `rf_m1_*_test` databases with the existing guard checks; the user's development/demo databases were never targeted. Disposable URLs used normal Prisma `?schema=public` query parameters (including PR #39 `psqlConnectionUrl()` test-harness fix).
- Docker was unavailable on the local validation host; the Compose/image path was verified by the required GitHub Actions Deployment smoke workflow (including the final `main` push run).
- Worktree preservation: primary worktree and dirty WIP worktrees were not modified (see blocker report).

## 2. Static, unit and Python validation

| Check | Command | Actual result |
|---|---|---|
| Frozen install | `pnpm install --frozen-lockfile` | **PASS** (exit 0, ~0.7 s; pnpm 10.30.3) |
| Prisma generate | `pnpm db:generate` | **PASS** (exit 0) |
| Prisma validate | `pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma` | **PASS** — schema valid |
| Production dependency audit | `pnpm audit --prod --audit-level high` | **PASS** — no known vulnerabilities; 353 prod deps, 0 advisories |
| Workspace lint/typecheck | `pnpm -r lint` | **PASS** — storage, core, db, web all Done |
| Standard unit/component tests | `pnpm -r test` | **PASS** — total **2,189 passed / 754 skipped** across **262 passed / 70 skipped files** |
| — `packages/storage` | included above | 2 files / 2 tests passed |
| — `packages/core` | included above | 25 files / 246 tests passed |
| — `packages/db` (gates skip) | included above | 17 passed / 16 skipped files; 110 passed / 205 skipped tests |
| — `apps/web` (gates skip) | included above | 218 passed / 54 skipped files; 1,831 passed / 549 skipped tests |
| Hermes plugin contract tests | `python3 -m unittest discover -s services/hermes-plugin/tests -v` | **OK** — 11 tests, 1 skipped |
| Hermes runtime manifest/initializer tests | `python3 -m unittest discover -s services/hermes/tests -v` | **OK** — 8 tests |
| Image vulnerability policy tests | `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` | **OK** — 6 tests |
| Embedding service contract tests | `(cd services/embedding-service && python3 -m unittest discover -s tests -v)` | **OK** — 25 tests, 4 skipped (real-model smoke opt-in) |
| Production build | `pnpm --filter @paper-viewer/web build` | **PASS** — Next.js 15.5.29 production build |

Logs from the local final-candidate run are retained under `/home/mehd/.cache/m1-finalmain-*.log`; the local environment does not publish those logs, so the report records the executed commands and counts.

## 3. Database validation

### 3.1 Fresh databases (82 migrations)

Fresh disposable databases `rf_m1_final2_app_test`, `rf_m1_final2_suite_test`, `rf_m1_final2_p3t01_upgrade_test` (and a fresh E2E database `rf_m1_final2_e2e_test`) were created and migrated with `prisma migrate deploy` using normal Prisma URLs containing `?schema=public`:

- Applied migrations: **82**; failed entries: **0**.
- `prisma migrate status`: database schema up to date.
- `prisma migrate diff --from-url … --to-schema-datamodel prisma/schema.prisma --exit-code`: **No difference detected** (exit 0).

### 3.2 Final upgrade rehearsal (80 → 82)

Command:

```bash
UPGRADE_BASELINE_DATABASE_URL="postgresql://mehd@127.0.0.1:5432/rf_m1_final2_upgrade_baseline_test?schema=public" \
  deploy/scripts/upgrade-rehearsal.sh
```

Actual result (`UPGRADE_RC=0`):

```json
{
  "ok": true,
  "baselineMigration": "20261216090000_admin_session_revocation",
  "baselineMigrations": 80,
  "totalMigrations": 82,
  "appliedMigrations": 82,
  "failedMigrations": 0,
  "drift": "none",
  "fixtureSeed": {"seeded": true, "userId": "m1_upgrade_user", "workspaceId": "m1_upgrade_ws", "membershipId": "m1_upgrade_membership", "paperId": "m1_upgrade_paper"},
  "fixtureVerify": {"verified": true, "userId": "m1_upgrade_user", "workspaceId": "m1_upgrade_ws", "membershipId": "m1_upgrade_membership", "paperId": "m1_upgrade_paper", "titleIntact": true}
}
```

The rehearsal applied 80 baseline migrations, seeded canonical fixture rows, applied `20261216120000_literature_discovery_galaxy` and `20261216210000_m1_background_task_lease_fencing` to reach 82, verified fixture title/data preservation, `prisma migrate status`, and `prisma migrate diff --exit-code` (no difference). The upgraded database was then used to start the production build on port 3300: `GET /api/health` returned `{"status":"ok","checks":{"env":"ok","database":"ok","logSink":"ok","auditSpoolPending":0}}` (`attempt 2`), confirming application startup after upgrade. The same upgrade rehearsal runs in the required CI database job and passed on final `main` run `49934194602`.

### 3.3 Full DB-gated suites

| Suite | Command | Actual result |
|---|---|---|
| `packages/db` | `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` with all CI `*_TEST_DATABASE_URL`/`P3_T01_UPGRADE_DATABASE_URL`/`M8_TEST_DATABASE_URL` gates on fresh disposable DBs | **33 files passed / 315 tests passed** (641.62 s, exit 0) |
| `apps/web` | `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` with the same disposable suite/API DBs | **266 files passed / 6 skipped; 2,359 tests passed / 21 skipped** (111.83 s, exit 0) |

The two previously failing database migration tests (`annotation-visibility-upgrade.test.ts` and `extraction-started-at.db.test.ts`) passed independently, together, and as part of the complete `packages/db` suite on the final code tree with standard `?schema=public` Prisma URLs. PR #39's `psqlConnectionUrl()` strips only the Prisma query string for the `psql` subprocess; disposable-name guards, migration SQL, assertions and production auth semantics were not weakened.

### 3.4 Worker reliability verification

- Targeted final-candidate run on fresh `rf_m1_final2_worker_test` with all 82 migrations: `store.test.ts`, `worker.test.ts`, `audit-spool.test.ts`, `store.db.test.ts` — **4 files / 34 tests passed** (lease token fencing rejection, stale worker result discard, poison terminal failure, max-attempt retries, spool P2002 dedupe, corrupt-line preservation, concurrent drain lock, interval clamp + 3 real-PostgreSQL concurrency/fencing/poison tests).
- Shell syntax `bash -n` passed for `backup.sh`, `backup-run.sh`, `restore-verify.sh`, `upgrade-rehearsal.sh`, `install-systemd.sh`; the prior encrypted backup → isolated restore drill and the absence of automated shell-script CI tests remain documented as accepted risk H-05.

## 4. Playwright E2E (canonical 47-test suite)

Executed against the production build with a fresh disposable PostgreSQL 16 database (`rf_m1_final2_e2e_test`, 82 migrations), private MinIO on `127.0.0.1:19000`, production env (`RESEARCHFLOW_DEPLOYMENT_MODE=production`, `NODE_ENV=production`, `EMAIL_PROVIDER=file` with outbox capture, browser rendering `WEBSITE_BROWSER_RENDERING=auto`, `WEBSITE_BROWSER_EXECUTABLE_PATH=/usr/bin/google-chrome`, external scholarly providers disabled for deterministic internal Galaxy scenarios), app + worker running.

Command (the repository README canonical 14-spec subset):

```bash
pnpm --filter @paper-viewer/web exec playwright test \
  tests/product-milestone.spec.ts tests/product-completion.spec.ts \
  tests/website-sync.spec.ts tests/website-session-render.spec.ts \
  tests/pdf-reader-completion.spec.ts tests/preview-pdf.spec.ts tests/pdf-zoom.spec.ts \
  tests/journey.spec.ts tests/journey-positioning-report.spec.ts \
  tests/activity-journal.spec.ts tests/time-tracking-ux.spec.ts \
  tests/members-page.spec.ts tests/task-draft-safety.spec.ts tests/galaxy.spec.ts
```

**Result: 47 passed (47/47) in 1.2 minutes.** Coverage includes authentication/verification/onboarding/profile language switching, platform admin/session revocation/email health, provider connections, website research/sync/render/session header/archived rules, private PDF reader/preview/zoom, Journey bounded selection/atlas/graph/tree/timeline/outline/responsive, multi-Journey/paths/layouts/node reports, activity/time tracking/journal/reports/mobile shell, members page, task draft safety/retries/deliverables, and six Galaxy scenarios (Library entry/portal/expansion/return, Journey portal/context return, unified canonical paper/implementation, provider-unavailable graceful handling, identity resolution/provenance, visual QA screenshots desktop/expanded/inspector/search/return/mobile/RTL).

Harness notes (no product code changed to obtain green results):
- The first invocation had `WEBSITE_BROWSER_RENDERING=off`, so the website JavaScript-rendering scenario correctly failed against static extraction and its two serial follow-ups did not run (44 passed, 1 failed, 2 did not run). Setting browser rendering to the documented optional `auto` configuration with the host Chrome executable produced 3/3 passes for that spec, then the complete suite passed 47/47.
- One intermediate full run was executed concurrently with the CPU-heavy `packages/db` DB-gated suite and saw a transient timeout in one task-draft retry UI test; the isolated rerun of the canonical suite with no database-suite load passed 47/47. No test, assertion or production behavior was skipped or modified.

## 5. Manual browser QA (real Chromium inspection)

Performed with a real Chromium browser (Playwright MCP/browser automation) against the production build and private MinIO, with an isolated seeded QA workspace (`Aurora Research Lab`, 4 papers, citations, topic, task, Journey with 6 nodes) and an empty workspace (`Empty Lab`), plus the enabled Agent app for Agent UI. Screenshots were captured locally under `/tmp/opencode/manual-qa/` and inspected; no release-blocking defects were found for M1.

| Area | Observed result |
|---|---|
| English LTR desktop (1440×1000) | Library showed 4 resources with filters/actions and no overflow; Journey showed Persian carpet, 6 resources/1 path and accessible node list; Galaxy initial state, `My Library` search results, focal paper exploration (canvas, 4 of 4 papers visible, details/relationships/abstract/provenance); Agent disabled page showed explicit "The Agent is not enabled for this deployment" state with configuration links. |
| Persian RTL desktop | Locale `fa`, `document.documentElement.lang=fa`, `dir=rtl`; headings localized (`کتابخانه`, `سفر پژوهشی`, `کهکشان کشف ادبیات`); sidebar/layout mirrored; `scrollWidth` ≤ `innerWidth` (1440/1440; Journey/Galaxy 1430/1440). |
| Responsive mobile (390×844) | Library, Journey and Galaxy rendered with mobile navigation; `scrollWidth` 380 ≤ `innerWidth` 390 for all three; no horizontal-overflow defect observed. |
| Navigation and return | Library row Galaxy links open Galaxy portal with `origin=library`; Journey keyboard-selected node opens Galaxy portal (`origin=journey`, journey/path/entity context in URL), and `←Return to Research Journey` restored the Journey with the same selected paper and details panel (`journeyId`, `layout`, `entityType=PAPER`, `entityId` preserved). |
| Agent interface (enabled) | Logged in to the validated Agent workspace; UI showed conversation list, persisted conversation `cmxqt2vta001fi0gszmvk3mmx` with user prompt and assistant answer `The available paper in this workspace is titled "sample-paper".`, `Inspecting the library` activity, `SUCCEEDED` status, approval decisions and executed report artifacts. |
| Empty states | `Empty Lab` Journey showed 0 resources/0 paths with explicit "No research paths yet. Open Manage paths to create the first one." guidance and no crash. |
| Error states | Unknown workspace URL redirected to `/no-access` with "Workspace not available" card and recovery links; no console/page errors in manual flows. |
| Keyboard interactions | Journey node button focus produced a visible 2px solid teal focus outline; `Enter` selected the node and populated details; `Control+K` opened the command palette with the search input focused; `Escape` closed it and returned focus to the document. |
| Accessibility interactions | Headings/landmarks/buttons/links exposed accessible names (skip link, labeled filters, canvas `role="img"` with node-list guidance, button labels/aria-labels); no console/page errors in manual flows. Not a full screen-reader/WebKit certification. |

## 6. Container, dependency and Agent validation summary

- **Container scan (final main run `49934194604`):** Trivy 0.70.0, image ID `sha256:0a411d7581a89d5d36c36a73c16b56dece024c2b298e281fe2fc430055c106d9`, **0 CRITICAL / 10 owned, unexpired HIGH exceptions / 0 blocking findings**; policy evaluator PASS; SBOM, Trivy JSON, summary and image ID retained. The 10 Debian HIGH exceptions remain accepted risks (`reviewBy` 2027-03-31; owner `release-manager`). See container report.
- **Dependency audit:** `pnpm audit --prod --audit-level high` clean (0 advisories; 353 production deps); overrides `deepmerge-ts` 8.0.2 and `effect` 3.22.1 verified in the merged lockfile. See dependency report.
- **Hermes production OCI final revalidation (final code `f94316a`):** manifest/lock image `researchflow/hermes-agent:1.0.0-rf.4` manifest digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, plugin 1.4.0/36 tools; first/second/committed deterministic locks byte-identical; runtime tests 8 passed. OCI smoke passed (health true, 401 unauthorized / 404 authorized, runtime `1.0.0@fe013fdb29379de4631+ll7`, stopped); isolation **51/51 PASS**; cross-user isolation **15/15 passed**; 4096-context Ollama run `cmxqt2qnn0018i0gs6gufwves` **FAILED `empty_final_answer`**, while 16384-context `qwen2.5:7b-m1` runs `cmxqt2vu0001ki0gs036v7k9e` (A) and `cmxqt381b001xi0gsafqn3fq9` (B) **SUCCEEDED** with `research.list_library` `SUCCEEDED`/`ALLOWED` and final answers; SSE replay contiguous with 0 duplicates, cancellation `CANCELLED`; recovery kill → `PAUSED` then new PID/endpoint → `SUCCEEDED`; approval draft → `approval_required` → `APPROVED`/artifact `EXECUTED`/reading report `PUBLISHED`; app+worker restart retained conversation `cmxqt2vta001fi0gszmvk3mmx`; both sandboxes `STOPPED` with no scopes, containers or processes left. Full details in [`M1-HERMES-PRODUCTION-READINESS.md`](../agents/M1-HERMES-PRODUCTION-READINESS.md).

## 7. Final GitHub Actions state (final integrated code candidate)

On `f94316aaa232cdd917182b211509acb603f787a1`:

| Workflow | Run | Result |
|---|---|---|
| CI (`49934194602`) | Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build | **all success** |
| CodeQL (`49934194520`) | javascript-typescript + python | **success** |
| Deployment smoke (`49934194604`) | Build, SBOM and scan the application image; Start the Compose stack and exercise first use | **all success** |

All eight required check contexts were green on that commit (confirmed via GitHub check-runs API): Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python). The Deployment smoke job verified pinned Qdrant health/`readyz` before migrations (attempt 4 healthy on PR #40; final main job success), MinIO bucket-scoped identity, 82 migrations, first-user bootstrap/upload/extraction/private PDF, session revocation, metrics auth and restart persistence.

## 8. Unverified / accepted limitations

- **No local Docker:** Compose/image verification is from required CI, not a local container run; local native tests used disposable databases/MinIO.
- **Live paid integrations:** paid hosted LLM providers, live email delivery, SearXNG/external search, real embedding-model inference and live social/scholarly provider dependencies were not exercised beyond deterministic tests and already-recorded read-only probes; Semantic Scholar remains disabled by default.
- **Browser coverage:** canonical Chromium specs and manual Chromium browser checks passed; WebKit/Firefox, physical mobile/tablet devices and a certified manual screen-reader audit were not run (documented limitation; broad legacy specs outside the canonical set remain stale).
- **Accepted security/operations risks:** 10 owned Debian HIGH image exceptions; bootstrap claim-before-exposure operator control; optional Chromium renderer `--no-sandbox` off by default; single-node in-process rate limits / XFF trust; CSRF SameSite=Lax design; legacy `/api/settings/*` workspace ambiguity; no automated shell-script backup/restore CI suite; AppArmor not enforced on the Agent validation host (Landlock enforced; cgroup CPU quota optional when cpu controller not delegated).
- **M2 visual workstream:** not part of M1 and not implemented; tracked as planned/not started in [`ROADMAP.md`](./ROADMAP.md).
