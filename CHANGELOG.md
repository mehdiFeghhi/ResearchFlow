# Changelog

All notable changes to ResearchFlow are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
as defined in [`docs/engineering/VERSIONING_POLICY.md`](docs/engineering/VERSIONING_POLICY.md).

## [0.1.0] — untagged release candidate (updated 2026-12-18)

The first public release is prepared as `v0.1.0`. **No `v0.1.0` Git tag or GitHub
Release exists yet**; the tag is created only in the final release milestone after
all release gates pass on the final candidate commit. Release notes are drafted in
[`docs/release/V0.1.0-RELEASE-NOTES.md`](docs/release/V0.1.0-RELEASE-NOTES.md) and
the release plan is recorded in
[`docs/release/M1-RELEASE-ENGINEERING.md`](docs/release/M1-RELEASE-ENGINEERING.md).

### Added

- Unified Day/Night/System design system with semantic tokens, Persianate light/dark visual language, Settings appearance control, anti-flash SSR initialization, cookie/account persistence and in-place theme switching across all product surfaces (M2-3).
- Persianate authentication threshold redesign (`/login`, `/signup`) with procedural girih tilework, pointed arch, rosette/vein geometry, staged entrance, password visibility and reduced-motion fallback (M2-AUTH).
- M2-4 final product walkthrough/visual QA: 134 final captures across 21 surfaces/52 states, 27 axe scans (0 violations), 61/61 Light/Dark pairs, six-locale/RTL and context-preservation checks; refreshed product media and replacement 86.0 s H.264/AAC walkthrough asset on `docs-walkthrough-2026-12`.
- Required `Browser E2E` CI job (disposable PostgreSQL 16, production build + server, 25 release-critical Playwright specs/115 tests) and ninth required check in `main-protection`/`release.yml`.
- Collaborative Research Workstation with Workspace-authoritative routing,
  Library and Document Intelligence, PDF reading/annotations, Tasks and Time
  Tracking, Website Research, Research Journey and Literature Discovery Galaxy.
- Research Journey multi-carpet environment with persistent researcher paths
  and shared canonical research resources.
- Literature Discovery Galaxy environment with scholarly provider adapters
  (Internal Library, OpenAlex, Crossref, arXiv; Semantic Scholar disabled by
  default with license/persistent-cache controls), sessions, filtering, graph
  expansion and context-preserving return.
- AI Agent runtime integrated with pinned Hermes Agent, Tool Gateway,
  server-side LLM Proxy, scoped per-user sandboxes, evidence retrieval,
  approval-gated actions/artifacts, run events/SSE replay, cancellation and
  native memory/skill approval flow.
- Host-native production OCI sandbox driver (`crun`, user namespaces, Landlock,
  seccomp, systemd user scopes, read-only root, path-prefix egress relay).
- Six complete locales (English, Simplified Chinese, Persian, Arabic, French,
  German) with RTL support for Persian/Arabic.
- Self-contained Docker Compose production stack (PostgreSQL, MinIO with
  bucket-scoped identity provisioning, Qdrant, app, worker, optional embedding
  and SearXNG external-search profiles).
- Operator documentation set: self-hosted installation, production deployment,
  upgrading, backup/restore, operations guide, security review, Agent and
  provider validation, release audit/planning documents.
- Encrypted backup/restore scripts with isolated-target guards, healthcheck and
  alerting tooling; append-only audit events with durable local spool fallback.
- Generic supported-baseline-to-current database upgrade rehearsal in the
  required CI database job (`deploy/scripts/upgrade-rehearsal.sh`,
  `packages/db/upgrade-baselines.json`, `packages/db/scripts/upgrade-fixture.ts`).
- Prepared manual, non-publishing release workflow
  (`.github/workflows/release.yml`) with required-check verification, SBOM,
  vulnerability policy gate, immutable image digest recording and conditional
  publish steps for an existing release tag.
- Tracked roadmap for the next dedicated visual workstream
  (`docs/release/ROADMAP.md`, M2) covering classical-paper Galaxy redesign,
  elevated Journey presentation and full walkthrough-video production.

