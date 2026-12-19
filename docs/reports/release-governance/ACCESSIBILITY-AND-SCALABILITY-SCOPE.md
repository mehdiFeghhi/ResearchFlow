# ResearchFlow v0.1.0 — Accessibility and Scalability Scope

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Conditions addressed:** REL-06 (browser/accessibility coverage) and REL-07 (capacity/scalability scope)
**Document status:** **SCOPE BOUNDARY RECORD — NOT A CERTIFICATION**

> **No overclaim:** ResearchFlow does not claim universal browser compatibility, WCAG conformance certification, or scalability beyond the tested single-node scope. This document records what was verified in dated qualification work, what remains unverified, and what is deferred. No new load, soak or manual browser tests were run in this milestone because no application code changed since the prior qualification; dated evidence is cited as such.

---

## 1. Status legend

- **VERIFIED** — executed evidence exists (dated) for the stated scope.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — feature/design exists; external environment/device/validation absent.
- **PENDING HUMAN APPROVAL** — scope/limitation acceptance requires named human acknowledgment.
- **NOT VERIFIED** — no evidence; cannot be claimed.
- **DEFERRED TO FUTURE RELEASE** — roadmap improvement item.

---

## 2. Accessibility and browser scope (REL-06)

### 2.1 Existing automated coverage (VERIFIED — dated 2026-12-19 production-acceptance run)

Source: [`BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md`](../production-acceptance/BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md) and prior M2 visual/QA evidence. The run used a production Next.js 16.5.3 build, Node 24.24.0, React 19.2.7, real PostgreSQL/MinIO/BGE-M3 data behind a local Apache TLS proxy.

| Area | Verified scope | Status |
|---|---|---|
| Browser engines | Chromium 159.0.8154.58 (system) and Firefox 151.0 (Playwright fallback) executed planned flows with **0 console errors and 0 page errors** | **VERIFIED (dated)** |
| WebKit/Safari | Playwright WebKit download stalled/timed out in two attempts; no system WebKit installed; not tested | **NOT VERIFIED** |
| Core functional flows | Login page/heading/focus order/keyboard submit; Today workstation + command dialog (Escape close); Library catalogue; real private PDF reader via MinIO (pages 1 & 2, text layer markers); Journal/Journey canvas; Literature Discovery Galaxy explorer/stage/zoom; Settings theme switch + persistence across reload/OS preference | **VERIFIED (dated, Chromium + Firefox)** |
| Keyboard navigation | Tab order on login: Email → Forgot password link → Password → submit; Enter submits login; command dialog opens/closes with Escape; focus visible flows exercised | **VERIFIED (dated, representative flows; full keyboard-only journey across every page not exhaustively tested)** |
| Screen reader compatibility | No NVDA/JAWS/VoiceOver/Orca manual session; axe checks accessible names/roles partially | **NOT VERIFIED** |
| RTL/LTR | English LTR and Persian `NEXT_LOCALE=fa` verified `lang=fa`, `dir=rtl` on Today and Journey; no horizontal overflow at 1440 px; six complete locale catalogs reported in prior M2/UI evidence (en/zh/fa/ar/fr/de); Arabic RTL supported by catalog and design | **VERIFIED (dated for tested Persian pages; not every page/locale manually audited)** |
| Responsive/mobile | Mobile 390×844 layout no horizontal overflow on Today, Library, paper reader, Journey, Galaxy (Chromium/Firefox emulation); touch interaction emulated (tap Library paper navigates) | **VERIFIED (emulated, not physical devices)** |
| Reduced motion | `prefers-reduced-motion: reduce` matched; Journey renders with no overflow | **VERIFIED (dated emulation)** |
| Forced colors / high contrast | Chromium `forced-colors: active` emulation matched; Today no overflow | **VERIFIED (emulated Chromium only); real OS forced-colors NOT VERIFIED** |
| Automated axe-core scans | `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` tags on Login, Today, Library, Paper/PDF reader, Research Journey, Literature Discovery Galaxy: **0 violations** in Chromium and Firefox; passes counts 24–32 per page | **VERIFIED (dated, six representative pages, English Light theme)** |
| CI Browser E2E | Required check `Browser E2E` (25 release-critical Playwright specs / 115 tests per governance docs) green on current main CI run `50514889652`; covers production build + server + PostgreSQL | **VERIFIED (CI current main)** |
| M2 visual QA prior baseline | 134 captures/21 surfaces/52 states, 27 axe scans 0 violations, 61/61 theme pairs, six-locale/RTL checks (dated M2-4 report) | **VERIFIED (dated prior milestone, representative surfaces)** |

