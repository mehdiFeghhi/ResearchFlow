# Literature Discovery Galaxy

> Status: implemented milestone architecture.
> Scope: a new immersive research environment inside the unified ResearchFlow
> Workstation. It reuses canonical `Paper`, `LibraryResource`, `WorkspacePaper`,
> `Journey`, `BackgroundTask`, workspace authorization, i18n and design tokens.

## 1. Repository reconnaissance (pre-implementation)

Inspection date: 2026-12-16. Branch: `main` at `0ef795e` (clean except one
intentionally untracked consolidation report in `docs/audits/`). Other active
worktrees (`worktrees/active/*`) were not modified.

### Existing relevant components and paths

| Concern | Existing implementation | Reuse decision |
| --- | --- | --- |
| Workspace authorization | `apps/web/lib/workspace-context.ts`, `lib/api-workspace.ts`, `app/w/[workspaceId]/layout.tsx` | Galaxy pages and APIs resolve the route workspace with `allowSessionDefault: false` on `/w/[workspaceId]/…` routes. |
| Canonical Paper | `packages/db/prisma/schema.prisma` `Paper`, `apps/web/lib/paper-identity.ts`, `lib/paper-publication.ts`, `lib/library-dedup.ts` | Extended, never duplicated. Identity resolver builds on `canonicalizeDoi`, `canonicalizeArxivId`, `normalizeTitle`, `resolveOrCreatePaper`. |
| Library | `apps/web/app/(dashboard)/library/*`, `lib/library-catalog.ts`, `packages/db/src/library-resources.ts`, `/papers/[paperId]` | Galaxy entry adds a portal to paper workspace/preview headers and a Galaxy nav destination; saving discovered papers reuses `WorkspacePaper` + `LibraryResource` creation invariants. |
| Research Journey | `apps/web/app/w/[workspaceId]/journey/page.tsx`, `components/journey/*`, `lib/journey.ts` | Journey is untouched as a domain model and Persian-carpet environment. Galaxy Portal is added only inside the paper node detail panel; origin context and UI state are restored on return. |
| Design system | `apps/web/tailwind.config.ts` (“Midnight Atlas”), `app/globals.css`, `components/shell/*` | Galaxy uses the same tokens with its own celestial visual language built from CSS/SVG/Three.js. |
| Visualization stack | `three@^0.180.0` already a web dependency, used by `components/journey/journey-atlas.tsx` | No new dependency. Galaxy uses a new optimized Three.js scene with WebGL probe, software-renderer detection, reduced-motion and 2D fallback. |
| Background jobs | `BackgroundTask` + `lib/background/*` + `scripts/task-worker.ts` | External scholarly expansion runs through `galaxy.expand` worker tasks; handler registered in the existing worker. |
| Provider patterns | `lib/providers/*` (LLM), `lib/external-research/*`, `lib/safe-fetch-url.ts`, credential envelope in `lib/encryption.ts` | Galaxy adds a scholarly provider abstraction with per-provider adapters, env/workspace config, encrypted workspace credentials, cache policy, rate limits/retries/timeouts and health reporting. Outbound calls use `safeFetchUrl`. |
| Embeddings / similarity | `lib/embedding/*`, `lib/retrieval-v2/*`, `lib/qdrant/*`, `Embedding`/`DocumentChunk` | Semantic similarity can reuse the configured workspace embedding provider and its model contract; lexical fallback is labeled honestly when embeddings are unavailable. |
| Context navigation | `components/back-button.tsx`, `components/top-nav.tsx`, `?from=library` convention | Galaxy introduces validated, workspace-scoped origin state instead of arbitrary return URLs. |
| Localization | `i18n/config.ts`, `messages/{en,zh,fa,ar,fr,de}.json`, `app/messages.test.ts` | All Galaxy text lives in a new `galaxy` namespace in all six catalogs with RTL support and placeholder parity verified by existing tests. |
| Tests | Vitest unit/DB suites, Playwright specs in `apps/web/tests` | New unit, jsdom component, DB-gated service and Playwright E2E specs added. |