### Changed

- Upgraded Next.js from 15.5.29 to current stable **16.5.3** (includes the 15.5.31 security fixes and fixes the Next 15 `loading.tsx` stale refresh/navigation race), pinned React 19.2.7, migrated `middleware.ts` to `proxy.ts`, and kept the Turbopack production build warning-free.
- Moved the supported runtime to **Node.js 24 LTS `>=24.15.0`** (Docker base digest-pinned to Node 24.24.0, CI Node 24, root `engines`, deployment/operator docs) to eliminate the Node 22/24.13 `TransformStream` cancel/write race.
- Docker runtime source archive now preserves `.next/node_modules` external-package alias symlinks required by Next 16 server chunks; workspace dependency trees remain excluded.
- Hardened the application image into a multi-stage build: production-only
  dependency stage, minimal runtime stage, refreshed OS security packages,
  no npm/corepack/pnpm in runtime, Prisma CLI/tsx invoked directly with Node.
- Enforced a container vulnerability policy gate: CRITICAL findings always block;
  HIGH findings require finding-specific, owned, unexpired exceptions; Trivy JSON,
  policy summary, SPDX SBOM and built image ID are retained as CI artifacts.
  Purged unused Debian `zlib1g` (CVE-2023-45853 `will_not_fix`) and recorded
  individually owned HIGH exceptions for unfixed Debian base packages.
- Added production dependency audit (`pnpm audit --prod --audit-level high`) to
  CI; overrode Prisma tooling transitive advisories with patched
  `deepmerge-ts` 8.0.2 and `effect` 3.22.1.
- Canonicalized Hermes runtime versioning in
  `services/hermes/runtime-manifest.json`; `apps/web/lib/agent/config.ts` imports
  it directly and the reproducible offline OCI builder validates plugin
  metadata/schema tool lists. Rebuilt image
  `researchflow/hermes-agent:1.0.0-rf.4` (manifest digest
  `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`)
  with plugin 1.4.0 and 36 tools; updated env/docs pins and recorded
  `services/hermes/runtime-image.lock.json`.
- OCI proxy/tool-gateway URLs now default to the in-sandbox loopback relay
  origin even when `APP_URL` is public; incompatible explicit origins fail
  closed before provisioning, and teardown uses configured `AGENT_OCI_UNSHARE`.
- Worker leases now use a per-claim UUID `BackgroundTask.lockToken` fencing
  token; completion/failure/retry/progress require the current owner/token.
  Stale recovery marks poison tasks terminal `FAILED` at `maxAttempts` instead
  of requeueing forever.
- Audit-spool entries carry a UUID `spoolId` written as the AuditEvent primary
  key for exactly-once deduplication on ambiguous commits; file/global locks
  and fsynced rewrites guard concurrent drain, corrupt/failed lines are
  preserved, and the task worker drains on startup and periodically.
- Package manager/command paths in Compose now invoke Node directly for Prisma
  migrations and tsx worker; image reference prepared as
  `researchflow-app:0.1.0-rc.1` (no published tag yet).
- Refreshed release/versioning/CI/security/container/dependency governance
  policies to the actual repository state and v0.1.0 release plan.

### Fixed

- Task detail/list stale-UI race on routes with `loading.tsx` (Next.js 15.5 refresh/navigation responses sometimes did not commit updated RSC UI); fixed by Next.js 16.5.3 upgrade with repeated browser verification.
- Task-list URL state now passes `null` to Next's patched `history.replaceState`, keeping App Router history/search state synchronized with view/filter changes; removed obsolete prefetch workarounds.
- Paper label picker inline "manage labels" link now has a permanent underline, resolving the axe `link-in-text-block` accessibility violation found by the M2-4 harness.
- Researcher and task draft-safety browser specs updated to primary navigation/locale cookie and explicit target URL/task-id waits, removing stale-selector and false-positive races.
- Optional integration secret placeholders in `.env.example` no longer prevent
  core production startup; embedding key is required only when an embedding URL
  is configured; configured `CRON_SECRET` rejects placeholder/short values.
