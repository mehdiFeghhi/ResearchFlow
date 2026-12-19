# ResearchFlow Release Roadmap

This file tracks release workstreams and deferred product work that must not be silently dropped.
It is a planning aid; authoritative release criteria live in
[`docs/engineering/RELEASE_PROCESS.md`](../engineering/RELEASE_PROCESS.md).

## M1 — Release Blocker Resolution and Production Hardening

**Status:** **COMPLETE — release blockers resolved; final candidate validated** on integrated code candidate `f94316aaa232cdd917182b211509acb603f787a1` (no `v0.1.0` tag or release created). Final evidence:
[`M1-FINAL-REGRESSION-REPORT.md`](./M1-FINAL-REGRESSION-REPORT.md) and
[`M1-BLOCKER-RESOLUTION-REPORT.md`](./M1-BLOCKER-RESOLUTION-REPORT.md).
**Goal:** reach `RELEASE BLOCKERS RESOLVED — READY FOR FINAL CANDIDATE VALIDATION` without creating a tag/release.

Tracked scope (see [`M1-BLOCKER-RESOLUTION-PLAN.md`](./M1-BLOCKER-RESOLUTION-PLAN.md)):

- Container image hardening/scan policy gate, SBOM/image identity artifacts, dependency/Prisma tooling advisory
  disposition.
- Hermes canonical version manifest, rebuilt reproducible `1.0.0-rf.4` OCI rootfs with plugin 1.4.0/36 tools, real
  production OCI validation and Ollama context-size root-cause investigation.
- Worker lease fencing, bounded poison-task handling and idempotent/locked audit-spool drain with worker automation.
- Generic supported-baseline database upgrade rehearsal in required CI.
- Release engineering: version/image tag plan, prepared non-publishing release workflow, changelog/release notes,
  policy refresh, operator documentation accuracy.
- Final candidate full regression and manual browser validation.

## M2 — Galaxy & Journey Visual Redesign and Walkthrough Production