### Existing capabilities found

- No citation graph, paper recommendation engine, scholarly metadata provider,
  DOI resolver client or citation/reference storage existed. `paper-identity.ts`
  canonicalizes DOI/arXiv input and `paper-publication.ts` owns canonical Paper
  creation/locking. These are extended rather than duplicated.
- No scholarly relationship model existed. The existing Topic graph is a
  workspace-scoped taxonomy graph and remains separate; Galaxy does not reuse or
  overload it as a citation graph.
- Existing embeddings are document-chunk embeddings stored in Qdrant via a
  workspace or deployment embedding provider. Galaxy reuses the embedding
  provider contract for paper-level semantic similarity; no new embedding
  service is introduced.

### Architectural gaps addressed

1. Provider-independent scholarly metadata layer + provenance/licensing config.
2. External identifier storage linked to one canonical `Paper`.
3. Typed scholarly relationships with provenance/evidence and explainability.
4. Async bounded neighborhood expansion with persistent cache.
5. Galaxy Portal component for Library and Journey paper nodes.
6. Full-screen Galaxy exploration with Three.js + 2D fallback.
7. Validated origin-aware navigation and deliberate return.

### Constraints and risks

- **Semantic Scholar licensing** is restrictive and distinct from ordinary API
  access. It is disabled by default and requires explicit operator license
  acknowledgement and an operator-owned API key. Persistent caching is disabled
  by default unless explicitly enabled by the operator. See
  `docs/architecture/GALAXY-PROVIDER-LICENSING.md`.
- External provider availability is not guaranteed in self-hosted/offline
  environments; internal Library exploration, cached relationships and explicit
  provider errors remain functional.
- WebGL in headless Chromium may be software-rendered (SwiftShader/llvmpipe);
  visual QA distinguishes software rendering from physical GPU validation.
- Canonical `Paper` rows discovered from public scholarly metadata are global
  metadata records; workspace-private Library access rules still gate any paper
  association and library details.

## 2. Proposed implemented architecture

```
Library paper / Journey paper node / direct Galaxy search
        │  canonical Paper.id + validated GalaxyOrigin
        ▼
/w/[workspaceId]/galaxy  (workspace-authoritative page)
        │
        ├── GalaxyPortal (SVG/CSS live viewport)
        └── GalaxyExplorer (Three.js scene + 2D fallback + accessible DOM list)
                │ /api/w/[workspaceId]/galaxy*
                ▼
Galaxy graph service  ── local derivation (shared author/venue/topic, lexical)
        │                  stored PaperRelationship rows (CITES, coupling, …)
        ├── Provider registry (Internal, OpenAlex, Crossref, arXiv, Semantic Scholar)
        │        ├── safeFetchUrl transport, timeout/retry/backoff/rate limit
        │        ├── provider cache with license policy
        │        └── error classification + health/status
        ├── Canonical identity resolver (Paper + PaperExternalIdentity)
        └── BackgroundTask (galaxy.expand) ── standalone worker handler
```

### Persistence

Additive migration only; no duplicate Paper/Library/Journey model:

- `Paper`: nullable `venue`, `citationCount`, `citationCountSource` metadata
  columns (provider provenance stays in `PaperExternalIdentity`).
- `PaperExternalIdentity`: canonical Paper ↔ provider identifier mapping with
  match method, confidence, provenance JSON and normalized fallback evidence.
- `PaperRelationship`: typed directed/symmetric scholarly relationships with
  score, provider, derivation method, evidence JSON and `lastUpdatedAt`.
- `ScholarlyRecordCache`: global provider metadata cache (only used when the
  provider/operator policy allows persistent caching).
- `GalaxyProviderConfig`: workspace provider enablement, cache preference,
  optional encrypted credential envelope bound to destination, license ack.
- `GalaxyExploration`: per-user/workspace saved exploration state (focal paper,
  expanded ids, filters, name). Camera position/zoom/hover remain transient.

### Relationship semantics

