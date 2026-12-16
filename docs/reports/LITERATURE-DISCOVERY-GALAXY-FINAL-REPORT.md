# Literature Discovery Galaxy — Final Delivery Report

Date: 2026-12-16

Implementation commit: `625b9f4` on branch `feat/literature-discovery-galaxy`
(base `main` at `0ef795e`). This report is committed as a follow-up docs commit
on the same feature branch.

## 1. Final verdict

**PASS WITH DOCUMENTED LIMITATIONS**

The Galaxy is implemented as a genuine integrated ResearchFlow environment with
canonical Paper identity, Library/Research Journey portals, full Galaxy
exploration, provider-independent data layer, explainable relationships,
async expansion, validated context-aware navigation, six-language UI, and
automated + browser visual verification. Limitations are explicit in section
16 (live external provider calls not exercised against upstream services; the
standalone worker is required for external async expansion; headless WebGL is
software-rendered; Semantic Scholar remains disabled by default for licensing).

## 2. Implemented capabilities

- Compact live circular **Galaxy Portal** on Library paper pages/previews and
  inside Research Journey Paper node details; hover/focus preview, click
  inspect, Enter Galaxy / Expand in Galaxy, provider-error retry, origin-aware
  links.
- **Full-screen Galaxy** at `/w/[workspaceId]/galaxy`: deterministic spatial
  layout, Three.js WebGL scene (nodes, glow, typed edges/arrows/dash styles,
  restrained starfield/nebula, camera focus/zoom/reset/history, reduced motion,
  software-renderer handling), interactive 2D SVG fallback when WebGL is
  unavailable, accessible paper list/inspector/search/filters/legend.
- **Unified entry**: Library paper/preview, Research Journey Paper node,
  Library list link, direct Galaxy search, workspace nav rail — all resolve to
  the same canonical `Paper.id` and same Galaxy component/API.
- **Search** with explicit scopes: current galaxy (client), My Library
  (canonical Library catalog), Scholarly catalog (internal + enabled external
  providers, provider errors isolated).
- **Filters**: relationship type, year range, author, venue, source provider,
  with hidden count and clear.
- **Graph interactions**: select, inspect, focus/center camera, explore from
  paper (loads new neighborhood without leaving Galaxy), expand
  references/citations/related/similar, camera back/reset/zoom, keyboard
  shortcuts, return to origin.
- **Explainable relationships**: CITES, RELATED, BIBLIOGRAPHIC_COUPLING,
  CO_CITATION, SEMANTIC_SIMILARITY, SHARED_AUTHOR, SHARED_TOPIC,
  SHARED_VENUE with provenance/evidence/score/derivation/timestamp.
- **Canonical identity resolution** + external identity provenance table.
- **Persistence**: saved explorations (per user/workspace), provider config,
  external identities, relationships, license-aware cache; camera/zoom/hover
  stay transient.
- **Library workflow reuse**: save discovered canonical paper creates existing
  `WorkspacePaper` + `LibraryResource` (no alternative Library); open reader
  uses existing `/papers/[paperId]`.

## 3. Architecture and important design decisions

- Extended existing canonical `Paper` and reused `paper-identity.ts` /
  `paper-publication.ts` advisory-lock service; no duplicate Paper/Library/
  Document/Workspace/Journey models.
- Scholarly providers isolated behind `ScholarlyProvider` + registry; adapters
  return normalized records; credentials never reach clients.
- Local derivations are bounded to readable Library papers; external expansion
  runs through existing `BackgroundTask` + standalone worker (`galaxy.expand`),
  with provider failure isolation.
- Relationship evidence is never fabricated: citation facts come from provider
  data; coupling/co-citation counts from stored CITES edges; shared metadata
  from exact normalized overlap; semantic similarity from configured workspace
  embeddings with honest lexical fallback evidence.
- Galaxy has its own celestial visual language inside the existing Midnight
  Atlas token system; Research Journey's Persian carpet and domain model were
  not replaced or changed.
