# Changelog

All notable changes to ResearchFlow are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
as defined in [`docs/engineering/VERSIONING_POLICY.md`](docs/engineering/VERSIONING_POLICY.md).

## [0.1.1] — 2026-12-21

Documentation and media patch release on the immutable `v0.1.0` source baseline.
No application code, schema, environment, deployment topology or container image
changes. Release notes are in
[`docs/release/V0.1.1-RELEASE-NOTES.md`](docs/release/V0.1.1-RELEASE-NOTES.md).

### Added

- Official narrated cinematic walkthrough (2 min 44 s, 2560 × 1440, 30 fps,
  H.264/AAC) recorded from a production build against an isolated fictional
  demonstration Workspace, with English subtitles (sidecar SRT and burned in),
  storyboard/narration script, reproducible recording/audio scripts and selected
  frames under `docs/media/video/`. The MP4 is attached to the `v0.1.1` GitHub
  Release and linked prominently from the README.
- Production report:
  [`PRODUCT-VIDEO-AND-README-REPORT.md`](docs/reports/release-readiness/PRODUCT-VIDEO-AND-README-REPORT.md).

### Changed

- README project status and walkthrough section now reference `v0.1.1` and the
  official video; `docs/media/README.md` distinguishes the official film from
  the earlier 86 s historical documentation asset.

## [0.1.0] — 2026-12-20