- `CITES` (directed `source` cites `target`), evidence from provider reference
  lists or stored citation data.
- `BIBLIOGRAPHIC_COUPLING` (symmetric): actual count of shared cited papers
  derived from stored `CITES` edges.
- `CO_CITATION` (symmetric): actual count of papers citing both, derived from
  stored `CITES` edges.
- `SEMANTIC_SIMILARITY` (symmetric): cosine similarity from configured workspace
  embedding provider when available, otherwise lexical term cosine; evidence
  records the method/model and never fabricates a score.
- `SHARED_AUTHOR`, `SHARED_TOPIC`, `SHARED_VENUE` (symmetric): exact normalized
  metadata overlap with evidence listing the overlap.

Symmetric relationships are stored once with lexicographically ordered ids.
No relationship is created without real evidence.

### Navigation and context preservation

- Galaxy origin is encoded as allowlisted query parameters (`origin`, `from`,
  `returnQuery`, `journeyId`, `layout`, `entityType`, `entityId`, …). Return
  targets are rebuilt server-side/client-side from known route shapes; an
  arbitrary URL is never accepted.
- Library filter query and scroll position are remembered in sessionStorage and
  restored on deliberate return.
- Journey restores its persisted spatial layout from the server and restores
  view/filters/selection from URL + session state.
- Within Galaxy, paper navigation stays in the same environment and origin is
  preserved; camera history supports returning to a previous camera state.

### Performance

- Initial neighborhood bounded (portal ≤ 8 nodes; galaxy initial ≤ 60 edges),
  with deterministic layout and degree/citation sizing.
- External neighborhood fetch is asynchronous via `BackgroundTask` with bounded
  fan-out, deduplication/idempotency, provider retries/backoff and cache TTL.
- Three.js renderer pauses on hidden tabs, caps pixel ratio, uses low-cost
  sprites/lines (no post-processing chain), disables motion under
  `prefers-reduced-motion`, and falls back to a 2D SVG scene if WebGL fails.

## 3. Licensing and configuration

See `docs/architecture/GALAXY-PROVIDER-LICENSING.md` and `.env.example`.

## 4. Implemented data flow

### Entry points and routing

1. **Library paper page / preview** renders `PaperGalaxyPortal` in the paper
   header. Library list rows also link directly to the Galaxy with a validated
   `origin=library&returnQuery=…&portal=1` context. `LibraryContextMemory`
   stores the sanitized Library query and scroll position.
2. **Research Journey paper node** renders `GalaxyPortal` inside the existing
   node detail panel. Entering Galaxy saves the Journey view/selection/filters
   in sessionStorage and encodes the validated Journey origin (journey id,
   layout scope, entity type/id) in the Galaxy URL.
3. **Direct Galaxy entry** (`/w/[workspaceId]/galaxy`) starts with search across
   the current graph, the Library and the scholarly catalog.
4. **Nav rail** includes Literature Galaxy for the active workspace.

All Galaxy pages resolve the route workspace via
`getWorkspaceContext({ routeWorkspaceId, allowSessionDefault: false })`; all
APIs resolve via `resolveApiWorkspace(workspaceId)`. No query/body workspace id
can override tenancy, and no Galaxy page uses session-default workspace
resolution.

### Graph generation and progressive expansion

- `GET /api/w/[workspaceId]/galaxy?paperId=...` returns the focal paper and its
  bounded neighborhood (portal ≤ 8 nodes, full Galaxy ≤ 48 neighbors).
- Local relationships are derived synchronously and bounded to readable active
  Library resources (≤ 80 candidates): shared author/venue/topic and lexical
  similarity (only when no embedding similarity exists for a pair). Stored
  `CITES` edges are also used to derive bibliographic coupling/co-citation
  counts among loaded neighbors.
- `POST /api/w/[workspaceId]/galaxy/expand` enqueues a `galaxy.expand`
  `BackgroundTask` (hourly idempotency key, max 2 attempts) when an enabled
  provider can satisfy the requested mode or for embedding/semantic work. If no
  enabled provider supports a requested external mode, the route returns
  `queued: false` and the UI reports no new verified connections instead of
  creating a stuck task.