- Navigation origin is encoded in allowlisted workspace-scoped parameters and
  return URLs are reconstructed from known route templates (no arbitrary
  redirect URLs).

## 4. Database changes and migrations

Additive migration:
`packages/db/prisma/migrations/20261216120000_literature_discovery_galaxy/migration.sql`

- `Paper`: nullable `venue`, `citationCount`, `citationCountSource`.
- `GalaxyRelationshipType` enum + `PaperRelationship` (unique per
  source/target/type, CHECK distinct papers).
- `PaperExternalIdentity` (unique provider/externalId, confidence 0–1,
  provenance JSON, normalized fallback fields).
- `ScholarlyRecordCache` (provider/cacheKey unique, expiresAt).
- `GalaxyProviderConfig` (workspace/provider unique, TTL check 1–720, encrypted
  credential envelope + destination, license acknowledgement).
- `GalaxyExploration` (workspace/user scoped saved state).

Verified with fresh disposable PostgreSQL databases via `prisma migrate deploy`.

## 5. API endpoints and services

Endpoints under `/api/w/[workspaceId]/galaxy` (all route-workspace authorized,
no-store responses):

- `GET /galaxy?paperId=…&portal=1&limit=…` — bounded neighborhood.
- `POST /galaxy/expand` — validates paper/modes, enqueues `galaxy.expand`
  task when a provider can satisfy the mode; otherwise returns `queued:false`.
- `POST /galaxy/search` — `library` or `scholarly` scope.
- `POST /galaxy/resolve` — canonical resolve of external provider id.
- `POST /galaxy/save` — save canonical paper through existing Library models.
- `GET /galaxy/providers`, `PUT /galaxy/providers/[provider]`,
  `POST /galaxy/providers/health` — public statuses, OWNER/ADMIN settings
  (enable/disable, cache TTL, license ack, encrypted write-only key), health.
- `GET/POST /galaxy/sessions`, `PATCH/DELETE /galaxy/sessions/[sessionId]` —
  saved explorations scoped to workspace + user.

Services: `lib/galaxy/{graph-service, identity, relationships, semantic,
expansion-task, registry, config, cache, http, navigation, model, internal-library,
workspace-registry, adapters/*}`.

## 6. Provider integration status

| Provider | Status | Verification |
| --- | --- | --- |
| Internal Library | Implemented, always enabled | DB + E2E scenarios A–D |
| OpenAlex | Adapter implemented; enabled by default; operator key/mailto optional | Unit tests with deterministic fetch; live upstream not exercised |
| Crossref | Adapter implemented; enabled by default; polite mailto | Unit tests (lookup, references, metadata); live upstream not exercised |
| arXiv | Adapter implemented; enabled by default; Atom parsing | Unit tests; live upstream not exercised |
| Semantic Scholar | Adapter implemented; **disabled by default**; license acknowledgement required; memory-only cache unless operator opts in | Unit tests (auth header, parsing, license gating); live upstream not exercised |

Resilience verified through unit/DB tests: rate-limit 429 with Retry-After
backoff, auth classification with no retry, timeout classification, retryable
upstream recovery, non-retryable validation, provider failure isolation in
expansion, credential redaction, and graceful self-hosted no-provider behavior.

## 7. Licensing and configuration limitations

Documented in `docs/architecture/GALAXY-PROVIDER-LICENSING.md` and `.env.example`:
per-provider terms/attribution homepages/terms URLs, operator-owned credentials,
destination-bound encrypted workspace credentials, cache rules, no credential
exposure, no hidden attribution, Semantic Scholar disabled-by-default and
persistent-cache restricted. Unresolved licensing (Semantic Scholar permitted
caching/redistribution scope) is explicitly left to operator review; no
centralized ResearchFlow key/service is required.

## 8. Frontend implementation

- `components/galaxy/galaxy-portal.tsx` (`GalaxyPortal`,
  `PaperGalaxyPortal`) — SVG/CSS live viewport.
- `components/galaxy/galaxy-explorer.tsx` + panels (`galaxy-paper-list`,
  `galaxy-search-panel`, `galaxy-filters-panel`, `galaxy-inspector`,
  `galaxy-providers-panel`, `galaxy-saved-panel`, `galaxy-legend`).