### 2.2 Known limitations and non-claims

1. **WebKit/Safari not validated** — unavailable on validation host; Safari/iOS behavior unverified. Required before any "all major browsers" or universal cross-browser claim.
2. **No manual assistive-technology testing** — NVDA, JAWS, VoiceOver, Orca, screen magnification, voice control, switch access not tested. Automated axe scans and keyboard checks are not screen-reader certification.
3. **No physical touch/mobile hardware** — only emulated viewport/touch in desktop browsers; no on-screen keyboard, real device performance, orientation, or mobile screen-reader testing.
4. **No real OS forced-colors/high-contrast or dark-mode contrast audit** — only Chromium forced-colors emulation layout check; no manual color-vision/contrast audit.
5. **Representative pages, not exhaustive** — axe scans and manual flows covered six primary surfaces; admin, settings subpages, error/edge states, all dialogs and all locale/theme combinations were not manually exercised in every browser.
6. **Zoom/reflow** — no explicit 200%/400% browser zoom or text-spacing audit recorded.
7. **PDF reader** — text-layer and keyboard/dialog flows verified, but full PDF accessibility tree, annotations, and screen-reader PDF experience not audited.
8. **No WCAG conformance statement** — automated checks target WCAG 2 A/AA, 2.1 A/AA, 2.2 AA rules available in axe-core; this does not establish conformance. Any public accessibility statement must be scoped and human-reviewed.

### 2.3 Manual accessibility validation requirements (before any stronger claim or public accessibility statement)

- [ ] Run Playwright WebKit or real Safari on macOS/iOS across auth, Today, Library, PDF reader, Journey, Galaxy, Settings/theme, error states; record results and screenshots.
- [ ] Keyboard-only walkthrough of complete core journeys (bootstrap/login, workspace/library, upload/processing, PDF reader/annotations/search, Journey, Galaxy, tasks/time, settings/providers, admin where applicable) with focus visibility/order, no keyboard traps, dialog focus return; record results.
- [ ] Manual screen-reader session matrix: at least NVDA + Firefox/Chrome (Windows) and VoiceOver + Safari (macOS/iOS) or Orca + Firefox (Linux) as appropriate; include forms, errors, live regions, PDF reader, Journey/Galaxy controls, RTL Persian/Arabic pages; record issues/severity.
- [ ] Physical touch device checks (iOS/Android) with on-screen keyboard, viewport rotation, reduced motion, screen reader if available.
- [ ] Real Windows High Contrast / forced-colors and OS reduced-motion checks; manual color-contrast audit (normal/large text, non-text UI, light/dark themes).
- [ ] Browser zoom/text spacing 200%/400% reflow checks; check horizontal scrolling, clipped content.
- [ ] Automated axe/CI scans extended to additional representative routes/admin/error states and dark/RTL contexts; document known exceptions.
- [ ] Remediate critical/serious issues; document remaining limitations; human accessibility reviewer sign-off before any conformance/universal claim.

**REL-06 disposition:** **Accept documented limitations for v0.1.0 self-hosted release scope** (Chromium/Firefox automated and emulated coverage verified; WebKit/manual assistive/touch/forced-colors not verified). **PENDING HUMAN APPROVAL** of this scope limitation; no universal accessibility/cross-browser claim is made.