ResearchFlow `v0.1.0` is the first public source release. The annotated tag `v0.1.0` and public
GitHub Release were created on the verified final release commit; the manual release workflow
publishes the GHCR application image and release assets when authorized. **No public production
deployment is performed by this release.** Release notes are in
[`docs/release/V0.1.0-RELEASE-NOTES.md`](docs/release/V0.1.0-RELEASE-NOTES.md); final candidate
evidence, exact commit/tag, CI/scan results, image digest and remaining limitations are in
[`docs/reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`](docs/reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md).
Release-owner risk acceptance for ACC-01/ACC-02 is recorded in
[`docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md) and
[`docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md`](docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md).

### Added

- Final production-readiness qualification evidence (`docs/reports/final-production-readiness/`): isolated deployment rehearsal, 47/47 workflow checks, encrypted backup/isolated restore verification, and three deployment fixes (PR #56: production env template, empty Hermes backup root, restore `DATABASE_URL` connection) with regression tests.
- Release-governance authorization package (`docs/reports/release-governance/`): independent ACC-01 reassessment of the 10 HIGH container findings, ACC-02 risk register, external infrastructure (REL-01), DR/monitoring plan (REL-02/REL-03), Agent/integration governance (REL-04/REL-05), accessibility/scalability scope (REL-06/REL-07), proposed v0.1.0 manifest and release authorization checklist; verdict **CONDITIONAL GO** pending explicit human approval.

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
- Real-world deployment & Release Candidate qualification evidence
  (`docs/reports/real-world-qualification/`): isolated non-public Profile A staging
  (Node 24.24.0/Next.js 16.5.3, 83 migrations, MinIO/Qdrant/real BGE-M3/TLS
  proxy/TLS SMTP), 12-user zero-error multi-researcher load, 51/51
  security/isolation checks, encrypted backup + isolated restore, real local vLLM
  Qwen3.5-4B provider/Agent validation, and 65 passing Playwright browser tests.
- Release authorization package: release validation report, release-manager risk
  acceptance record (ACC-01/ACC-02 pending explicit acceptance), release decision
  report, and public deployment readiness/operator checklist
  (`docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`); expanded backup
  operational requirements/RPO/RTO/key-custody guidance and a four-category
  monitoring/alerting matrix in the operations guide.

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
- Generic LLM/embedding settings hints now use provider-neutral endpoint examples
  and the add-provider form defaults to the generic OpenAI-compatible endpoint;
  all supported provider choices remain available.
- Active deployment, README and Agent documentation now state the conditional
  host-native OCI Agent qualification accurately (capable tool-calling model and
  provider-specific validation required; hosted/larger models unvalidated;
  `AGENT_ENABLED=false` default and Compose non-Agent unchanged); retired the
  legacy Vercel/web-only deployment guide (`docs/DEPLOYMENT.md` now redirects to
  current guides), preserved the KEK rotation runbook in the production guide,
  and marked M9 host-native documents as profile-specific/historical.

### Fixed

- **F-05 PDF ingestion validation:** arXiv download, PDF snapshot fetch and legacy migration now call the canonical `validatePdfBytes` signature/version and configured-size gate before private storage; invalid/misleading-content/oversized sources are rejected without persistence and legacy sources are preserved. Regression tests added for misleading `application/pdf` content types, HTML, malformed/truncated headers, oversized content, valid PDFs and legacy cleanup/preservation paths. This remains a signature/size gate, not a full PDF parser or malware scan.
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
- Replaced obsolete “Paper Viewer” product branding with “ResearchFlow” in the
  invitation heading across all six locale catalogs, the Feishu notification test
  card, the invitation browser test expectation and an email test fixture.

### Security

- Verified and documented code-level controls for sessions, workspace isolation,
  secrets encryption/rotation, SSRF-safe fetching, private object storage,
  CSP/HSTS/security headers, Tool Gateway/LLM proxy boundaries, approval
  payload hashing/atomic execution, and fail-closed OCI sandbox posture.
- No claim of full penetration testing or manual screen-reader certification is
  made.

### Known issues and limitations

- `v0.1.0` is a public source release (annotated tag and GitHub Release) with optional GHCR
  image publication; **no public production deployment is performed**. Public deployment requires
  operator-provisioned infrastructure and completion of the public deployment checklist. Ten
  container HIGH exceptions (`ACC-01`) and operational/security risks (`ACC-02`) were accepted
  with conditions by the release owner on 2026-12-20; no scanner suppression or downgrade occurred.
- The AI Agent is **conditionally qualified** for host-native OCI only with a
  capable tool-calling model and provider-specific validation;
  `AGENT_ENABLED=false` by default and Compose remains non-Agent. Real local vLLM
  Qwen3.5-4B (16k) live turns/isolation passed in isolated staging; the earlier
  local-7B failure remains a model-selection warning (superseded for capable
  models). Hosted/larger models are unvalidated; AppArmor is not enforced on the
  validation host (Landlock is) and cgroup CPU quota was not delegated (affinity
  enforced). Production/public Agent enablement is not authorized.
- The container vulnerability policy retains ten individually owned, unexpired
  HIGH exceptions for unfixed Debian base package advisories (no fixed Debian
  bookworm release; outside the app/worker runtime path); review by 2027-03-31.
  No unresolved CRITICAL finding remains. Rebuilt CI images can differ in image
  ID due to OS package refresh while the finding set remains identical.
- First-run `/bootstrap` must be claimed locally/behind access control before
  public exposure (operator responsibility); public host/DNS/public-CA
  TLS/firewall/external scan have not been validated.
- Backup/restore and encrypted isolated restore passed on a small disposable
  fixture; off-host storage, system-wide timer installation, production key
  custody, capacity monitoring and scheduled restore drills remain operator
  duties. Daily-timer nominal RPO ≤24 h is not an SLA and measured restore time
  is not a production RTO guarantee.
- Built-in alerts are missing for disk capacity, TLS certificate expiry,
  CPU/memory thresholds, queue backlog, repeated auth failures and failed
  migrations; webhook alerts (health/backup failure/staleness) were validated
  only against a local receiver; production pager/SIEM is operator-configured.
- Optional website browser rendering launches unsandboxed Chromium when enabled;
  it is off by default and requires host isolation if enabled.
- Rate limits are in-process/single-node; `TRUST_PROXY=true` requires the proxy
  to overwrite `X-Forwarded-For`; CSRF relies on SameSite=Lax; legacy
  `/api/settings/*` routes use the session-default workspace (low-risk same-user
  ambiguity).
- Semantic Scholar remains disabled by default pending operator license review.
  Real local vLLM, BGE-M3 embedding, local TLS SMTP and public scholarly APIs
  were validated; paid/hosted LLM APIs, external embedding APIs, external
  SMTP/Resend relay, live SearXNG and keyed scholarly providers remain
  unvalidated and optional. Legacy paper-chat requires an HTTPS provider.
- Browser validation: Chromium 159 + Firefox 151 automated flows passed with 0 axe
  violations/0 console errors; WebKit/Safari, manual screen-reader sessions,
  physical touch devices and real OS forced-colors were not tested. No universal
  cross-browser/accessibility certification is claimed. A legacy non-gated
  `private-pdf-workflow.spec.ts` selector ambiguity remains.
- Performance/capacity claims are limited to 12 concurrent synthetic users on one
  12-CPU/30 GiB host for 20 s per level; no >12-user, multi-node/HA, soak,
  large-dataset or real disk-exhaustion validation.
- Docker was unavailable on the validation host; Compose/image packaging is
  verified by required CI Deployment smoke and core native installation by
  local disposable rehearsals. Non-app service bases are not all digest-pinned;
  embedding profile lacks explicit Compose memory/PID limits; invalid-config
  startup process lifetime requires supervisor timeout/restart policy.
- OCR/VLM extraction and a bundled Docling sidecar are not supported; optional
  structured extraction requires an operator-provided sidecar.
- The M2 visual workstream (classical-paper Galaxy redesign, elevated Journey
  presentation, product-wide design system, Persianate authentication and final
  walkthrough/visual QA) is complete with documented limitations (software-WebGL
  local Chromium evidence only; no manual screen-reader/touch/Firefox/WebKit
  certification; no local MinIO/Docker or live Agent OCI during M2-4 capture).
  Evidence: `docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`.
  Production acceptance later added real Chromium/Firefox automated coverage and
  real-world qualification added real local vLLM/BGE-M3/Agent evidence.

[Unreleased]: https://github.com/mehdiFeghhi/ResearchFlow/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.0