- The standalone worker (`scripts/task-worker.ts`) registers `GALAXY_HANDLERS`.
  It fetches bounded references/citations/related records (≤ 12/provider),
  resolves identities, writes `CITES`/`RELATED` edges with provider provenance,
  derives shared metadata and coupling/co-citation, and returns a sanitized
  result with per-provider errors. A failing provider is isolated; task
  progress/status is surfaced to clients while polling the neighborhood.
- `SEMANTIC_SIMILARITY` expansion reuses the workspace embedding provider
  (`resolveEmbeddingConfig` + `createEmbeddingProvider`) when configured and
  records `method: "embedding_cosine"` with model/revision/dimensions; otherwise
  it records `method: "lexical_term_cosine"` over title+abstract. Scores are
  real computed values, never invented.

### Identity resolution (`lib/galaxy/identity.ts`)

1. Existing `PaperExternalIdentity(provider, externalId)` link wins.
2. Canonical DOI (`canonicalizeDoi`) and arXiv (`canonicalizeArxivId`) matches
   against `Paper` and existing identities. If different identifiers point to
   different canonical papers, resolution returns an explicit `conflict` and
   never merges.
3. Fallback requires **all** of: exact normalized title, publication year within
   ±1, and at least one normalized author overlap; any candidate with a
   conflicting strong identifier is excluded. A unique match gets confidence
   `0.82` and method `title_author_year`.
4. Multiple ambiguous fallback candidates: the record is kept distinct with
   method `distinct_ambiguous_title`, confidence `0.5`, and ambiguity candidate
   ids in provenance (exposed in the UI as identity uncertainty).
5. No match: canonical `Paper` is created only through the existing
   `resolveOrCreatePaper` advisory-lock/unique-retry service, with
   `source = <provider slug>`, `sourceId = <external id>`. Provider-specific
   identifiers and normalized metadata live in `PaperExternalIdentity`.

### Search scopes

The UI intentionally separates three scopes:

- **This galaxy** — local client-side filtering/search over loaded nodes.
- **My Library** — server-side canonical Library search via
  `listLibraryCatalog` (workspace read-scope enforced).
- **Scholarly catalog** — internal Library + enabled external provider search;
  provider failures are returned as non-fatal `providerErrors`; selecting an
  external record resolves it through `POST /api/w/[workspaceId]/galaxy/resolve`
  into the same canonical Paper/Galaxy environment.

### API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/w/[workspaceId]/galaxy` | Authorized bounded neighborhood + provider/task status |
| POST | `/api/w/[workspaceId]/galaxy/expand` | Enqueue `galaxy.expand` task (validated modes, writable workspace) |
| POST | `/api/w/[workspaceId]/galaxy/search` | Library or scholarly catalog search |
| POST | `/api/w/[workspaceId]/galaxy/resolve` | Resolve provider external id to canonical Paper |
| POST | `/api/w/[workspaceId]/galaxy/save` | Save a canonical/discovered paper through existing WorkspacePaper + LibraryResource flow |
| GET | `/api/w/[workspaceId]/galaxy/providers` | Public provider statuses/attribution/licensing (no secrets) |
| PUT | `/api/w/[workspaceId]/galaxy/providers/[provider]` | OWNER/ADMIN enable/disable, cache TTL, license ack, encrypted key |
| POST | `/api/w/[workspaceId]/galaxy/providers/health` | On-demand provider health probe |
| GET/POST | `/api/w/[workspaceId]/galaxy/sessions` | List/create saved explorations (per user/workspace) |
| PATCH/DELETE | `/api/w/[workspaceId]/galaxy/sessions/[sessionId]` | Touch/update or delete own saved exploration |

### Persistence summary

Migration `20261216120000_literature_discovery_galaxy` adds only:

