# ResearchFlow — Performance and Capacity Report

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase H
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Single host, 12 logical CPUs (Intel Core 5 210H), 30 GiB RAM, RTX 4050 6 GB GPU + Intel iGPU, all staging services on loopback. Measurements are from this staging configuration, not a universal benchmark.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — measured capacity supports small/small-team self-hosted use up to the tested 12 concurrent users with zero errors, with CPU BGE-M3 embedding as the dominant bottleneck. No claim is made for untested concurrency, multi-node HA, or GPU embedding throughput.

---

## 1. Measured workloads and results

### 1.1 Multi-user mixed API/UI load (20 s per level; details in Phase C report)

| Level | Requests | RPS | Errors | p50 ms | p95 ms | p99 ms | Staged RSS max | Staged CPU cores avg/max | DB conns max |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 4 concurrent users | 1,108 | 54.40 | 0 | 32.88 | 383.10 | 494.27 | 4.77 GB | 6.80 / 8.14 | 31 |
| 8 concurrent users | 1,569 | 77.06 | 0 | 55.79 | 457.84 | 656.58 | 5.00 GB | 7.35 / 8.92 | 34 |
| 12 concurrent users | 1,689 | 83.58 | 0 | 67.17 | 722.79 | 1,102.32 | 5.12 GB | 7.38 / 8.50 | 34 |

At 12 concurrent users per-process averages: app ~1.78 CPU cores / 647 MB RSS (max 675 MB); worker ~0.01 CPU / 246 MB idle; PostgreSQL ~0.23 CPU / 1.01 GB; Qdrant ~0.03 CPU / 700 MB; MinIO ~0.01 CPU / 147 MB; embedding ~5.32 CPU cores / 2.34 GB; host system CPU ~66% avg / 79% max; host memory used ~13.5 GB including the pre-existing desktop/other services.

### 1.2 Endpoint latencies measured separately

| Operation | Measured result |
|---|---|
| Concurrent authenticated logins (12) | 884.8 ms total; p50 605.9 ms, p95 862 ms |
| Concurrent uploads (12) | 256.1 ms total; p50 248.3 ms, p95 253.3 ms; 12/12 HTTP 200 |
| 4-upload extraction burst | upload latency ~226–234 ms; extraction tasks queued to 2 workers |
| PDF extraction job time (2-page sample fixture) | avg **104 ms** (min 76, max 135); chunking avg 88 ms (69–110) |
| Embedding index job (2 chunks) | avg **1,122 ms** (min 1,026, max 1,217) |
| End-to-end 12 concurrent docs (from upload start) | extraction READY ~6.09 s; all embeddings ready ~15.76 s (includes queued work) |
| BGE-M3 single query | p50 **108.4 ms**, p95 ~121 ms (8 probes) |
| BGE-M3 batch-32 throughput | 1.89–2.46 s per 32 → **13.0–17.0 embeddings/s** CPU |
| Galaxy neighborhood (6 clients, 8 s) | 211 req, 0 errors, p50 71.9 ms, p95 133.3 ms, p99 165.4 ms |
| Galaxy library search (6 clients) | 340 req, 0 errors, p50 40.1 ms, p95 84.5 ms, p99 120.8 ms |
| Retrieval v2 hybrid (6 clients) | 51 req, 0 errors, p50 257.2 ms, p95 523.8 ms, p99 627.9 ms |
| Retrieval v2 at 12 mixed users | p50 640.9 ms, p95 1,131.4 ms, p99 1,193.1 ms |
| Journey/Galaxy HTTP page render (12 mixed users) | Journey p50 91 ms / p95 161 ms; Galaxy p50 114 ms / p95 218 ms |
| Browser render (hardware-accelerated Intel ANGLE/OpenGL 4.6) | Journey 1,124–1,449 ms; Galaxy 1,058–1,321 ms (full DOM/network settle, 3 runs each, 0 console errors) |
| Browser render (software SwiftShader) | Journey 3,368–3,688 ms; Galaxy 1,364–2,041 ms — indicates hardware acceleration roughly halves Journey render time; no GPU FPS/WebGL claim made |
| LLM local vLLM 4B (4 concurrent, short response) | 4× HTTP 200; 114.5–114.9 ms each; single ~148–154 ms |
| Agent turn (local Qwen3.5-4B, tool-calling) | first full turn ~26 s; empty-workspace turn ~19 s; warm multi-step 2-tool turn ~7 s |
| Worker backlog drain | queued upload while worker down → READY in 2,186 ms after worker restart; embedding queue drained to 0 |
| Backup / restore | backup ~3.3 s; restore ~9.2 s for small fixture (29 objects/78 chunks/78 embeddings) |

