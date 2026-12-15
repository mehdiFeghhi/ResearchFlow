# ResearchFlow — Performance and Reliability Review

**Date:** 2026-12-15
**Scope:** build/runtime, query bounds, browser rendering, SSE, Agent runtime, reliability.

## Observations

- Production Next.js build succeeded (`pnpm --filter @paper-viewer/web build`).
- Bounded queries/pagination retained across Library, Tasks, Reports, Journey paths/nodes, Admin lists/logs/audit, website snapshots/annotations; no new N+1 query introduced in new admin workspace detail (parallelized counts/reads) or website report create.
- New `/admin/workspaces/[id]` uses Promise.all counts and bounded 200 memberships/25 audit rows.
- Reports export/download runs client-side from already-loaded report data (no server memory cost).
- Website JS rendering remains optional/isolated per capture; no new heavy client dependency added (playwright-core is server external; axe-core dev-only). Agent plugin additions are stdlib-only HTTP client schemas.
- SSE live monitor streams real log tail with heartbeat/pause/reconnect, bounded 600 rendered records and 2,000 dedup keys; navigation-abort console error is expected browser behavior and documented in cross-browser evidence.
- Journey keeps software WebGL LOD/DPR caps, offscreen/hidden pausing and raycast throttling; no changes to renderer in this pass.
- Reliability: localized root error/not-found boundaries; task draft safety; admin resend/session revocation; fresh + incremental migrations; health checks report honest configuration/sampled status; no fabricated metrics.

## Validation

- Build/lint/unit/E2E/fresh DB all passed as reported; milestone-5 console audit 0 errors; six-locale/responsive/zoom/browser QA passed.
- Local Hermes cancellation and SSE stream proof persisted events (9 events normal; 67 events cancellation).

## Limitations

- No load/stress test with production-scale datasets; no Lighthouse/bundle-size budget run in this pass.
- Hardware-GPU browser performance not measurable (headless SwiftShader); physical devices not tested.
- Local Ollama 7B inference latency (~seconds per turn) reflects local model, not network/provider production latency.