**Status:** **COMPLETE — M2-0, M2-A, M2-AUTH, M2-B, M2-C0, M2-C and M2-D complete; verdict PASS WITH DOCUMENTED LIMITATIONS.**
Final M2-4 evidence: [`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](../reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md), final 134-capture candidate under
[`docs/reports/m2-visual-qa/m2-4-candidate/`](../reports/m2-visual-qa/m2-4-candidate/), and the verified replacement walkthrough asset on
[`docs-walkthrough-2026-12`](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/docs-walkthrough-2026-12). No `v0.1.0` tag or public deployment was created by M2.
**Goal:** deliver the previously requested visual-experience workstream as a dedicated integrated milestone.
**Visual authority:** [`docs/product/M2-VISUAL-DESIGN-CONTRACT.md`](../product/M2-VISUAL-DESIGN-CONTRACT.md) and the reproducible QA workflow in
[`docs/product/M2-VISUAL-QA-WORKFLOW.md`](../product/M2-VISUAL-QA-WORKFLOW.md). M2-0 baseline evidence is under
[`docs/reports/m2-visual-qa/baseline/`](../reports/m2-visual-qa/baseline/).

### M2-0 Visual design contract and QA baseline

**Status:** **COMPLETE** — design contract, reproducible visual-QA harness/baseline and M2-1 handoff brief delivered; no
production visual redesign, schema, dependency or navigation change. Implementation mapping: **M2-0** (preparation).

- Authoritative design and acceptance contract: [`M2-VISUAL-DESIGN-CONTRACT.md`](../product/M2-VISUAL-DESIGN-CONTRACT.md).
- Reproducible Playwright visual-QA capture/comparison workflow, 25 persistent baseline captures across all required
  dimensions (initial/overview/focused/dense/camera transitions/loading/empty/error/fallback/desktop/mobile/English LTR/Persian RTL/reduced motion)
  and manifest: [`M2-VISUAL-QA-WORKFLOW.md`](../product/M2-VISUAL-QA-WORKFLOW.md), `apps/web/scripts/m2-visual-qa.ts`,
  `apps/web/scripts/compare-m2-visual-qa.ts`.
- M2-1 Galaxy implementation brief: [`M2-1-GALAXY-REDESIGN-BRIEF.md`](../product/M2-1-GALAXY-REDESIGN-BRIEF.md).
- Scope expansion recorded explicitly: **M2-C0 Product-wide visual consistency integration** (implementation milestone M2-3)
  is added below; existing M2-A/B/C/D commitments remain intact. Implementation milestone mapping: **M2-1 → M2-A**,
  **M2-2 → M2-B**, **M2-3 → M2-C0**, **M2-4 → M2-C + M2-D**.

### M2-A Literature Discovery Galaxy redesign

**Status:** **COMPLETE** — implementation milestone **M2-1** delivered and validated; verdict **PASS WITH DOCUMENTED
LIMITATIONS** (software WebGL evidence only; no hardware-GPU FPS claim). Evidence:
[`M2-1-GALAXY-REDESIGN-REPORT.md`](../reports/m2-visual-qa/M2-1-GALAXY-REDESIGN-REPORT.md),
candidate captures and comparison under [`docs/reports/m2-visual-qa/m2-1-candidate/`](../reports/m2-visual-qa/m2-1-candidate/).

Implementation milestone: **M2-1**. Contract acceptance IDs: **GAL-01–GAL-11**, **VIS-01–VIS-06**, **A11Y-01–A11Y-07**,
**PERF-01–PERF-05**.

- Delivered: classical folio document archetype (cloth boards, spine/gilt bands, ribbon, layered page block, hinged
  parchment title leaf with scholarly serif typography), classical celestial-atlas environment (engraved sky plate,
  deterministic three-layer star/dust field, warm key/cool rim lighting, fog), scholarly relationship filaments with
  color+dash+glyph/arrow semantics, 720 ms contextual camera transitions, priority/collision-aware labels, unified
  document glyph in Portal and 2D fallback, localized loading/empty/error/fallback states, software/low and balanced
  quality tiers, visibility pausing and full resource/context disposal. Validated with 96 focused Vitest tests,
  production build, 10 Galaxy/Journey E2E scenarios plus 3 Journey positioning/report scenarios, 25-image M2 visual QA
  candidate capture/comparison, scoped axe scans (0 violations), software-WebGL performance (28 FPS average, 243 draw
  calls, 12.4k triangles) and 10 client-side mount/unmount cycles (30 contexts created / 30 lost, no WebGL errors).
- Rework Galaxy around **recognizable classical scholarly documents floating in a deep three-dimensional interstellar
  environment**.
- Papers must not look like planets, spheres/moons, glowing balls, generic graph nodes or ordinary rectangular cards.
  Use archival/aged-paper physicality: document thickness/layered edges, subtle folds/surfaces, refined borders and
  readable typography; titles/essential bibliographic metadata visible where appropriate.
- Improve 3D spatial environment: meaningful depth/scale, multiple star/celestial layers, atmospheric perspective,
  subtle volumetric effects, refined lighting/shadows/material response, ambient illumination, restrained particles,
  natural spatial distribution, smooth camera/navigation/zoom and clear foreground/midground/background hierarchy.
- Preserve paper identify/select/inspect/expand, title/metadata access, relationship types/evidence/provenance, dense
  region readability/navigation/accessibility, canonical Paper identity, provider abstraction/provenance, Galaxy
  sessions/navigation, Library→Galaxy and Journey→Galaxy entry, context-preserving return, localization and one unified
  Galaxy implementation across every entry point.
- Required browser visual QA: initial view, classical papers in space, dense clusters, selected paper/inspector,
  zoom/depth variations, paper relationships, camera transitions, responsive layouts; papers that still read as
  planets/nodes/cards fail acceptance.

### M2-AUTH Authentication experience redesign

**Status:** **COMPLETE** — delivered and validated as an additional M2 visual scope; verdict **PASS WITH DOCUMENTED
LIMITATIONS** (no manual screen-reader/touch/Firefox/WebKit session; performance measured in local headless Chromium).
Evidence: [`AUTH-EXPERIENCE-REDESIGN-REPORT.md`](../reports/auth-visual-qa/AUTH-EXPERIENCE-REDESIGN-REPORT.md),
captures and manifest under [`docs/reports/auth-visual-qa/`](../reports/auth-visual-qa/). This scope does not replace
the M2-B, M2-C0, M2-C or M2-D commitments below.

- Redesigned `/login` and `/signup` as a Persianate architectural threshold: procedural turquoise girih tilework,
  four-centred pointed arch with muqarnas vault lines, radial rosette geometry, flowing turquoise veins, restrained
  gold/lapis accents and integrated ResearchFlow branding; no raster background, external font or Three.js scene.
- Sign in presents an already-open warm threshold with door leaves and calm rosette; sign up unfolds a larger radial
  composition with an ascending illuminated path. Both share tokens, typography, form-control design, localization,
  RTL behavior and motion principles.
- Added CSS-only staged entrance with complete base-state fallback, localized copy across all six locales, password
  visibility toggle, and a 520 ms confirmed-success threshold transition (immediate under reduced motion) with
  progressive-enhancement sign-in fetch and native POST fallback.
- Preserved authentication API routes, session/cookie behavior, validation, rate limiting, redirects, middleware and
  security headers, schema and dependencies; no OAuth provider flow exists in the current auth surface.
- Validated with 51 focused Vitest tests, full web Vitest suite (220 files / 1,859 tests passed), production build,
  auth/password-reset/auth-experience/product-milestone Playwright suites, 15 QA captures plus 3 entrance frames,
  24 six-locale layout checks (0 failures), 6 axe scans (0 violations), keyboard/reduced-motion checks and local
  performance metrics (form ready 115 ms, FCP 136 ms, 151 KB transfer).

### M2-B Research Journey elevated presentation

**Status:** **COMPLETE** — implementation milestone **M2-2** delivered and validated; verdict **PASS WITH DOCUMENTED
LIMITATIONS** (software WebGL evidence only; no hardware-GPU FPS claim; no manual screen-reader/touch or Firefox/WebKit
session). Evidence: [`M2-2-JOURNEY-REDESIGN-REPORT.md`](../reports/m2-visual-qa/M2-2-JOURNEY-REDESIGN-REPORT.md),
implementation brief [`M2-2-JOURNEY-REDESIGN-BRIEF.md`](../product/M2-2-JOURNEY-REDESIGN-BRIEF.md), candidate captures,
`manifest.json` and `comparison.json` under
[`docs/reports/m2-visual-qa/m2-2-candidate/`](../reports/m2-visual-qa/m2-2-candidate/).

Implementation milestone: **M2-2**. Contract acceptance IDs: **JRN-01–JRN-12**, **VIS-01–VIS-06**, **A11Y-01–A11Y-07**,
**PERF-01–PERF-05**.

- Delivered a calmer, elevated Persian research carpet: refined lapis/parchment/turquoise/gold palette, readable main
  cartouche border and guard bands, woven field/relief, medallion/rosette, glazed muqarnas illumination crown replacing
  generic glass crystals, deterministic seeded atmosphere dust, and explicit WEBSITE diamond-cartouche family plus
  non-color status seals.
- Added deterministic camera helpers and eased 900 ms establishing/path/node transitions with latest-command-wins,
  reduced-motion instant landing, smooth Recenter/Home, Escape return, and path-focus framing; establishing overview is
  50° elevation with 29/29 fixture nodes visible (100%) on desktop/tablet and compact mobile framing with ≥4 nodes.
- Preserved canonical shared resources (one node per `(entityType, entityId)`, multiple path participants/ports with
  pattern-shaped non-color port beads), eight ownership colors/stitch patterns, overlapping/diverging paths, multiple
  Journeys, path rail, inspector/report, Galaxy portal, layout editing and all 2D views.
- Added an interactive 2D SVG carpet fallback map for WebGL-unavailable/context-loss states, real context-loss/restore
  recovery (114 draw calls / 174,558 triangles / 29 visible nodes restored), localized loading/error states and six-locale
  fallback copy.
- Validated with focused camera/model/fallback tests, new 7-test Journey browser regression spec, existing Journey
  bounded-read/positioning/report specs (8 passed), Galaxy context specs (5 passed), production build, 32-capture
  candidate matrix, 5 axe scans (0 violations), software-WebGL frame statistics (~19 FPS average low tier on the
  validation host; not a hardware benchmark) and comparison against the persistent baseline.
- Original M2-B acceptance requirements (elevated establishing camera, multiple nodes/paths, selection/inspection,
  shared-resource participation, path navigation/return, Persian Carpet foundation, distinct identity from Galaxy and
  browser visual QA across responsive/RTL/LTR states) are all satisfied by the above delivery.

### M2-C0 Product-wide visual consistency integration (scope expansion)

**Status:** **COMPLETE** — implementation milestone **M2-3** delivered and validated; verdict **PASS WITH DOCUMENTED
LIMITATIONS** (software-WebGL-only visualization evidence; no manual screen-reader/touch/Firefox/WebKit session).
Evidence: [`M2-3-DESIGN-SYSTEM-REPORT.md`](../reports/m2-visual-qa/M2-3-DESIGN-SYSTEM-REPORT.md), implementation brief
[`M2-3-DESIGN-SYSTEM-BRIEF.md`](../product/M2-3-DESIGN-SYSTEM-BRIEF.md), architecture
[`DESIGN-SYSTEM.md`](../product/DESIGN-SYSTEM.md), candidate captures and manifest under
[`docs/reports/m2-visual-qa/m2-3-candidate/`](../reports/m2-visual-qa/m2-3-candidate/).
Contract acceptance IDs: **UX-01–UX-06**, **INV-01–INV-09**, **VIS-01–VIS-06**, **A11Y-01–A11Y-07**.

- Delivered one centralized semantic token system (`globals.css` RGB channel variables + Tailwind semantic mapping) with
  complete Night and Day token sets, typography/spacing/geometry continuity, theme-aware status/contrast/elevation roles,
  shared component migration, and an accessible Settings → General appearance control (Light / Dark / System).
- Implemented Light, Dark and System modes with OS-preference following, explicit-choice stability, anti-flash SSR
  initialization (cookie + nonce head script + hydration-safe provider), local cookie persistence and account-level
  `User.preferredTheme` persistence through the existing profile API (minimal additive migration).
- Delivered a first-class Persianate daylight environment (parchment/ivory/limestone, turquoise glazing, lapis ink,
  muted gold, restrained ornament) while preserving and refining the existing Night identity across shell, Library,
  Document viewer chrome, Agent, tasks, reports, websites, settings, admin, authentication, Galaxy and Journey.
- Added theme-aware Three.js/SVG adapters: Galaxy night atlas / daylit vellum atlas with in-place environment/graph
  material updates; Journey night lapis carpet / daylight garden carpet with in-place environment rebuild and node/thread
  theming; authentication sunlit limestone threshold; themed SVG fallbacks/2D views; camera/selection/focus/inspector
  state preserved across OS theme changes.
- Validated with theme token/contrast/state/provider/component/visualization unit tests, browser theme-system spec
  (SSR theme, System/OS changes, persistence/reload/login sync, Journey/Galaxy state preservation), existing Journey/
  Galaxy/auth regressions, production build, 43-capture Light/Dark/System matrix, 12 axe scans (0 violations), theme
  comparison/luminance evidence and measured theme-switch latency with no reload.

### M2-C Full walkthrough re-record and GitHub publication

**Status:** **COMPLETE** — implementation milestone **M2-4**. Re-recorded on the final integrated production build as a
continuous 1440×900 30 fps H.264/AAC MP4 with burned-in English captions (86.038 s, 19 scenes), replaced the existing
`researchflow-walkthrough.mp4` asset on `docs-walkthrough-2026-12` and verified by download (SHA-256
`f77a1e9aab77c2a3e46f82de1ca97e0db306e835d43a11572d0c746bf566ace6`); refreshed 20 product screenshots and
`docs/media/README.md` provenance/storyboard. Evidence:
[`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](../reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md).