---

## 2. Bottleneck analysis

1. **CPU embedding dominates concurrent mixed load.** BGE-M3 on CPU consumed ~5.3 of ~7.4 active cores on average at 12 users and drove retrieval p95 above 1.1 s. API/DB/object/vector paths remained light (app ~1.8 cores; PostgreSQL ~0.23; Qdrant ~0.03; MinIO ~0.01). If embedding is enabled on CPU, allocate ≥6–8 physical/logical cores or use a GPU/remote embedding service for latency-sensitive multi-user deployments.
2. **Database contention is low at tested scope.** Max 34 connections (active 2–4) for 12 users; Postgres RSS ~1 GB. Connection pooling would matter before scaling much beyond tested concurrency.
3. **Worker throughput is adequate for small/medium bursts** with concurrency 2 (extraction ~100 ms/doc for 2-page fixture; embedding ~1.1 s/2-chunk doc on shared CPU). Large PDFs/large batches will queue; scale worker concurrency/replicas (optimistic claim/lease fencing exists) and embedding capacity.
4. **Memory is healthy at tested scope.** Staged process RSS peaked ~5.1 GB total (embedding ~2.3 GB, Postgres ~1.0 GB, Qdrant ~0.7 GB, app ~0.65 GB, worker ~0.25 GB, MinIO ~0.15 GB). Host has 30 GiB RAM including other desktop services.
5. **Browser software vs hardware WebGL matters.** Headless default used SwiftShader; enabling ANGLE/GL used Intel integrated GPU hardware acceleration and cut measured Journey/Galaxy navigation settle times substantially. No WebGL FPS or dedicated RTX GPU browser benchmark is claimed; Galaxy/Journey rendering remains client-side GPU-sensitive.
6. **LLM/Agent capacity is GPU-bound and model-dependent.** Qwen3.5-4B AWQ fit in 6 GB RTX 4050 only with `--language-model-only` and 16k context; startup ~28 s. No larger-model/GPU capacity claim is made. Agent defaults off.

---

## 3. Deployment capacity profiles (evidence-based estimates, not certifications)

| Profile | Intended scope | Tested evidence | Recommended minimum planning resources | Notes / scaling |
|---|---|---|---|---|
| **Small** — individual researcher or small team | Up to **4 concurrent users** (tested level 4) | 54 RPS, 0 errors, API p95 383 ms, retrieval p95 ~507 ms, staged RSS 4.8 GB, CPU max 8.1 cores **when CPU embedding enabled** | Core non-embedding: 4 vCPU / 8 GB RAM / 40 GB SSD (matches docs estimate) **plus** extra headroom if CPU embedding enabled: recommend **6–8 vCPU / 12–16 GB RAM** or disable/offload embedding to GPU/remote service; ~3 GB disk for model files if enabled | Single node; daily encrypted backup to off-host storage; TLS proxy; Qdrant optional derived index; SQLite not used. 4 concurrent users tested; do not claim more without testing. |
| **Medium** — multiple research groups | Up to **12 concurrent users** (tested levels 8 and 12) | 77–84 RPS, 0 errors, p95 458–723 ms, retrieval p95 up to 1.13 s, staged RSS ~5.0–5.1 GB, CPU max 8.5–8.9 cores on 12-CPU host, DB connections ≤34 | **12–16 vCPU / 16–32 GB RAM / 100 GB SSD**; CPU embedding requires dedicated cores or GPU/remote embedding; managed PostgreSQL 16 with connection pooling recommended; Qdrant dedicated; object storage bucket-scoped identities; multiple worker replicas possible | Tested up to 12 concurrent users only; single-node in-process rate limits/metrics remain; configure external/monitoring alerts; scale app/worker horizontally behind TLS LB only with edge rate limiting and shared AUTH_SECRET; plan capacity tests before larger teams. |
| **Larger** — multiple concurrent research teams | **Not tested beyond 12 concurrent users** (no user-count claim) | Architecture inspection + measured single-node ceilings | Multi-node: TLS load balancer + multiple stateless Next.js app replicas; externalized edge/distributed rate limiting; multiple worker replicas; managed/HA PostgreSQL with pooler; Qdrant cluster/appropriate sizing; S3-compatible object storage; GPU embedding/LLM services; centralized logs/audit spool/metrics | **Requires re-architecture/operations validation not performed here.** Current single-node limitations: in-process auth rate limiter (restart clears; not shared), in-process metrics counters, local audit spool/log volume per replica, single Qdrant/Postgres/MinIO processes, host-native single-host OCI Agent, no built-in HA/failover. Do not claim larger deployment support without a dedicated load/HA milestone. |