---

## 3. Scalability and capacity scope (REL-07)

### 3.1 Tested capacity evidence (VERIFIED — dated 2026-12-19)

Source: [`PERFORMANCE-AND-CAPACITY-REPORT.md`](../real-world-qualification/PERFORMANCE-AND-CAPACITY-REPORT.md). Environment: single host 12 logical CPUs (Intel Core 5 210H), 30 GiB RAM, RTX 4050 6 GB GPU + Intel iGPU (all staging services loopback); synthetic multi-user load against the production build; measurements are staging-specific, not universal benchmarks.

| Load level | Requests | RPS | HTTP errors | p50 ms | p95 ms | p99 ms | Staged RSS max | DB conns max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 4 concurrent users (20 s) | 1,108 | 54.40 | 0 | 32.88 | 383.10 | 494.27 | 4.77 GB | 31 |
| 8 concurrent users (20 s) | 1,569 | 77.06 | 0 | 55.79 | 457.84 | 656.58 | 5.00 GB | 34 |
| 12 concurrent users (20 s) | 1,689 | 83.58 | 0 | 67.17 | 722.79 | 1,102.32 | 5.12 GB | 34 |

- Mixed load total: 4,366 requests across 4/8/12 levels (3 workspaces, 20 s each), **0 HTTP errors**.
- At 12 concurrent users averaged: app ~1.78 CPU cores / 647 MB RSS; worker ~0.01 CPU / 246 MB idle; PostgreSQL ~0.23 CPU / 1.01 GB; Qdrant ~0.03 CPU / 700 MB; MinIO ~0.01 CPU / 147 MB; embedding ~5.32 CPU cores / 2.34 GB; host CPU ~66% avg / 79% max.
- Targeted probes: 12 concurrent logins total 884.8 ms (p95 862 ms); 12 concurrent uploads 12/12 HTTP 200 (p95 253.3 ms); extraction avg 104 ms for 2-page fixture; embedding index avg 1,122 ms for 2 chunks; 12 concurrent docs READY ~6.09 s extraction / all embeddings ~15.76 s; BGE-M3 single query p50 108.4 ms, batch-32 13–17 embeddings/s CPU; hybrid retrieval v2 at 12 mixed users p95 1,131.4 ms; Journey/Galaxy page renders p95 161/218 ms; worker backlog drain READY in 2,186 ms after worker restart; backup/restore tiny fixture ~3.3 s/~9.2 s.
- Required CI Compose smoke and DB-gated tests green on current main (`50514889652`, `50514889642`); no application change since dated performance test.

### 3.2 Single-node architecture assumptions

- One self-hosted Linux host running PostgreSQL 16, MinIO/S3-compatible object storage, Qdrant (derived vector index), app (Next.js), worker (separate process/same image), optional embedding/external-search profiles; default Compose publishes only `127.0.0.1:3000` and places internal services on internal networks.
- Single-node failure interrupts service; **no built-in HA/failover, load balancer, read replica, PostgreSQL cluster/WAL archiving/PITR, or multi-node orchestration**.
- Sessions persist in PostgreSQL with shared `AUTH_SECRET` across app replicas in principle, but auth rate limiting, metrics counters, audit spool/log directories and local backup status are process/host-local; horizontal app scaling requires externalized rate limiting/metrics/log collection and centralized audit/backup handling not currently provisioned.
- Worker uses PostgreSQL task claims with lease fencing, so multiple worker replicas are architecturally supported, but multi-worker scaling was not load-tested; single worker concurrency 2 observed; embedding/Qdrant capacity must scale with workers.
- Agent is host-native OCI single-host, disabled by default, excluded from v0.1.0 profile; not part of capacity claim.
- External scholarly APIs/LLM/email providers have external rate limits/availability beyond ResearchFlow control; existing qualification observed Crossref intermittent timeout.