- Host-native app unit binds `127.0.0.1:3000`; production env template includes
  operations variables and defaults Agent disabled.
- Archived-workspace mutation enforcement on Galaxy sessions/search, website
  reading progress and activity presence (Agent cancel remains a safety stop).
- Provider draft-test loopback access requires a verified active OWNER/ADMIN;
  Galaxy workspace rows can no longer override an operator environment
  provider disable.
- Agent runs with empty/fallback output now fail (`empty_final_answer` /
  `missing_final_answer`) instead of reporting success; approval-staged runs can
  call the LLM proxy under `WAITING_APPROVAL`; cancellation during a lost stream
  converges to `CANCELLED`; replay keeps the latest event window and does not
  erase streamed text; `WAITING_APPROVAL` heartbeats/recovery are handled.
- Restore script refuses live DB/bucket targets and non-isolated target names by
  default, refuses encrypted backups without a passphrase, isolates `globals.sql`
  application behind `--restore-globals`, and uses workspace `tsx`; backup works
  with optional Qdrant unconfigured; healthcheck no longer scans CWD when
  `AGENT_SANDBOX_ROOT` is unset.

### Security

- Verified and documented code-level controls for sessions, workspace isolation,
  secrets encryption/rotation, SSRF-safe fetching, private object storage,
  CSP/HSTS/security headers, Tool Gateway/LLM proxy boundaries, approval
  payload hashing/atomic execution, and fail-closed OCI sandbox posture.
- No claim of full penetration testing or manual screen-reader certification is
  made.

### Known issues and limitations

- `v0.1.0` is untagged and unpublished in M1; no `v0.1.0` tag/release exists yet.
- The AI Agent production profile is supported only on host-native OCI hosts
  with the documented kernel/runtime prerequisites; `AGENT_ENABLED=false` by
  default and Compose remains non-Agent. Local Ollama use requires an adequate
  model serving context (4096-token default produced empty completions; 16384
  verified). AppArmor is not enforced on the validation host (Landlock is);
  cgroup CPU quota is optional when the cpu controller is not delegated.
- The container vulnerability policy retains ten individually owned, unexpired
  HIGH exceptions for unfixed Debian base package advisories (no fixed Debian
  bookworm release; outside the app/worker runtime path); review by 2027-03-31.
  No unresolved CRITICAL finding remains.
- First-run `/bootstrap` must be claimed locally/behind access control before
  public exposure (operator responsibility).
- Optional website browser rendering launches unsandboxed Chromium when enabled;
  it is off by default and requires host isolation if enabled.
- Rate limits are in-process/single-node; `TRUST_PROXY=true` requires the proxy
  to overwrite `X-Forwarded-For`; CSRF relies on SameSite=Lax; legacy
  `/api/settings/*` routes use the session-default workspace (low-risk same-user
  ambiguity).
- Semantic Scholar remains disabled by default pending operator license review;
  paid hosted LLMs, real email delivery, SearXNG/external search, real embedding
  model inference and live paid/free external search were not all exercised.
- No full browser session was run in M1 for every legacy Playwright spec; the
  final-candidate regression report records exact executed suites and manual
  browser checks. Broad legacy specs outside the canonical subset remain stale.
- Docker was unavailable on the validation host; Compose is verified by CI
  Deployment smoke and core native installation by a local disposable rehearsal.
- OCR/VLM extraction and a bundled Docling sidecar are not supported; optional
  structured extraction requires an operator-provided sidecar.
- The M2 visual workstream (classical-paper Galaxy redesign, elevated Journey
  presentation, product-wide design system, Persianate authentication and final
  walkthrough/visual QA) is complete with documented limitations (software-WebGL
  local Chromium evidence only; no manual screen-reader/touch/Firefox/WebKit
  certification; no local MinIO/Docker or live Agent OCI during M2-4 capture).
  Evidence: `docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`.

[Unreleased]: https://github.com/mehdiFeghhi/ResearchFlow/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.0