---

## 4. Scaling strategy and known single-node limitations

- **Application tier:** Next.js app stores sessions persistently in PostgreSQL and signs cookies with shared `AUTH_SECRET`; multiple replicas can run behind a reverse proxy, but in-process rate limiting and metrics must be externalized at the proxy/observability layer, and audit spool/log directories require centralized collection. Sticky sessions are not required by architecture, but concurrent Agent/SSE streams should be routed consistently or supported by shared state.
- **Worker tier:** optimistic claims + lease fencing support multiple worker replicas; ensure embedding service capacity scales with worker count.
- **Data tier:** PostgreSQL is canonical and backs up first; MinIO/S3 holds private PDFs; Qdrant is derived/rebuildable; isolate networks and never publish internal ports.
- **Embedding tier:** CPU BGE-M3 is the main latency bottleneck at 12 users; scale with more CPU cores, dedicated embedding replicas behind auth, or GPU service. Hosted embedding API requires live credential validation.
- **LLM/Agent tier:** local GPU capacity is model/context-dependent; Agent is host-native OCI (not Compose) and disabled by default. For larger deployments use a hosted/remote tool-capable provider with sufficient context and keep per-sandbox network/security boundaries.
- **Known single-node limits:** no HA/failover; single node failure interrupts service; single-host OCI Agent; backup/off-host and certificate/disk/queue alerting are operator-managed; no sustained multi-hour soak/large-dataset benchmark was run.

---

## 5. Acceptance thresholds used for this staging environment

Derived from host capacity and intended small-team scope (not universal guarantees):

- Zero request errors at tested 4/8/12 concurrent users for 20 s per level.
- Non-retrieval interactive read p95 under ~0.5 s and hybrid retrieval p95 under ~1.2 s at tested 12 concurrent users on this 12-CPU host.
- Process RSS headroom well below 30 GiB host memory (peak staged ~5.1 GB) and DB connections < 50.
- Failure recovery demonstrated without data loss; queue backlog drains after worker restart.

These thresholds were met; they do not establish performance on smaller VPS hardware or untested concurrency >12.

---

## 6. Limitations and conclusion

- Tested concurrency: 12 concurrent authenticated synthetic users, 3 workspaces, 20 s per load level (60 s mixed load total), plus targeted short probes; no multi-hour soak, no large-PDF/large-library benchmark, no distributed load generators across network.
- Hardware-accelerated browser measurement used Intel iGPU ANGLE/OpenGL 4.6; default headless software SwiftShader was compared. No hardware-GPU WebGL FPS or RTX-browser benchmark is claimed.
- Single 6 GB GPU handled only the 4B AWQ model with language-only mode; no larger local model or GPU scaling benchmark.
- All software ran on one host; no HA/multi-node test.

Within those limits, the measured staging deployment supports small individual/small-team use up to 4 concurrent users comfortably and up to 12 concurrent users with zero errors on the 12-CPU/30GiB host, with CPU embedding as the primary capacity bottleneck and explicit scaling guidance above.