Implementation milestone: **M2-4**. Depends on accepted M2-A, M2-B and M2-C0; historical media remains historical until
replaced and verified.

- Re-record the **entire** walkthrough using the final integrated application after both visual experiences are accepted;
  do not edit/append to the old video. The old 2:19.6 walkthrough at the existing docs pre-release remains historical
  until replaced.
- Camera choreography: Journey elevated establishing → descent/approach → node inspection → path-following → elevated
  return; Galaxy interstellar establishing → paper reveal → approach → selection/inspection → nearby relationship
  exploration → zoom/navigation. Deliberate pacing; no abrupt jumps/excessive rotation/obscured labels/long static shots.
- Video production target: high-quality MP4, 1440×900 or higher, ≥30 FPS, H.264, AAC when audio/narration included,
  clear English captions, professional pacing/transitions; duration driven by meaningful demonstrated functionality.
- Use realistic demo data and verified functioning workflows; tell a coherent product story connecting Journey, Galaxy
  and the broader ResearchFlow workstation.
- Upload to existing GitHub walkthrough release (`docs-walkthrough-2026-12`), replacing the previous primary walkthrough
  asset, preserving discoverability/role; update README/docs references if URL/metadata changes; verify the new asset is
  accessible and the old video is no longer presented as current; report exact release URL and published asset name.