- `Paper.venue`, `Paper.citationCount`, `Paper.citationCountSource` (nullable);
- `GalaxyRelationshipType` enum and `PaperRelationship`;
- `PaperExternalIdentity`;
- `ScholarlyRecordCache`;
- `GalaxyProviderConfig`;
- `GalaxyExploration`.

No duplicate Paper, Document, Library, Workspace or Journey model is created.

### Navigation and context preservation

`lib/galaxy/navigation.ts` builds and parses allowlisted origin state:
`origin=library|paper|journey|direct`, sanitized `returnQuery` (Library keys
only), validated paper ids, Journey ids/layout/entity ids. Return URLs are
rebuilt from known route templates and never taken from raw client URLs.
Library scroll restoration uses sessionStorage; Journey restores persisted
server layout plus session view/filter/selection state. Within Galaxy, camera
history stores previous camera states transiently and supports restore/reset/
focus; paper navigation stays in the same Galaxy with origin unchanged.

### Performance and accessibility

- Deterministic relation-aware layout; bounded neighborhood/edge caps; no
  unlimited synchronous external calls; async worker expansion; provider cache
  TTL/limits; non-persistent cache bounded in memory.
- Three.js scene uses no post-processing, caps pixel ratio, pauses rendering on
  hidden tabs, detects software renderers, scales camera fit for narrow/mobile
  aspect ratios, and falls back to an interactive 2D SVG galaxy when WebGL is
  unavailable.
- Reduced-motion mode disables portal/entry/camera animation.
- Full keyboard controls (`/`, `F`, `R`, `+`, `-`, `Esc`, Tab reachable
  controls), accessible paper list, inspector, search/results, legend and
  aria-live/status messaging. RTL uses logical properties and mirrored layout.

### Testing and verification

- Backend unit: provider adapters (`providers.test.ts`), config/cache/licensing
  (`cache-config.test.ts`), relationship derivations, identity fallback safety
  and navigation validation (`relationships.test.ts`), embedding/lexical
  similarity (`semantic.test.ts`), API route validation/auth isolation
  (`app/api/w/[workspaceId]/galaxy/route.test.ts`).
- DB-gated real PostgreSQL suite (`galaxy.db.test.ts`, requires
  `GALAXY_TEST_DATABASE_URL` pointing at a disposable `*test*` database):
  identity resolution/dedup/conflict, relationship counts/provenance, local
  derivation, workspace/private authorization, search/save, session isolation,
  worker expansion with provider failure isolation.
- Frontend jsdom tests: `components/galaxy/galaxy-portal.test.tsx` (live portal,
  hover/focus/click/enter, failure retry, origin/library query) and
  `components/galaxy/galaxy-explorer.test.tsx` (selection, explainability,
  save, expand, multi-paper navigation, search scopes, filters, keyboard,
  camera history, reduced motion, RTL structure, error/empty states).
- Playwright E2E (`apps/web/tests/galaxy.spec.ts`) covers Scenarios A–E and
  captures the visual QA screenshots under `docs/reports/galaxy-visual-qa/`.

### Known limitations and deferred work

- External provider live integration depends on operator network access and
  provider availability; automated tests use deterministic fixtures/fake fetch
  layers, while visual E2E disables external providers via workspace config to
  verify self-hosted internal behavior and graceful degradation.
- Semantic Scholar live calls were not exercised against the upstream service
  in this environment (no operator key/agreement); adapter behavior is covered
  by unit tests and disabled-by-default licensing constraints.
- Embedding-based semantic similarity requires a configured workspace embedding
  provider; otherwise the UI explicitly labels lexical similarity instead.
- The standalone worker must be running for external `galaxy.expand` tasks and
  semantic embedding tasks; without it, the UI leaves the task pending and
  internal exploration remains fully functional.
- Headless Chromium may use software WebGL (SwiftShader/llvmpipe); screenshots
  demonstrate real Three.js rendering in headless Chromium, not physical GPU
  performance benchmarking.
- Provider API availability, rate limits and license terms can change; operators
  must re-review `GALAXY-PROVIDER-LICENSING.md` and provider terms.
