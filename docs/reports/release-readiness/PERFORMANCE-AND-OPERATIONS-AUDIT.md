# ResearchFlow — Performance and Operations Audit

**Date:** 2026-12-18
**Milestone:** Main Stabilization & Publication Readiness — Phase 4
**Audited baseline:** `1a9ce7d858fc5877922507f6390c46eab85baa6a` (`main`)
**Stabilization code PR:** [#51](https://github.com/mehdiFeghhi/ResearchFlow/pull/51)
**Scope:** Local measured performance evidence, capacity/limits, observability, backup/recovery, deployment/runtime operations, and inherited operational evidence.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — the product has measured, reproducible local browser/web-UI evidence and documented operational controls; no production-scale load, hardware-GPU, or live-provider operations certification was performed.

---

## 1. Performance evidence (measured, with scope limits)

All numbers below are from headless Chromium on the local validation host with a disposable PostgreSQL 16 demo Workspace and the production Next.js build. WebGL uses **SwiftShader software rendering**; no hardware-GPU FPS/frame-time claim is made. Measurements are local loopback observations, not production capacity guarantees.

### 1.1 M2-4 final product captures (final merged-main code commit `a38f9e2`)

The final M2-4 harness (`apps/web/scripts/m2-4-visual-qa.ts`) records navigation/performance metadata in `docs/reports/m2-visual-qa/m2-4-candidate/manifest.json` (captured 2026-12-18T03:50:23Z on the merged code commit `a38f9e2384e73b93a42ecbebe7770728754416b0`):

| Metric | Observed in M2-4 candidate run (software/local) |
|---|---|
| Captures | 134 PNG captures across desktop 1440×900, tablet 768×1024 and mobile 390×844 |
| Theme matrix | 71 Light / 60 Dark / 3 System captures; 61 Light/Dark pairs compared |
| Axe scans | 27 scans; **0 violation types** |
| Horizontal overflow | **0** overflowing captures (390 px mobile included) |
| Console errors | 0 unexpected; 6 expected from deliberately injected error/disabled-WebGL scenarios |
| DOMContentLoaded timing | average 78.8 ms / max 139 ms across captures |
| Load timing | average 103.1 ms / max 184 ms across captures |
| JS heap used (captured) | average 27.6 MB / max 74.8 MB |
| Theme switch (click → `data-theme` updated) | 90 ms Light→Dark; 67 ms Dark→Light; `reloaded=false`, single navigation entry |
| Theme reload/account persistence | Verified persisted theme/cookie after reload and account update |
| OS theme change | Journey/Galaxy state, camera distance, selection and context preserved while System mode followed OS |
| Locale/RTL matrix | Six locales (en, zh, fa, ar, fr, de), expected `lang`/`dir`, localized labels and no overflow; Persian/Arabic RTL surfaces verified |
| Software WebGL frame sample | Galaxy: 165 frames / 3,006 ms ≈ 55.6 FPS, p95 33.3 ms; Journey: 70 frames / 3,008 ms ≈ 23.2 FPS, p95 50.1 ms (`SwiftShader` software renderer; not a hardware benchmark) |
| Keyboard/reduced-motion/forced-colors | Command dialog focus/Escape, workspace switcher items, reduced-motion and forced-colors evidence recorded in manifest |

The final manifest commit is the merged code commit `a38f9e2384e73b93a42ecbebe7770728754416b0`; the docs-only evidence commit that adds this evidence follows it. Full capture matrix and walkthrough details are recorded in `M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`.

### 1.2 Inherited M2 performance evidence (still valid with scope limits)

- **M2-1 Galaxy redesign report:** software-rendered Galaxy averaged 26.4–28.1 FPS over 5 s runs (final 28.1 FPS), 243 draw calls, 12.4k triangles, 10 mount/unmount cycles with matching context created/lost counts and no WebGL errors; ready-to-Galaxy 3.61–3.67 s. Hardware balanced-GPU ≥30 FPS/p95 target is **not claimed**.
- **M2-2 Journey report:** software low-tier overview averaged 22.2 FPS, 114 draw calls / 174,558 triangles, 274–405 ms scene initialization, context loss/restore full rebuild, 10 cycles with balanced context accounting; hardware ≥30 FPS target is **not claimed**.
- **M2-3 design system report:** measured theme-switch latency 60–91 ms with no reload; Journey scene initialization 332 ms Night / 422 ms Day; 12 axe scans 0 violations; 43 Light/Dark/System captures. M2-4's fresh values above supersede only the final-candidate measurements.

## 2. Operational controls and deployment posture

| Area | Verified state / disposition | Limits |
|---|---|---|
| Runtime support | Node.js **24 LTS `>=24.15.0`** documented in root `engines`, deployment/operator docs, CI `setup-node` 24 and pinned Docker base `node:24-bookworm-slim@sha256:115c0283…d27b8` (Node 24.24.0). Node 22/24.13 `TransformStream` race was reproduced (50 failures) and eliminated on 24.24.0 (0/50). | Local validation host has Node 24.24.0; CI and Docker image build validate the Node 24 path. |
| Framework / build | Next.js **16.5.3** production build with Turbopack, React 19.2.7, warning-free build; `middleware.ts` migrated to Next.js 16 `proxy.ts`; metrics route annotated with `turbopackIgnore` to avoid accidental whole-project tracing. | No local Docker available, so image build/scan is validated in required CI Deployment smoke. |
| Supported topology | Default Profile A core Compose stack: PostgreSQL 16, MinIO bucket-scoped identity, one-shot migrate, app UID 1001 with cap-drop ALL/no-new-privileges loopback-only port, worker with no published port. Optional embedding/SearXNG/Qdrant profiles. Agent Profile B is host-native OCI only and disabled by default (`AGENT_ENABLED=false`). | Local milestone validation did not run Docker/Compose/MinIO; Compose first-use smoke is a required CI job. Agent OCI validation remains inherited M1 evidence (not re-run locally this milestone). |
| Configuration & secrets | Production startup env validation rejects placeholder/weak secrets; secrets never committed; local `.env` preserved untouched and ignored; image built from non-secret build-time placeholders. | Operator must supply real secrets and claim `/bootstrap` before public exposure. |
| Health & observability | `/api/health` checks env + DB; `/api/metrics` returns 404 unless `METRICS_TOKEN` configured (constant-time bearer) and exposes bounded counters/enum labels only; structured JSON logs with request IDs/traces, redaction, bounded previews; audit spool fallback; admin health/logs. | In-process metrics/logs; no external APM/SIEM integration; single-node rate limits require reverse-proxy XFF overwrite if `TRUST_PROXY` enabled. |
| Backup & recovery | Encrypted backup/restore scripts under `deploy/scripts/` with isolated-target guards; operator runbooks for upgrade/rollback/secret rotation; prior M1 drill evidence retained. | No automated shell-script backup CI suite; operators must schedule and periodically verify restore drills. |
| Dependency / supply chain | `corepack pnpm audit --prod --audit-level high` clean after Next 16.5.3 lockfile update; CI SBOM + Trivy policy gate (CRITICAL blocks; HIGH requires owned unexpired exception); Actions pinned to commit SHAs; read-only/default permissions in workflows; `persist-credentials: false` on checkouts. | Accepted inherited container HIGH exceptions remain subject to final Node 24 image scan and owner review-by dates; see security audit and issue register. |
| CI gates | Required checks now include `Browser E2E` (9 required contexts after ruleset update) plus DB-gated migrations/upgrade rehearsal, Python contracts, production build, code scan, and image/Compose smoke; release workflow verifies all 9 conclusions. | Browser E2E is release-critical subset, not exhaustive legacy/live-provider/website-rendering/manual cross-browser coverage. |
| Resource/edge limits | Edge request-body limits in `proxy.ts` (2 MiB default API, 64 MiB PDF multipart) with bounded route readers; upload content/MIME/size/signature validation; private object keys; rate limiters bounded in-process. | No multi-replica shared rate limiting; no load/soak/stress benchmark in this milestone. |

## 3. Capacity, reliability and operational risks

- **Single-node in-process limits:** login/password rate buckets and metrics counters live in process memory; horizontal scaling requires externalized state/proxy controls. This is documented and accepted for the small self-hosted deployment profile.
- **No production-scale performance benchmark:** local page timings and software-WebGL numbers establish interactive behavior on a small demo fixture, not throughput/latency under concurrent multi-tenant load or hardware GPU rendering. The M2-4 harness deliberately seeds 12 papers, 2 Journeys, 3 projects/12 tasks etc.; large-library scaling is covered by earlier bounded-pagination tests, not a load test.
- **Observability gaps:** JSON logs/health/metrics exist; there is no distributed tracing backend, alerting integration or automated backup age pager beyond operator configuration. The metrics endpoint exposes backup freshness but requires operator scraping/alerting.
- **Artifact/media governance:** M2-4 candidate evidence is stored under `docs/reports/m2-visual-qa/m2-4-candidate/`; the walkthrough MP4 remains a documentation release asset (`docs-walkthrough-2026-12`) rather than Git history. `.env`/credentials/local preservation archives remain untouched.
- **Rollback/upgrade:** database migrations are forward-only; operators must back up/verify before upgrade; the required CI upgrade rehearsal covers the supported baseline migration path.

## 4. Operations audit conclusion

Runtime support, build pipeline, CI/required checks, security headers/edge proxy, observability endpoints, backup/restore runbooks and operator documentation are coherent for a self-hosted single-node beta deployment after the stabilization changes. Remaining performance/operations claims are bounded to measured local evidence and inherited documented drills; no production capacity, hardware-GPU, high-availability or live-provider SLA is claimed.