- Update all screenshots/docs visuals showing old Galaxy design and materially changed Journey presentation; update media
  provenance/storyboard (`docs/media/README.md`).

### M2-D Regression and integration acceptance

**Status:** **COMPLETE — PASS WITH DOCUMENTED LIMITATIONS** — implementation milestone **M2-4**. Final browser-based
visual inspection recorded 134 final captures across 21 surfaces, 27 axe scans with 0 violations, 0 horizontal overflow,
61/61 Light/Dark pairs compared, six-locale/RTL checks, keyboard/reduced-motion/forced-colors evidence, theme
persistence/OS-change state preservation and Journey→Galaxy→return context preservation; the 25-spec/115-test
release-critical browser suite and required PR #51 checks (including the new Browser E2E job, DB migrations, image scan
and Compose smoke) are green. Two steps are explicitly marked covered-with-limitation (stored-PDF surface without local
MinIO; production-disabled Agent live runtime) in
[`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](../reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md).

Implementation milestone: **M2-4** (with M2-C). Final M2 acceptance requires browser-based visual inspection, not
build/test passes alone.

- Preserve canonical Paper identity, Journey architecture, Galaxy architecture, workspace-authoritative navigation,
  context preservation, shared resources, researcher-specific paths and localization.
- Run relevant automated tests/manual browser validation for Galaxy navigation/selection/search/filtering/relationship
  expansion, Journey node selection/path navigation/context preservation, Library→Galaxy→return, Journey→Galaxy→return,
  localization/RTL and responsive behavior; no duplicate Paper models or Galaxy implementations.
- Final M2 acceptance requires browser-based visual inspection (not build/test passes alone), functional regression,
  documentation updates, and verified GitHub video replacement.

## Production Deployment & Operational Acceptance

**Status:** **COMPLETE — verdict READY WITH DOCUMENTED LIMITATIONS** (2026-12-19; PR #53 code commit `6969805` plus acceptance reports).
**Goal:** validate that the stabilized application can be deployed, operated, recovered and maintained in a realistic production environment without public release activity.

- **Operational fixes delivered (PR #53):** repaired SMTP STARTTLS negotiation (previously every real STARTTLS server was rejected with `smtp_tls_required`) and repaired the optional Compose `external-search` service command to invoke `tsx` directly with Node instead of removed `pnpm`.
- **Executed evidence:** isolated native production rehearsal with PostgreSQL 16.14 (fresh 83 migrations + 80→83 upgrade), isolated MinIO bucket-scoped app/read-only backup identities and private PDF persistence, Qdrant v1.20.3 (collection/persistence/outage/recovery), real BGE-M3 embedding service and hybrid retrieval 10/10, Apache TLS reverse proxy with HSTS/CSP/secure cookies, SMTP STARTTLS/AUTH delivery, local Ollama real provider connection/streaming/tool-call, live OpenAlex/Crossref/arXiv health/search, Chromium 159 + Firefox 151 browser/axe flows, encrypted backup + full isolated restore (including restored app startup, PDF integrity, hybrid retrieval and 2 Hermes homes / 616 files verified), Agent OCI smoke + **51/51 isolation PASS**, Agent disabled-by-default behavior, and required CI Deployment smoke (actual Docker image/SBOM/Trivy policy + Compose first-use smoke) passing on the fix commit.
- **Documented limitations/conditions:** local Docker unavailable (CI Compose/image evidence authoritative); 10 owned unexpired HIGH container exceptions remain (fresh scan 0 CRITICAL/10 HIGH, no new/blocking); paid hosted LLM/embedding APIs, external SMTP/Relay, live SearXNG and keyed scholarly providers not live-tested; WebKit and manual screen-reader/physical-touch sessions not performed (Chromium/Firefox passed); local 7B Agent conversational turn failed truthfully `empty_final_answer` at 16k and 32k context (requires capable model/provider before enabling conversational Agent); large-scale RTO/off-host backup/alert/public-TLS operator duties remain. No `v0.1.0` tag, GitHub Release, registry push or public deployment was created.
- **Reports:** [`INFRASTRUCTURE-READINESS-AUDIT.md`](../reports/production-acceptance/INFRASTRUCTURE-READINESS-AUDIT.md), [`CONTAINER-AND-SERVICE-VALIDATION.md`](../reports/production-acceptance/CONTAINER-AND-SERVICE-VALIDATION.md), [`SECURITY-ACCEPTANCE-REPORT.md`](../reports/production-acceptance/SECURITY-ACCEPTANCE-REPORT.md), [`EXTERNAL-INTEGRATION-VALIDATION.md`](../reports/production-acceptance/EXTERNAL-INTEGRATION-VALIDATION.md), [`BACKUP-AND-DISASTER-RECOVERY-REPORT.md`](../reports/production-acceptance/BACKUP-AND-DISASTER-RECOVERY-REPORT.md), [`BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md`](../reports/production-acceptance/BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md), [`DEPLOYMENT-REHEARSAL-REPORT.md`](../reports/production-acceptance/DEPLOYMENT-REHEARSAL-REPORT.md), [`FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md`](../reports/production-acceptance/FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md).

## Real-World Deployment & Release Candidate Qualification

**Status:** **COMPLETE — verdict READY WITH DOCUMENTED LIMITATIONS** (2026-12-19; baseline `b82c541`, documentation merged in PR #54 at `2a32176`).
**Goal:** validate the supported self-hosted non-Agent Profile A deployment and conditional host-native OCI Agent in an isolated, non-public staging environment.

- **Evidence:** clean deployment/restart/outage recovery; fresh 83 migrations + 80→83 upgrade; bucket-scoped MinIO/Qdrant v1.20.3/real BGE-M3/TLS proxy/TLS SMTP; 12 concurrent synthetic researchers with 0 HTTP errors over 4,366 requests; 51/51 security/isolation checks, 51/51 adversarial OCI isolation, 15/15 cross-user Agent isolation, 7/7 gateway/proxy auth; encrypted backup (6 artifacts) + isolated restore (DB/S3/78 Qdrant points/Hermes/restored app login/PDF SHA/hybrid retrieval 11/11) + alert webhook delivery; 65 Playwright tests passed; real local vLLM Qwen3.5-4B provider and live OCI Agent turns succeeded (superseding the prior 7B limitation for capable tool-calling models).
- **Documented limitations/conditions:** ten owned unexpired HIGH container exceptions + ACC-02 operational risks pending explicit release-manager acceptance; no authorized public host/DNS/public-CA TLS/firewall/public bootstrap validation; off-host backup/timers/production alert destination not operational; built-in alerts missing for disk/cert/CPU-memory/queue/auth-failure/migrations; hosted/paid LLM/embedding/SMTP relay/live SearXNG/keyed providers unvalidated; WebKit/manual screen-reader/touch/real forced-colors not tested (Chromium 159 + Firefox 151 passed); tested capacity limited to 12 users/one host/20 s levels; local Docker absent (CI authoritative; required checks green on current main).
- **Reports:** [`FINAL-RELEASE-CANDIDATE-QUALIFICATION.md`](../reports/real-world-qualification/FINAL-RELEASE-CANDIDATE-QUALIFICATION.md) and phase reports under `docs/reports/real-world-qualification/`.

## v0.1.0 Release Authorization & Public Deployment Readiness

**Status:** **AUDIT COMPLETE — verdict READY WITH DOCUMENTED LIMITATIONS; publication NOT authorized** (2026-12-19; baseline `2a32176`).
**Goal:** final release audit, release package preparation, explicit go/no-go recommendation, stop at authorization boundary.

- Verified current main clean at `2a32176`, all 9 required checks green (CI `50417764516`, Deployment smoke `50417764413`, CodeQL `50417764409`), fresh image-scan artifact 0 CRITICAL/10 unchanged owned HIGH exceptions/0 blocking, dependency audit clean, 0 open code/dependency/secret-scanning alerts; no tag/release/registry/public deployment exists.
- Prepared release package: [`V0.1.0-RELEASE-NOTES.md`](./V0.1.0-RELEASE-NOTES.md), [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](./V0.1.0-RELEASE-VALIDATION-REPORT.md), [`V0.1.0-RELEASE-DECISION.md`](./V0.1.0-RELEASE-DECISION.md), [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](./V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md) (ACC-01/ACC-02 **pending explicit sign-off**), [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md), updated changelog/backup/operations/provider/Agent/deployment documentation, and fixed obsolete “Paper Viewer”/vendor-specific generic provider copy.
- **Boundary:** no `v0.1.0` tag, GitHub Release, public container image, DNS/firewall change, production secret, public deployment or Agent production enablement was created. Human authorization is required for those actions after the acceptance record is signed.

## Deferred / follow-up candidates (not required for v0.1.0)

- Optional embedding/SearXNG/paid-LLM/email live validation in representative deployments.
- Docling sidecar and OCR/VLM extraction support beyond current `FAST_TEXT`/operator-provided `STRUCTURED` boundary.
- Broader WebKit/Firefox and manual screen-reader accessibility coverage; retire stale legacy E2E fixtures.
- Multi-replica shared rate limiting and stronger CSRF tokens; legacy `/api/settings/*` route-workspace migration.
- Idle Hermes sandbox reaper and sandbox-token rotation/expiry policy.
- Additional release automation refinements only after first manual release execution validates the prepared workflow.