- `components/galaxy/galaxy-canvas.tsx` (Three.js dynamic import, scene/camera
  controls/raycast picking, cleanup, reduced motion, software renderer
  detection, responsive fit) and `galaxy-fallback.tsx` (interactive 2D SVG with
  pan/zoom/camera commands).
- `components/galaxy/context-memory.tsx` + `session-state.ts` for Library
  query/scroll and Journey state restoration.
- Journey integration only inside Paper node details; Library integration in
  paper preview/workspace headers and Library list entry link.
- CSS motion layer appended to `globals.css` with reduced-motion override.
- All six locale catalogs updated with the `galaxy` namespace and nav label;
  existing message parity tests pass.

## 9. Library and Research Journey integration

- **Library**: paper page/preview renders live portal (`data-testid="paper-galaxy-portal-slot"`),
  Library row links to Galaxy with validated query context, return restores
  Library query/scroll, save discovered paper reuses canonical Library models,
  saved paper opens existing reader.
- **Research Journey**: only adds Galaxy Portal inside Paper node details and
  session state capture/restore; Journey paths/layout/Persian carpet untouched.
  Return reproduces Journey URL context (journeyId/layout/entityType/entityId)
  and persisted node layout unchanged.

## 10. Context-aware navigation verification

Verified by unit tests, jsdom component tests and Playwright:
- Library → Portal → Galaxy → explore papers → return → Library with original
  `q` filter preserved (Scenario A).
- Journey → Portal → Galaxy → explore → return → Journey with URL context,
  selected node detail, and unchanged layout coordinates (Scenario B).
- Same canonical paper A from Library and Journey resolves to same portal/Galaxy
  `data-paper-id` and canonical API focal id (Scenario C).
- Return URLs are rebuilt from validated templates; arbitrary URLs/malformed
  ids/query keys are rejected/sanitized (navigation unit tests).
- Within Galaxy, multi-paper navigation stays in Galaxy and camera history
  restores previous camera state.

## 11. Automated test results

- Typecheck/lint (`pnpm --filter @paper-viewer/web lint`): passed.
- Production build (`pnpm --filter @paper-viewer/web build`): passed.
- Full web Vitest suite: **216 passed test files | 53 skipped; 1804 tests passed
  | 539 skipped** (skips are existing DB-gated suites without test DB env;
  includes new Galaxy unit, API route, semantic, navigation, model and jsdom
  component tests).
- Galaxy real-PostgreSQL suite (`lib/galaxy/galaxy.db.test.ts` with
  `GALAXY_TEST_DATABASE_URL` on disposable `researchflow_galaxy_test`):
  **8 passed** (identity resolution/dedup/conflict, relationship
  generation/provenance, local derivation, authorization/isolation, search/save,
  sessions, async expansion with provider failure isolation).
- Existing `app/messages.test.ts`: passed across all six catalogs/placeholders.
- Migration deploy verified on fresh `researchflow_galaxy_test` and
  `researchflow_galaxy_e2e` databases.

## 12. Browser E2E results

`apps/web/tests/galaxy.spec.ts` against production build + real PostgreSQL
(`researchflow_galaxy_e2e`), Chromium via `/usr/bin/google-chrome`:

**6 passed (41–43s):**
1. Scenario A — Library entry, portal inspection, full Galaxy, expand,
   paper navigation, return to Library context.
2. Scenario B — Research Journey paper portal, Galaxy exploration, return with
   Journey context/layout preserved.
3. Scenario C — Same paper/canonical Galaxy from Library and Journey.
4. Scenario D — External providers unavailable; internal exploration and
   graceful errors, provider drawer status.
5. Scenario E — Multiple provider identities resolve to one canonical Paper
   with preserved provenance.
6. Visual QA screenshot capture across desktop/mobile/RTL states.

## 13. Visual QA screenshots and findings

