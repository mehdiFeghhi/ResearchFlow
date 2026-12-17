# ResearchFlow — M1 Baseline Audit and M2 Initialization

**Audit date:** 2026-12-17
**Authoritative M1 baseline:** `8eba83571cc8d1f8638f15b381ab33190095e048` (remote `main`, merge of PR #41)
**Validated application-code candidate:** `f94316aaa232cdd917182b211509acb603f787a1` (merge of PR #40)
**Audit worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit` (new clean worktree from `origin/main`)
**Audit verdict:** **PASS WITH LIMITATIONS** — baseline integrity and M2 readiness verified; no blocker to initializing M2, with the limitations recorded in §10.
**Scope:** audit and preparation only. This report adds no application code, Prisma schema/migration, dependency, workflow or runtime change, and does not begin the M2 redesign. Historical M1 reports were not rewritten.

## 1. Verified M1 baseline

| Check | Expected | Actual (verified) | Result |
| --- | --- | --- | --- |
| Remote `main` | `8eba83571cc8d1f8638f15b381ab33190095e048` | `git ls-remote origin refs/heads/main` = `8eba83571cc8d1f8638f15b381ab33190095e048` | **MATCH** |
| PR #41 merge | `main` after validated code candidate `f94316a` | `8eba835` parents `f94316aaa232cdd917182b211509acb603f787a1` + `d42fda673c7c6690ad24cd6eec97457a394fff7b`; PR #41 state `MERGED` | **MATCH** |
| Tree integrity | Audit head tree = remote `main` tree | `d42fda6^{tree}` = `8eba835^{tree}` = `768f3524482336e99861d72e1742b7c2249bd0e5`; clean worktree at `origin/main` | **MATCH** |
| Application code | Code candidate `f94316a` maps to `062aae4` app code | Diff `062aae4..f94316a` is only `deploy/qdrant/Dockerfile` and `.github/workflows/deploy-smoke.yml`; PR #41 changed 31 files (docs, `deploy/env` templates, `deploy/scripts/install-systemd.sh`, changelog) with no application source, schema, package manifest or workflow changes | **VERIFIED** |
| M1 PR history | PRs #34–#41 merged | #34 `1cb3ca0`, #35 `9e086b8`, #36 `91e0590`, #37 `99475b5`, #38 `605ad89`, #39 `062aae4`, #40 `f94316a`, #41 `8eba835`; all first-parent merge commits on `main` | **VERIFIED** |
| Open PRs | None unexpected | `gh pr list --state open` returns `[]` (0) | **VERIFIED** |
| Tags / releases | No `v0.1.0`; `docs-walkthrough-2026-12` untouched | Remote tags: only `docs-walkthrough-2026-12` → `46ab6ea65eed0fe175f646369f0809e48f393505`; `gh release list`: only that documentation **Pre-release**; no local/remote `v0.1.0` tag | **VERIFIED** |

**Baseline commit scope note:** PR #41 is the final documentation/operator-evidence PR on top of the validated code candidate `f94316a`; it adds the four M1 reports, operator documentation reconciliation and H-09 host-native templates/installer updates. Remote `main` is therefore `8eba835`, while the code candidate whose application behavior was validated is `f94316a`. No `v0.1.0` tag or software release exists.

## 2. Git and worktree safety findings

The repository has 19 worktrees; all were enumerated read-only. No reset, clean, stash, rebase, branch switch in user worktrees, branch/tag/worktree deletion, force-push, or broad staging was performed. The audit used a new clean worktree only after confirming the target path and branch name were unused, and wrote only `docs/release/M1-BASELINE-AUDIT-AND-M2-INITIALIZATION.md` through a normal PR.

| Worktree | HEAD / branch | Dirty state | Preservation result |
| --- | --- | --- | --- |
| Primary `/home/mehd/Researcher_Lab/ResearchFlow` | `6910691` (`feat/literature-discovery-galaxy`, behind origin by 3) | 1 untracked file: `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md`; SHA-256 `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a` | **Preserved untouched** |
| `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` | `ff0436b` (`wip/m2-product-vision-docling`) | **14 dirty entries** (10 modified tracked + 4 untracked paths); HEAD is an ancestor of `origin/main` (0 ahead, 222 behind) | **Preserved untouched** |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-m10c1` | `b085c72` (`feat/m10c1-hermes-live-validation`) | **5 dirty entries** | **Preserved untouched** |
| Existing other worktrees (`agent-runtime-demo`, `feat-cinematic-universe`, `feat-experience-transformation`, `fix-deploy-smoke-key`, `integration-galaxy`, `integration-product`, `m1-release-hardening`, `product-docs-milestone`, `product-milestone`, `release-agent`, `release-docs`, `release-fixes`, `release-ops`, `release-security`, `release-v0.1.0`, `workstation-ux`) | unchanged | Not modified during this audit | **Preserved** |
| Audit worktree `/home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit` | new branch `docs/m1-baseline-audit-m2-initialization` at `8eba835` | Initially clean; report-only change | **New audit worktree** |

The local clone contains pre-existing local-only archive/feature tags (for example `archive/*`, `carpet-spatial-evolution-v1`); `git ls-remote --tags origin` confirms only `docs-walkthrough-2026-12` is published, and all local tags were left untouched.

## 3. CI and validation evidence

### 3.1 Final `main` GitHub Actions (`8eba835`)

All three workflows completed `success` and all **8 required check contexts** are green on `8eba835`:

| Workflow | Run | Jobs / check contexts | Result |
| --- | --- | --- | --- |
| CI | `49945326964` | Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build | **success** |
| CodeQL | `49945326865` | Analyze (javascript-typescript); Analyze (python) | **success** |
| Deployment smoke | `49945327107` | Build, SBOM and scan the application image; Start the Compose stack and exercise first use | **success** |

CI logs for this run were independently downloaded and inspected (`/tmp/opencode/m1-audit-ci.log`, `/tmp/opencode/m1-audit-deploy.log`):

- **Production audit:** `No known vulnerabilities found`; lockfile overrides resolution verified locally: `deepmerge-ts@8.0.2` and `effect@3.22.1` (actual merged version is 3.22.1, not 3.22.2), matching `package.json` and `pnpm-lock.yaml`.
- **Database / migration evidence:** `82 migrations found in prisma/migrations`; schema diff `No difference detected`; required update rehearsal from 80-migration baseline applied 82 total migrations with `baselineMigrations: 80`, `totalMigrations: 82`, `failedMigrations: 0`, `drift: "none"`, `verified: true`, `titleIntact: true`.
- **DB-gated suites:** `packages/db` **33 files / 315 tests passed**; `apps/web` **266 passed files / 6 skipped files (272)**, **2,359 tests passed / 21 skipped (2,380)**.
- **Standard tests:** storage 2/2, core 25 files/246 tests, db 17 passed/16 skipped files (110 passed/205 skipped), web 218 passed/54 skipped files (1,831 passed/549 skipped) — totals match the M1 report (**2,189 passed / 754 skipped**).
- **Python contract suites:** plugin `11 tests OK (skipped=1)`, Hermes `8 tests OK`, image policy `6 tests OK`, embedding `25 tests OK (skipped=4)`.
- **Production build:** `Compiled successfully`, static pages generated.
- **Deployment smoke:** image scan policy `PASS` (`CRITICAL=0`, `HIGH=10`, accepted HIGH exceptions `10`, blocking findings `0`); `Scanned image ID: sha256:3fdf829aaf3e7ecaf8887432e8ebd3f4d1623673e4d1010204025fbbe83f6506`; `application identity is bucket-scoped`; Qdrant health `attempt 4: qdrant healthy`, `all shards are ready`; `82 migrations found`, all migrations applied; bootstrap, session revocation and post-restart smoke steps completed.
- **Final `main` image scan artifacts:** `image-scan` artifact `17067313253` and `researchflow-app-sbom` artifact `17065754732`. Re-running `deploy/scripts/check_image_vulns.py` against the downloaded final-main Trivy report returned exit 0 with the same 0 CRITICAL / 10 owned, unexpired HIGH (`reviewBy: 2027-03-31`, owner `release-manager`) / 0 blocking disposition. Trivy metadata: `0.70.0`, scan timestamp `2026-12-17T00:56:51.735569607Z`, image ID `sha256:3fdf829aaf3e7ecaf8887432e8ebd3f4d1623673e4d1010204025fbbe83f6506`.

### 3.2 Recorded final-candidate evidence (cross-checked)

Local artifacts from the validated code candidate remain in `/home/mehd/.cache/` and were checked read-only:

- Standard test log: 2,189 passed / 754 skipped; `packages/db` log: 33 files / 315 tests; `apps/web` log: 266 passed/6 skipped files, 2,359 passed/21 skipped tests.
- Upgrade rehearsal log: `ok: true`, baseline 80 → total 82, `failedMigrations: 0`, `drift: "none"`, fixture `titleIntact: true`.
- Playwright log: **47 passed (1.2m)** for the canonical production-build suite.
- Production build/lint/audit logs: build generated 81/81 static pages; all four workspace lints Done; audit `No known vulnerabilities found`.
- Hermes manifest/lock verified from the committed files: tag `1.0.0-rf.4`, plugin `1.4.0` / `36` tools, manifest digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, archive SHA-256 `26bec831f585088e1fae3f22d64328f144b6465029fce134a04ad28a04595543`; `services/hermes/tests` ran **8 OK**.
- Local final OCI evidence JSON/logs matched the reports: OCI smoke health `true` with unauthorized 401 / authorized 404 and `runtimeVersion 1.0.0@fe013fdb29379de4631+ll7`; adversarial isolation **51/51 PASS**, failed `[]`; cross-user isolation **15/15 passed**; 4096-context run `cmxqt2qnn0018i0gs6gufwves` ended **FAILED `empty_final_answer`** with no tool calls, while 16384-context runs (A `cmxqt2vu0001ki0gs036v7k9e`, B `cmxqt381b001xi0gsafqn3fq9`) **SUCCEEDED** with `research.list_library` `SUCCEEDED`/`ALLOWED`; lifecycle replay `pass: true`, 15 events, `duplicateSeq: 0`, `contiguous: true`, cancellation final `CANCELLED` HTTP 200; recovery failure run `PAUSED` with `notFalselySucceeded: true` and recovery run `SUCCEEDED`; approval flow `DRAFT` → `approval_required` → HTTP 200 `APPROVED` / artifact `EXECUTED`; persisted conversation `cmxqt2vta001fi0gszmvk3mmx` retained USER + COMPLETE ASSISTANT messages and SUCCEEDED run after app/worker restart.
- **Audit limitation:** full DB/Playwright/manual-browser/Hermes OCI validation was not re-executed during this audit. The database suites were verified from final `main` CI logs; the remaining evidence was verified from recorded logs/JSON and committed manifest/tests. The transient manual-QA screenshots previously captured under `/tmp/opencode/manual-qa/` are no longer present on this host, so manual browser QA is attested by the M1 report rather than re-inspected here.

## 4. Documentation consistency findings

The five audited documents exist on final `main`, all relative links resolve, and all repository content remains English-only:

- [`ROADMAP.md`](./ROADMAP.md): M1 **COMPLETE** on code candidate `f94316a`; **no `v0.1.0` tag/release**; M2 **PLANNED / NOT STARTED** with M2-A Galaxy, M2-B Journey, M2-C full walkthrough replacement, M2-D regression/integration acceptance.
- [`M1-FINAL-REGRESSION-REPORT.md`](./M1-FINAL-REGRESSION-REPORT.md): accurately records the code candidate `f94316a`, test counts (standard 2,189/754 skipped; DB 33 files/315 and 266 passed/6 skipped files with 2,359/21 skipped; Python 11+8+6+25 with skips; 47/47 Playwright), upgrade 80→82 with fixture preservation and post-upgrade `/api/health`, container scan policy, Hermes results, manual QA, and accepted limitations.
- [`M1-BLOCKER-RESOLUTION-REPORT.md`](./M1-BLOCKER-RESOLUTION-REPORT.md): final verdict `RELEASE BLOCKERS RESOLVED — READY FOR FINAL CANDIDATE VALIDATION`; every RB/H/S/M1 item is classified `RESOLVED`, `ACCEPTED RISK`, `OPEN` or `NOT APPLICABLE` with evidence; M2 is tracked `OPEN` as deferred/not started and not an M1 blocker; no tag/release created; primary/WIP preservation recorded.
- [`M1-CONTAINER-SECURITY-REPORT.md`](../security/M1-CONTAINER-SECURITY-REPORT.md) and [`M1-DEPENDENCY-SECURITY-REPORT.md`](../security/M1-DEPENDENCY-SECURITY-REPORT.md): accurately record the tested code-candidate image ID `0a411d75…`, Trivy `0.70.0`, 0 CRITICAL / 10 owned unexpired HIGH exceptions / no suppression, overrides `deepmerge-ts 8.0.2` and `effect 3.22.1`, clean 353-production-dependency audit, and documented limitations.

**Documentation findings (non-blocking; historical reports are intentionally not rewritten):**

1. **“Final main” wording vs post-merge main:** a few lines in the M1 reports call the code-candidate run on `f94316a` “final `main`” (for example, container report run `49934194604` and dependency report CI run `49934194602`), whereas actual final remote `main` is `8eba835` (PR #41, docs/operator/templates/installer only). The final `main` Deployment smoke run `49945327107` independently repeated the same policy outcome with newly built image ID `sha256:3fdf829aaf3e7ecaf8887432e8ebd3f4d1623673e4d1010204025fbbe83f6506`. Future documentation should distinguish “validated code candidate `f94316a`” from “final `main` `8eba835`”; this audit supplies the final-main verification without altering historical evidence.
2. **Post-merge verification context:** the blocker report was authored inside PR #41 and states that final remote `main`/CI would be verified after merge; this audit independently confirms final `main` `8eba835`, all 8 required checks, CodeQL, Deployment smoke and final container policy.
3. **M2 roadmap scope expansion:** `ROADMAP.md` correctly tracks M2 as planned/not started and covers classical-paper Galaxy, elevated Journey carpet, walkthrough replacement and regression, but the current M2 brief additionally calls out product-wide visual-consistency evaluation across Workstation/Library/Document Intelligence/Agent/tasks/reports, selective Three.js usage, Persianate illumination/tilework/muqarnas/arabesque, ethereal lighting, and distinct coordinated translucent path-ownership colors. The first M2 milestone must make these explicit in its design contract/acceptance matrix; the roadmap link itself is not a blocker.
4. **Historical media provenance:** [`docs/media/README.md`](../media/README.md) still describes the pre-M1 capture environment (81 migrations; Agent captured with the local development process sandbox driver and `qwen2.5:7b-instruct`; 22 screenshots and the 2:19.6 walkthrough on the `docs-walkthrough-2026-12` pre-release). This is accurate historical provenance for the current asset but must be updated/replaced by M2-C (including marking old assets historical until the new walkthrough is verified).
5. **Pre-main visual audit reports:** reports such as `docs/audits/RESEARCHFLOW-LIVING-CARPET-REPORT.md`, `RESEARCHFLOW-CARPET-SPATIAL-EVOLUTION-REPORT.md`, `RESEARCHFLOW-PERSIAN-COSMIC-CARPET-REPORT.md` and `PRODUCT-WIDE-UX-AUDIT.md` were authored on earlier feature branches and contain “not merged” statements; the corresponding implementation is present on current `main`. They should be treated as historical design/validation records, not current release status.

## 5. M2 existing implementation inventory

### 5.1 `wip-m2` worktree — factual inventory (preserved, not modified)

The worktree at `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` is on branch `wip/m2-product-vision-docling` at `ff0436b` (`feat(retrieval): implement multilingual lexical retrieval`, 2026-12-10). Its HEAD is an ancestor of `origin/main` (0 commits ahead, 222 behind). Despite the branch name, the dirty work is **not a Galaxy/Journey visual-redesign implementation**:

- **14 dirty entries:** 10 modified tracked files + 4 untracked paths/directories.
- **Modified tracked files:** `package.json` and `apps/web/package.json` add a `benchmark:extraction` script; eight architecture documents (`ARCHITECTURAL_DECISIONS.md`, `DATA_MODEL.md`, `DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`, `P0-product-decisions.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `SYSTEM_ARCHITECTURE.md`, `T3-7-PRODUCT-AND-TECHNICAL-CONTRACT-PROPOSAL.md`) contain 2026-12-08-era T3-4a/Docling/OCR/T3-5 notes. All 10 files have been modified 1–9 times on `origin/main` since the WIP base (9, 7, 2, 3, 4, 2, 3, 2, 1, 1 commits respectively), so the diffs are stale relative to current `main`.
- **Untracked `docs/product/` (4 documents, 2026-12-06, status `PROPOSED` / no implementation authorization):**
  - `RESEARCHFLOW-PRODUCT-VISION.md` (647 lines): Collaborative Research Workstation vision, shared canonical resources, researcher-owned colored paths, contextual inspector, decision register `WV-01`–`WV-15`.
  - `RESEARCHFLOW-UX-ARCHITECTURE.md` (1,227 lines): proposed six-destination navigation, `/w/[workspaceId]/workstation` routes, Workstation layout, Tree/Graph/Timeline/Outline views, inspector, path palette, accessibility, responsive/motion, open UX decisions `UX-D1`–`UX-D12`.
  - `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` (1,000 lines): proposed `WF-0`–`WF-8` sequencing from an old baseline (`feat/t3-3-chunk-persistence`, 2026-12-06).
  - `RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md` (815 lines): audit of the old 53-model/59-migration repository snapshot, with historical capability gap list.
- **Untracked Docling/benchmark work (2026-12-08, unrelated to visual redesign):** `services/docling/` (Python sidecar app, tests, Dockerfile, README), `apps/web/scripts/benchmark-extraction.ts`, and `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`. Current `main` has the Node-side `apps/web/lib/documents/docling/*` client/tests and architecture references to a Docling sidecar, but does **not** track `services/docling`; current V1 extraction accepts `FAST_TEXT` or `STRUCTURED` only and explicitly rejects `STRUCTURED_WITH_OCR` (`OCR_NOT_SUPPORTED`; `docs/architecture/OCR-INTEGRATION.md` carries a 2026-12-13 historical-design note). This untracked sidecar is therefore an unmerged/earlier sidecar candidate, not a current M1 component or M2 deliverable.
- **Visual-redesign inventory in WIP:** none. No Galaxy or Journey components, no Three.js changes, no camera choreography, no classical-paper or elevated-carpet concepts, and no visual walkthrough artifacts. The only potentially reusable content is general product principles (Workstation continuity, shared canonical resources, path ownership not resource type, contextual inspection, accessibility) as historical reference.

**Conflict assessment for `wip-m2`:** it must not be merged or copied wholesale into M2:

- It predates and contradicts the canonical multi-Journey architecture (`Journey` container with multiple independent Journeys per Workspace; main now has `Journey`, `JourneyPath.journeyId`, `JourneyNodeLayout`), while `WV-02` proposed one shared journey graph per Workspace.
- It proposes the earlier `/w/[workspaceId]/workstation` and six-destination navigation model, whereas current `main` implements Workspace-authoritative `/w/[workspaceId]/journey`, `/galaxy`, Library, Agent, tasks, reports etc.
- Its UX visual assumptions conflict with the new M2 brief: old anti-patterns reject gradients/glassmorphism/ambient decoration; the prototyping section says to use React/SVG and avoid adding graph dependencies; the old palette and “one visual grammar” predate the current Three.js Persian carpet and the new classical-paper/ethereal-lighting/Persianate-ornament direction.
- Its baseline claims are obsolete (Journey/Workstation, time tracking, Agent, Docling/embeddings/Qdrant described as missing/unimplemented in 2026-12-06 docs are now implemented or superseded in M1).
- Its Docling sidecar/architecture edits belong to a separate deferred Document Intelligence topic; current V1 rejects the hybrid OCR path described in the old sidecar README.

Preserve all 14 entries untouched. Treat the branch as a historical archive/reference only.

### 5.2 Current M1 visual baseline (the actual starting point for M2)

M2 starts from the implemented Three.js experience on `origin/main`, not from `wip-m2`. Current dependencies already include `three@^0.180.0` and `@types/three@^0.180.0` (no React Three Fiber/GSAP/Framer Motion); the design system uses the existing Tailwind “Midnight Atlas” tokens and six locale catalogs (`en`, `zh`, `fa`, `ar`, `fr`, `de`) with RTL support.

**Galaxy (M2-A baseline):**

- Components: `apps/web/components/galaxy/galaxy-canvas.tsx`, `galaxy-explorer.tsx`, `galaxy-portal.tsx`, `galaxy-fallback.tsx`, `galaxy-inspector.tsx`, `galaxy-filters-panel.tsx`, `galaxy-legend.tsx`, `galaxy-search-panel.tsx`, `galaxy-saved-panel.tsx`, `galaxy-paper-list.tsx`, `galaxy-providers-panel.tsx`, `context-memory.tsx`, `session-state.ts`; APIs under `apps/web/app/api/w/[workspaceId]/galaxy/*`; model/layout/relationships/identity/providers/services under `apps/web/lib/galaxy/*`; tests including six Galaxy Playwright scenarios in `apps/web/tests/galaxy.spec.ts`, unit/component/DB suites.
- Current visual behavior: Three.js `PerspectiveCamera` + `OrbitControls`, starfield + two nebula sprites, nodes rendered as `SphereGeometry(radius, 20, 20)` with additive glow sprites and label sprites, arrowed relationship lines, camera focus/reset/restore/zoom commands, software-renderer detection, reduced-motion handling and a 2D fallback; `GalaxyPortal` is an SVG starfield/radial neighborhood portal; Explorer supplies search, filters, saved/providers panels and inspector.
- Reusable for M2: canonical `Paper` identity/provenance/relationship semantics, graph service/authorization, deterministic layout concept (positions need visual rework), Galaxy navigation/origin state and Library/Journey context-return memory, inspector/filter/search/saved/provider panels, WebGL probe/software fallback/reduced-motion/disposal patterns, E2E coverage/selectors.
- Requires redesign: sphere/glow “planet/node” geometry must be replaced with recognizable classical scholarly paper objects; nebula/starfield/environment, lighting/materials/depth, paper typography/metadata, overview-to-focus camera choreography, Portal visual grammar and 2D fallback/labels/legend must align with one unified Galaxy visual language; the 3D scene does not currently render classical documents.

**Research Journey (M2-B baseline):**

- Components: `apps/web/components/journey/journey-atlas.tsx`, `journey-universe.ts`, `journey-experience.tsx`, `journey-model.ts`, `journey-views.tsx`, `journey-concept-studio.tsx`, `node-report-panel.tsx`, `journey-workstation.tsx`; route `/w/[workspaceId]/journey` plus internal `/journey/art-direction`; APIs `/api/w/[workspaceId]/journey*` and `/journeys*`; service `apps/web/lib/journey.ts`; schema `Journey`, `JourneyPath`, `JourneyPathNode`, `JourneyNodeLayout`; canonical tests including `journey.spec.ts`, `journey-positioning-report.spec.ts`, Galaxy context-return specs, activity/time/product specs and real-DB suites.
- Current visual behavior: `JOURNEY_ART_DIRECTION = "tabriz"` and `journey-universe.ts` implement “The Living Persian Carpet” with Tabriz/Isfahan/Kashan palettes, infinite field, woven relief, Toranj medallion, region rings, glass crown, micro-ornament, LOD and atmosphere; `JourneyAtlas` uses Three.js with camera home `[0, 72, 92]` / target `[0, 0, 1]`, `OrbitControls`, explicit `home` / `top` / `angled` presets, keyboard/mouse selection, node family geometry, shared rings and per-path thread ports, stitched/raised silk ribbon threads, scene-hover path emphasis, drag/nudge support and software fallback. `JourneyExperience` defaults to the spatial view with Graph, Tree, Timeline and Outline views, Manage path editor, journey/path selector, path rail, camera controls, inspector/details/report tab, empty/error states and responsive/RTL layout. `journey-model.ts` uses eight soft glass/silk `PATH_COLORS` keys (indigo, teal, rose, amber, violet, cyan, olive, slate) plus stitch patterns, keyed to path ownership rather than entity type.
- Reusable for M2: canonical snapshot/projection model (one resource keyed by type/id, shared nodes, colored path membership), authorization/API/multi-Journey container behavior, path color keys and stitch patterns (translucent coordinated palette already encodes ownership, not object type), Living Carpet environment/material/ornament foundation and art-direction variations, node families/shared ports/thread geometry, camera preset mechanism, path rail/inspector/report/2D views/empty/error/mobile/RTL behavior, existing E2E and DB suites.
- Requires elevation/redesign: establish a wide elevated top-down/isometric initial view showing a substantial portion of the carpet, multiple actual nodes and researcher paths; add smooth guided camera approach along the active path, focused node inspection and return to overview (no immediate ground-level close-up or abrupt jumps); strengthen Persianate illumination, geometric patterns, tilework, muqarnas and arabesque material/craft language and ethereal lighting; preserve node/thread readability at overview and dense scale, path-ownership color semantics, shared-resource participation in multiple paths, keyboard/accessibility, RTL and mobile; verify performance on real GPU (current evidence is software-rendering only).

**Product-wide surfaces to evaluate in M2-C:**

Workspace shell/sidebar/top navigation and Workspace switcher; Library catalog/paper pages; Document Intelligence/evidence search; Agent interface (disabled and enabled states, conversation/approvals); websites/resources; Task Manager/time tracking/journal; reports/deliverables; shared design tokens/primitives, typography, focus states, responsive layouts and locale/RTL behavior. Current M1 manual QA and canonical E2E already cover these surfaces functionally, so M2 should apply a consistency evaluation without introducing duplicate navigation or domain models.

**Walkthrough/documentation baseline (M2-C/D):**

`README.md` and `docs/media/README.md` reference the existing `docs-walkthrough-2026-12` pre-release asset (`researchflow-walkthrough.mp4`, 2:19.6, 1440×900, 30 fps, H.264/AAC with English captions) and 22 screenshots. These are historical captures of the pre-M2 visuals; M2 must re-record the entire walkthrough after visual acceptance, replace the primary GitHub asset on the existing docs pre-release, verify accessibility/role, update README/docs/screenshot references and provenance, and keep old material identifiable as historical until replaced.

## 6. M2 scope and dependency assessment

| M2 requirement | Current baseline / gap | Dependencies and constraints |
| --- | --- | --- |
| **M2-A Galaxy redesign** | Designed around spheres/glow/nebula, not classical papers; Portal is 2D SVG; needs new classical-paper 3D language, depth/lighting/typography, camera choreography, unified entry visuals | Preserve one canonical `Paper`, provider abstraction/provenance, relationship semantics/evidence, Library↔Galaxy and Journey↔Galaxy context return, one unified Galaxy implementation across entry points, all six locales/RTL, accessibility/fallback; `three` 0.180 already available |
| **M2-B Journey redesign** | Strong Living Persian Carpet/3D foundation exists, but default framing and presets need elevation to wide establishing overview + guided path approach; ornament/material/illumination direction must be deepened | Preserve multiple independent Journeys per Workspace, shared canonical resources, individual researcher paths, path ownership colors (never object type) with coordinated translucent tones and non-color cues, path rail/inspector/Manage/2D views, keyboard/mobile/RTL, existing API/schema and authorization; no duplicate domain model |
| **M2-C Product-wide visual consistency** | Functional surfaces exist, but M2 visual language/design tokens must be evaluated across shell, Library, Document Intelligence, Agent, tasks, reports/deliverables and resources without regressing them | Keep Workspace-authoritative navigation and existing page architecture; extend existing Tailwind/token system rather than forking a framework; check six locales/RTL and responsive breakpoints; no new nav architecture or duplicate models |
| **M2-D Walkthrough and documentation** | Existing walkthrough/screenshots are historical pre-M2 assets on `docs-walkthrough-2026-12`; M2 must plan full replacement | Depends on accepted M2-A/B/C; re-record entire video, replace GitHub release asset and verify it; update README/docs/media/provenance and screenshots; keep old asset historical until replacement verified; no `v0.1.0` release/tag implication |
| **Regression and integration acceptance** | Canonical 47-test Playwright suite, DB-gated suites, manual browser QA, 8 required CI checks, container scan policy and Agent OCI evidence are established M1 gates | Preserve `Paper`/Journey/Galaxy/Workspace/localization/RTL contracts; maintain canonical E2E coverage and browser visual inspection (not build/test alone); expose evidence persistently; no weakening/skipping essential tests |

**Dependency and tooling facts:**

- No schema migration or new dependency is inherently required for the visual redesign. `three@^0.180.0` is already present; any proposal to add a package (including React Three Fiber or motion/effects libraries) requires a separate dependency/security review rather than being smuggled into a visual PR.
- `apps/web/components/journey/journey-universe.ts` and `journey-atlas.tsx` already manage Three.js resources/disposal, software-renderer probing, reduced motion and quality modes; reuse these patterns rather than introducing a second rendering architecture.
- Existing Galaxy Playwright spec writes tracked screenshots under `docs/reports/galaxy-visual-qa/` when run; in M1 validation this dirtied those tracked files and they were restored. M2 must deliberately update screenshot artifacts with explicit staging, not accidentally commit test side effects.
- Galaxy and Journey are localized through six message catalogs; any new labels/ARIA strings must be added across all locales with RTL-safe layout.
- Walkthrough publication requires replacing an existing GitHub pre-release asset; this is an external publication action to be performed only in the dedicated M2-C step after final visual acceptance, with verification of the new asset and historical labelling of the old one.
- Hardware-GPU FPS has not been verified on the validation host (software rendering only); M2 must define measurable quality tiers, fallback behavior and realistic performance validation rather than claiming GPU performance without evidence.

## 7. Identified risks and blockers

**Blockers to initializing M2 from clean `main`: none.** The following risks must be managed:

1. **Stale/misleading `wip-m2` branch (high impact if mistakenly reused):** 222 commits behind, dirty old product-vision documents and Docling sidecar work with assumptions that conflict with current multi-Journey, routing and new visual direction. **Mitigation:** keep it untouched as historical reference; start M2 from a new clean worktree of `origin/main`; never merge or cherry-pick it without a separately reviewed decision.
2. **Conflicting old UX visual guidance:** `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md` predates the 3D direction and labels ambient decoration/gradients negatively, proposes an old palette/route model and React/SVG-only prototyping. **Mitigation:** author a new M2 visual design contract that preserves valuable principles (scholarly calm, continuity, shared resources, path-ownership color) while explicitly superseding old visual/route assumptions; do not copy old docs as authority.
3. **3D performance/accessibility/RTL/mobile regressions:** richer classical-paper geometry, volumetric lighting and ornament can hurt frame rate, legibility, keyboard access and small-screen layouts; validation host lacks hardware GPU. **Mitigation:** quality tiers/LOD/disposal, reduced-motion and 2D fallbacks, accessible names/node lists/keyboard selection, color + stitch/label alternatives, 390 px and Persian RTL visual QA, and hardware-GPU measurement where available.
4. **Galaxy entry-point fragmentation:** Portal, full Explorer and fallback could drift into multiple visual implementations. **Mitigation:** unify the visual grammar and preserve one canonical Galaxy implementation/CSS/3D engine across Library and Journey entry points; keep origin/context return behavior.
5. **Tracked visual artifacts/test churn:** Galaxy screenshot tests write tracked PNGs; new visuals require updating snapshots and visual QA coverage without weakening the 47-test canonical regression suite. **Mitigation:** intentionally refresh screenshots in the relevant milestone, explicit staging, keep functional selectors/context assertions intact, run all required checks.
6. **Historical docs/media drift:** README/docs/media still present old visuals and pre-M1 provenance (81 migrations, process-sandbox Agent capture). **Mitigation:** M2-C replaces walkthrough/screenshots and updates provenance; until then old material remains identified as historical/current-as-of-its-capture.
7. **Scope creep into schema/backend/Agent runtime:** visual work could tempt new domain/navigation models or Agent configuration changes. **Mitigation:** no schema/migrations/dependencies or runtime security-default changes without separate review; visual features are projections over existing canonical snapshots/services.
8. **Evidence non-persistence/rerun cost:** manual QA screenshots were ephemeral and full suites/Hermes OCI are expensive to rerun. **Mitigation:** retain reproducible capture scripts and persistent evidence locations for M2; rerun applicable canonical checks per PR and full regression at M2 acceptance.

## 8. Recommended implementation sequence

1. **M2-0 — Visual Design Contract and QA Baseline (first M2 milestone; preparation only):**
   Write a concise, English-only M2 visual design contract and acceptance matrix from the current brief and this audit; define shared principles, palette/translucency/material/lighting/typography tokens, 3D document/ornament/camera strategies, Galaxy-vs-Journey identity, accessibility/fallback/performance rules, six-locale/RTL and responsive viewport matrix, persistent screenshot/evidence workflow and mapping to ROADMAP M2-A/B/C/D. Add a reproducible visual-QA capture harness/baseline without changing production Galaxy/Journey behavior, schema, dependencies or navigation. Exit: contract and baseline captures reviewed, M2-1 scope unambiguous.
2. **M2-1 — Galaxy Classical-Paper 3D Redesign (M2-A):**
   Replace sphere/glow node rendering with classical scholarly-paper objects and a deep interstellar scholarly environment; implement lighting/depth/typography/relationship legibility and smooth overview↔focus camera transitions; align Portal, full Explorer and accessible fallback; keep canonical Paper/provider/provenance/identity/context-return/localization/accessibility invariants and all Galaxy E2E scenarios; update visual screenshots and document evidence.
3. **M2-2 — Research Journey Elevated Presentation (M2-B):**
   Establish wide top-down/isometric opening framing of the Persian Carpet, guided approach along active researcher path, focused inspection and smooth return; deepen Persianate illumination/tilework/muqarnas/arabesque craft and ethereal lighting; preserve multiple Journeys, shared resources, path-ownership translucent colors/stitch cues, node/thread port semantics, path rail/inspector/report/2D views/Manage, keyboard/mobile/RTL; validate with browser visual QA and existing Journey/Galaxy-return tests.
4. **M2-3 — Product-Wide Consistency Integration (M2-C):**
   Evaluate and, where needed, align shared visual tokens/components across Workspace navigation, Library, Document Intelligence, Agent interface, resources, tasks, reports and deliverables; verify all six locales/RTL and responsive breakpoints; preserve canonical routing/domain models and add focused regression/visual coverage. No duplicate navigation architecture.
5. **M2-4 — Full Walkthrough, Documentation and Final M2 Acceptance (M2-D):**
   Re-record the complete walkthrough from the accepted integrated app; replace the primary walkthrough asset on `docs-walkthrough-2026-12`, verify accessibility/metadata, update README/docs/media/screenshots and provenance; mark previous media historical until replacement verified; run full canonical regression/manual browser QA/required CI checks; report evidence and any accepted limitations. Never create a `v0.1.0` tag/release unless separately instructed.

## 9. Exact recommended starting commit and worktree

- **Recommended starting commit:** `8eba83571cc8d1f8638f15b381ab33190095e048` (authoritative M1 `main`, verified in this audit). This audit report is added by a documentation-only PR on top of that commit; branch M2 from the resulting `origin/main` (which contains this report) or directly from `8eba835` if the report is not needed in the branch. Confirm `git merge-base --is-ancestor 8eba83571cc8d1f8638f15b381ab33190095e048 HEAD` before implementation.
- **Recommended worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign` (does not currently exist).
- **Recommended branch:** `feat/m2-visual-redesign`.
- **Creation after the audit PR merges (do not run during this audit):**

  ```bash
  git -C /home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit fetch origin --prune
  git -C /home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit worktree add \
    -b feat/m2-visual-redesign \
    /home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign \
    origin/main
  ```

- **Do not use** `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` as the M2 implementation worktree; preserve it untouched along with the primary worktree, `feat-m10c1`, and all other existing worktrees.

## 10. Audit verdict

**PASS WITH LIMITATIONS**

**Why PASS:** remote `main` exactly matches the authoritative M1 baseline; merged PR history, tags/releases and open-PR state are as expected; final `main` has all eight required checks green, successful final CI/CodeQL/Deployment smoke runs, policy-passing container scan with image identity/artifacts, verified upgrade/DB/Python/build evidence, and Hermes manifest/local evidence consistent with the reports; primary and dirty WIP worktrees and the untracked consolidation report are preserved; M2 scope, existing work, conflicts, risks, sequence and starting point are established without changing application code, schema or dependencies.

**Limitations:**

1. Full DB-gated suites, canonical Playwright, manual browser QA and Hermes production OCI validation were not re-executed in this audit; evidence was verified from final-main CI logs/artifacts and retained final-candidate logs/JSON, and the report records this distinction. Manual-QA screenshots were ephemeral and are no longer on the host.
2. The M1 reports use “final main” wording for the validated code candidate `f94316a` in several places; actual final `main` is the docs/operator-only merge `8eba835`. Final-main CI and image-policy evidence were independently verified here; historical reports were intentionally not rewritten.
3. The current M2 brief includes product-wide visual consistency and additional Persianate/translucency/Three.js details beyond the existing high-level `ROADMAP.md` M2 bullets; M2-0 must make them explicit in the design contract/acceptance matrix.
4. `wip-m2` is stale and conflicts with current architecture and the new visual direction; it is preserved as historical reference and must not be treated as an M2 foundation. Its untracked Docling sidecar/benchmark work belongs to separate deferred Document Intelligence review.

No critical verification failed; no automatic repair was attempted or needed.

## Appendix A — First M2 milestone implementation prompt (M2-0)

> Implement **M2-0 — Visual Design Contract and QA Baseline** for ResearchFlow. Start from a new clean worktree at `/home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign` on branch `feat/m2-visual-redesign` from `origin/main` (includes authoritative M1 baseline `8eba83571cc8d1f8638f15b381ab33190095e048` and `docs/release/M1-BASELINE-AUDIT-AND-M2-INITIALIZATION.md`). Do not use or modify the primary worktree, `wip-m2`, `feat-m10c1`, or any user-owned dirty worktree.
>
> First inspect the current implemented M1 visuals on `main`: Galaxy (`apps/web/components/galaxy/galaxy-canvas.tsx`, `galaxy-portal.tsx`, `galaxy-explorer.tsx`, `galaxy-fallback.tsx`, `apps/web/lib/galaxy/model.ts`, Galaxy APIs/tests) and Research Journey (`apps/web/components/journey/journey-atlas.tsx`, `journey-universe.ts`, `journey-experience.tsx`, `journey-model.ts`, `journey-concept-studio.tsx`, `apps/web/lib/journey.ts`, Journey APIs/multi-Journey schema/tests), plus the Workstation shell, Library, Document Intelligence, Agent, tasks, reports and locale catalogs.
>
> Deliverables:
> 1. `docs/product/M2-VISUAL-DESIGN-CONTRACT.md` (English only) establishing the M2 design and acceptance contract: **Galaxy** classical scholarly-paper physicality in a deep three-dimensional interstellar environment (no planets, spheres/moons, glowing balls, generic nodes or ordinary rectangular cards), 3D depth/lighting/camera/typography/relationship readability and smooth overview↔focused exploration; **Journey** wide elevated top-down/isometric Persian Carpet establishment → smooth active-path approach → focused inspection → return to overview, preserving multiple independent Journeys per Workspace and shared canonical resources, with distinct coordinated translucent path-ownership colors and non-color cues (color never encodes resource type), and Persianate illumination/geometric patterns/tilework/muqarnas/arabesque with ethereal sophisticated lighting (not generic sci-fi/Western fantasy); product-wide visual-consistency rules across shell/Library/Document Intelligence/Agent/resources/tasks/reports; mandatory invariants (one canonical `Paper` model, Workspace-authoritative routing, one unified Galaxy implementation across entry points, six locales and RTL); accessibility/keyboard/reduced-motion/fallback/performance rules; and an acceptance/evidence matrix mapping `docs/release/ROADMAP.md` M2-A/B/C/D.
> 2. A reproducible persistent visual-QA capture workflow/script or spec (and documented commands) covering initial/overview, focused/selected, dense, camera transitions, responsive mobile/desktop and English LTR/Persian RTL for Galaxy and Journey, writing durable artifacts under a documented repo/evidence location rather than ephemeral `/tmp`; capture baseline images from the current M1 implementation for before/after comparison. Do not add new dependencies; use existing Three.js/Playwright/tooling.
> 3. A clear M2-1 implementation brief derived from the contract: exact files, reusable components/APIs to preserve, components requiring redesign, test/E2E coverage, risks and acceptance criteria.
>
> Non-goals for M2-0: do not redesign Galaxy/Journey production visuals yet, do not change application behavior, Prisma schema/migrations, auth/tenancy, Agent/Hermes runtime defaults, package manifests/dependencies, CI policies, or navigation/domain models. Do not reuse or merge `wip-m2` (its docs are stale and conflict with current multi-Journey architecture/new visual direction; its Docling sidecar is separate deferred work). Do not create a `v0.1.0` tag, GitHub release or public deployment. Preserve historical M1 reports and existing media/walkthrough assets until M2-C replaces them.
>
> Validate with lint/typecheck and any added harness/spec plus relevant existing unit/E2E checks; stage files explicitly (never `git add -A`); open a normal PR against `main`; wait for all eight required checks; merge only when green. Final response must include changed files, commands/results, persistent baseline artifact locations, limitations, and the M2-1 handoff brief.