### 3.3 Database and worker limitations

- **Database:** PostgreSQL 16 canonical single-node; Prisma default connection pool; no PgBouncer/pooler shipped; max observed 34 connections at 12 users (active 2–4); DB RSS ~1 GB; migrations forward-only (current 83 migrations); backup/restore tested on tiny fixture only. Larger teams require connection pooling/HA/sizing validation not performed.
- **Worker:** extraction/chunking/embedding/Agent/Galaxy tasks queued in PostgreSQL; concurrency 2 per worker in staging; PDF extraction speed measured on 2-page sample fixture only (not large PDFs); large uploads/batches will queue; embedding is slowest CPU stage; worker outage recovers backlog after restart (verified); poison tasks hit terminal `FAILED` at `maxAttempts`; no multi-hour soak/backlog flood test.
- **Embedding bottleneck:** CPU BGE-M3 ~5.3 of ~7.4 active cores at 12 users and drives retrieval p95 up to ~1.13 s; CPU embedding dominates resource use. GPU/remote embedding not production-validated; hosted embedding APIs unvalidated.
- **Storage/Qdrant:** local MinIO index on single host; no large-object/large-library benchmark; Qdrant derived index ~700 MB at fixture scale; disk exhaustion behavior not tested.
- **Browser/UI:** Journey/Galaxy render times client GPU-sensitive (hardware Intel ANGLE/OpenGL roughly halves Journey render vs SwiftShader; no hardware-GPU WebGL FPS claim); many concurrent browsers add client-side load not measured as server capacity.

### 3.4 Planning resource guidance (not guarantees)

| Profile | Intended scope | Planning resources (from docs/performance report) | Evidence / caveats |
|---|---|---|---|
| Small — individual/small team | Up to 4 concurrent users tested | Core non-embedding: ~4 vCPU / 8 GB RAM / ~40 GB SSD; with CPU embedding recommended ~6–8 vCPU / 12–16 GB RAM or offload/disable embedding; ~2.3 GB model files if embedding | Tested level 4: 54 RPS, 0 errors, API p95 383 ms, RSS 4.8 GB; planning estimates on unknown smaller hardware NOT VERIFIED |
| Medium — multiple groups | Up to 12 concurrent users tested | ~12–16 vCPU / 16–32 GB RAM / ~100 GB SSD; dedicated CPU/GPU/remote embedding; managed PostgreSQL 16 with pooling; Qdrant dedicated; object storage with scoped identities; multiple workers possible | Tested on 12-CPU/30 GiB host at 20 s levels; single-node limits remain; not a benchmark for smaller or shared hardware |
| Larger — multiple teams / HA | **Not tested beyond 12 concurrent users** | Requires architecture/operations validation: HA PostgreSQL, load balancer, multiple app/worker replicas, edge rate limiting, centralized metrics/log/audit, HA Qdrant/object storage, GPU/remote embedding/LLM | **NOT VERIFIED / DEFERRED**; do not claim support |

### 3.5 Missing tests and non-claims

- No test beyond 12 concurrent users; no multi-hour/24 h soak; no large-PDF (e.g., hundreds of pages/large file near 50 MB limit) or large-library (thousands of papers/objects) benchmark; no real disk-full/IO-degradation or network partition test; no production-scale backup/restore/RTO benchmark; no multi-node/HA/failover/rolling-upgrade test; no distributed load generator across network; no multi-worker/embedding-GPU scaling benchmark; no memory-leak/retention soak; no denial-of-service or rate-limit saturation test at scale; no backup/restore concurrency under load.
- Capacity statements apply only to the tested small/small-team single-node scope; production hardware and datasets must be measured before commitments. BGE-M3 CPU is the main latency bottleneck; Journey/Galaxy client rendering depends on client GPU.