Screenshots: `docs/reports/galaxy-visual-qa/01-…11-…png` with README.
Captured: Library list, Library paper portal, Galaxy initial, inspector, search,
expanded graph, return-to-Library, Journey portal, mobile galaxy, mobile panel,
Persian RTL.

Findings fixed after inspecting rendered UI:
- raw `{venue}` legend placeholder → split short legend label vs explanation key
  across all locales;
- mobile inspector sheet covering scene on load → explicit selection opens it;
- camera framing/label scale clipping direct neighbors after focus → layout
  radii, camera distances, narrow-aspect fit, label scale adjusted;
- mobile controls overlapping bottom nav → controls raised;
- inspector raw source fallback for internal-only papers → localized fallback.

Rendering note: headless Chromium used software WebGL (SwiftShader/llvmpipe),
not a physical GPU; Three.js scene rendered successfully. 2D fallback is tested
in jsdom and implemented for browsers without WebGL.

## 14. Accessibility and localization results

- Keyboard: Tab-reachable controls, Enter/Space nodes/buttons, `/` search focus,
  `F` center selected, `R` reset, `+`/`-` zoom, `Esc` closes drawer/panel/
  inspector; accessible paper list and inspector complement canvas.
- ARIA labels/roles: portal nodes/tabs/lists, graph regions, controls, status
  and alerts; focus-visible preserved; 44px-ish mobile controls (min-h-10 on
  mobile toolbar, h-10 canvas controls).
- Reduced motion: matchMedia respected; portal stars/entry animation/camera
  transitions disabled.
- Localization: full new namespace across en, zh, fa, ar, fr, de; zero
  hardcoded user-facing strings in Galaxy components; Persian/Arabic RTL
  verified visually (fa screenshot) and structurally (logical properties,
  mirrored layout, RTL arrow flip). All six catalogs pass placeholder/key
  parity tests.

## 15. Performance observations

- Deterministic O(n log n) layout per graph change; bounded neighborhood
  (≤48 neighbors, ≤600 edges) and portal (≤8 nodes); local derivation bounded
  to ≤80 readable Library papers; external expansion bounded ≤12 records per
  provider per mode.
- Three.js uses no post-processing, capped pixel ratio, shared geometry/material
  patterns, hidden-tab render pause, sprite labels shown only when relevant,
  and fallback on WebGL failure. Async worker expansion with cache TTL and
  hourly idempotency avoids duplicate work.
- Component tests avoid unnecessary re-render loops (memoized layout/filter
  maps; polling stops after task completion/timeout). Physical GPU performance
  was not benchmarked in this environment.

## 16. Known limitations and deferred work

- Live external provider API calls were not performed in automated verification
  (no operator keys/network contract in this environment); adapters are tested
  with deterministic fake transport and E2E disables external providers via
  workspace config. Operators must verify live provider terms/availability.
- Semantic Scholar live behavior and agreement scope require operator review
  before enablement; persistent caching is restricted by default.
- External `galaxy.expand` and embedding-based semantic tasks require the
  standalone task worker (`scripts/task-worker.ts`) running; without it the UI
  reports pending/queued state while internal exploration remains functional.
- Embedding-based semantic similarity needs workspace embedding configuration;
  otherwise lexical similarity is shown with explicit evidence label.
- Visual QA ran in headless Chromium software WebGL; no physical GPU
  benchmarking.
- Provider licensing terms may change over time; re-review before production
  use.

## 17. Commit hash and branch

- Branch: `feat/literature-discovery-galaxy`
- Implementation commit: `625b9f4` (`feat(galaxy): add Literature Discovery Galaxy environment`)
- Base `main`: `0ef795e`
- This report and any docs follow-up are committed separately on the same
  branch.

## 18. Push status

Pushed successfully to `origin/feat/literature-discovery-galaxy` (tracking set
upstream). A follow-up docs commit records this push status on the same branch.
No merge or push to `main` was performed.

## 19. Confirmation regarding main

`main` was not modified or merged into. No merge into `main` was performed. The
pre-existing untracked file `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md`
was preserved untouched and not staged. Other worktrees were not modified.