**REL-07 disposition:** **Accept tested small/medium single-node scope with documented limitations for v0.1.0**; no claim for >12 concurrent users, HA, multi-node, long soak, or large-scale data. **PENDING HUMAN APPROVAL** of scope limitation; larger/HA commitments require new qualification (DEFERRED).

---

## 4. Post-v0.1.0 improvement plan (DEFERRED TO FUTURE RELEASES)

### 4.1 Accessibility/browser roadmap

1. **WebKit/Safari qualification:** install/ship Playwright WebKit in CI or dedicated macOS runner; run core flows and axe scans; track/fix defects; publish browser support matrix after evidence.
2. **Manual assistive-technology audit:** schedule NVDA/Firefox/Chrome (Windows), VoiceOver/Safari (macOS/iOS), Orca/Firefox (Linux) sessions covering auth, library/PDF, Journey, Galaxy, settings; document findings/severity and remediation.
3. **Real-device/forced-colors/reflow testing:** physical iOS/Android touch devices, Windows High Contrast/forced colors, OS reduced motion, 200%/400% zoom, text spacing; manual contrast audit light/dark/RTL.
4. **Broader automated coverage:** expand axe/Playwright coverage to admin/error/settings/remaining locale & theme contexts; add keyboard-only journey tests, focus traps/return, live-region announcements.
5. **PDF reader accessibility:** audit PDF.js text layer/annotations/keyboard/screen-reader semantics; add accessibility documentation and limitations.
6. **Accessibility statement:** after evidence, publish a scoped, dated accessibility statement with known limitations and contact route; avoid "fully WCAG compliant" claims without audit.

### 4.2 Scalability/reliability roadmap

1. **Capacity/soak qualification:** define scripted load harness for 12/25/50 concurrent users, 1 h/8 h/24 h soak, large PDFs/large libraries, disk-full/IO-latency/network partition; measure p95/p99, errors, memory/CPU/DB connections, queue backlog, recovery.
2. **Database operations:** evaluate PgBouncer/pooler, PostgreSQL HA/failover or managed service guidance, WAL archiving/PITR, backup/restore benchmark at realistic dataset sizes, migration rehearsal under load.
3. **Application horizontal scaling:** externalize rate limiting to reverse proxy/WAF/Redis, externalize metrics counters, centralize logs/audit spool, document multi-replica app/worker topology, load balancer/health checks, sticky/SSE considerations.
4. **Worker/embedding scaling:** benchmark multiple workers and GPU/remote embedding; add explicit Compose resource limits for embedding; queue-depth autoscaling guidance; large-document extraction pipeline benchmarks.
5. **Observability/SLOs:** define SLIs/SLOs and capacity alerts; validate external monitoring/pager/SIEM and DR drills (see [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](./DISASTER-RECOVERY-AND-MONITORING-PLAN.md)).
6. **Performance budgets:** track frontend bundle/render costs for Journey/Galaxy, WebGL/GPU guidance, and server latency budgets in CI where feasible.

---

## 5. Human scope acceptance record (required)

| Scope limitation | Recommended acknowledgment | Human decision/signature | Date (UTC) |
|---|---|---|---|
| Chromium/Firefox automated+emulated accessibility only; WebKit/manual assistive/touch/forced-colors unverified | Accept documented limitation; no universal claim | `[ ]` Accepted `[ ]` Require more validation | |
| Tested capacity up to 12 concurrent users, single node, 20 s levels, small fixtures; no >12/HA/soak/large-data claim | Accept documented limitation; measure before larger commitments | `[ ]` Accepted `[ ]` Require more validation | |
| Post-v0.1.0 improvement plan (accessibility + scalability) | Acknowledge/plan resourcing | `[ ]` Acknowledged | |

**Overall status:** REL-06 and REL-07 remain **documented coverage/capacity limitations** pending explicit human acceptance; they do not block self-hosted v0.1.0 within the stated scope, but block broader accessibility/cross-browser or scalability/HA claims.
