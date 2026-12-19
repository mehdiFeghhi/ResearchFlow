# ResearchFlow — Multi-Researcher Concurrency and Reliability Report

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase C
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Isolated staging deployment described in `DEPLOYMENT-ENVIRONMENT-ASSESSMENT.md` / `REAL-HOST-DEPLOYMENT-REPORT.md` (loopback-only, non-public).
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — 12 simultaneous synthetic researchers, 3 tenant workspaces, concurrent uploads/extraction/embedding/retrieval/journey/galaxy/task/activity flows, and failure/restart scenarios produced **zero request errors and no observed data corruption**. Tested concurrency is limited to the measured 12-user staging scope on one host; >12 concurrent users, multi-node/HA, packet-loss, and actual OS reboot remain untested.

---

## 1. Test data and synthetic users

- **Synthetic accounts:** 12 researchers seeded across 3 workspaces (4 per team: owner, admin, member, member), all with synthetic verified emails/passwords; separate bootstrap owner, signup/verification/reset accounts, and a dedicated Agent isolation account. No real researcher data was used.
- **Synthetic corpus:** all PDFs were the repository test fixtures (`sample-paper.pdf` 1,323 bytes; `multipage-paper.pdf`) uploaded under unique synthetic filenames per user/run; titles, tasks, journeys, reports, websites, timers and messages were synthetic.
- **Isolation:** disposable PostgreSQL cluster, MinIO bucket, Qdrant instance and object store under `/tmp/opencode/rf-rwq-stage`; standard staging app/worker on loopback behind local TLS proxy.
- **All requests** used authenticated sessions through the TLS proxy (except direct provider/embedding probes noted in Phase G).

---

## 2. Concurrent session and workload scenarios

| Scenario | Concurrency | Result | Measured evidence |
|---|---|---|---|
| Simultaneous authenticated logins | 12 | **PASS** | 12/12 succeeded in 884.8 ms total; request latency min 379 ms, p50 605.9 ms, p95 862 ms; all 12 `/api/w/:workspaceId` checks HTTP 200 |
| Concurrent document uploads | 12 | **PASS** | 12/12 HTTP 200 in 256.1 ms total (p50 248.3 ms, p95 253.3 ms); each returned `QUEUED` task; same fixture bytes under unique names |
| Concurrent PDF extraction | 12 docs queued behind 2-worker concurrency | **PASS** | All 12 documents reached `READY` within 6.09 s of upload start; 12 `document.extract` jobs avg 104 ms (min 76, max 135), 12 `document.chunk` avg 88 ms (min 69, max 110) |
| Concurrent embedding generation | 12 docs → 24 chunks/embeddings | **PASS** | All 12 `embedding.index` jobs COMPLETED; 24 embeddings/chunks persisted; total time to all embeddings ready 15.76 s from upload start; job avg 1,122 ms (min 1,026, max 1,217) per 2-chunk doc; Qdrant collection updated |
| Concurrent Library / workspace reads | 12 users mixed load | **PASS** | 0 errors over 4,366 requests across 3 levels (20 s each); per-endpoint p95 ≤ 723 ms overall; see §3 |
| Concurrent Journey operations | 12 users (reads/renders) + API create/path/node/move tests | **PASS** | Browser E2E Journey suites passed; API creation/node move persisted deterministic order `["TASK","PAPER"]`; page latency p95 161 ms under concurrent load |
| Concurrent Galaxy operations | 12 users neighborhood/page + 6-client search probe | **PASS** | Galaxy neighborhood p50 71.9 ms / p95 133.3 ms (211 requests); Galaxy library search p50 40.1 ms / p95 84.5 ms (340 requests); 0 errors |
| Concurrent task updates | 12 users reads + ownership/update tests | **PASS** | Task creation/edit authorization enforced; owner-edit priority persisted `HIGH`; 0 load errors on task list endpoint |
| Concurrent research activity | 12 users dashboard reads + timer lifecycle | **PASS** | Activity dashboard under load 0 errors; timer start/update/stop recorded a COMPLETED session with description/1s duration, visible to owner, invisible to outsider (404) |
| Simultaneous AI requests | 4 concurrent real vLLM requests | **PASS** | 4/4 HTTP 200; latencies 114.5–114.9 ms; see Phase G report |
| Concurrent session expiration/revocation | Multi-session + admin revoke | **PASS** | Logout revoked only current session (other session stayed 200); password reset revoked all previous sessions (401); admin session revocation revoked 4 target sessions (401) while target re-login worked; expired DB session rejected 401; unrelated sessions stayed valid |
| Post-load file integrity | 12 load-uploaded documents | **PASS** | All 12 private files returned HTTP 200 with expected 1,323-byte length/fixture identity; foreign tenants received 404 |
| Post-load hybrid retrieval | 3 workspaces | **PASS** | All 3 workspaces returned HTTP 200, `mode: hybrid`, no degradation, 4 cited items each |

---

## 3. Mixed-load measurements

Test method: authenticated mixed workload (Workspaces, Journeys, Tasks, Activity dashboard, Galaxy neighborhood, Processing status, private PDF download, Journey page, Galaxy page, retrieval v2) at concurrency 4, 8, and 12 for 20 seconds each, with process/system/database resource sampling every 500 ms. Host: 12 logical CPUs, 30 GiB RAM, staging stack all on loopback.

| Level | Duration | Requests | RPS | Errors | p50 ms | p95 ms | p99 ms | Avg ms | CPU cores avg/max (sum of staged processes) | Staged RSS avg/max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 4 concurrent users | 20.37 s | 1,108 | 54.40 | 0 (0%) | 32.88 | 383.10 | 494.27 | 73.25 | 6.80 / 8.14 | 4.68 / 4.77 GB |
| 8 concurrent users | 20.36 s | 1,569 | 77.06 | 0 (0%) | 55.79 | 457.84 | 656.58 | 102.91 | 7.35 / 8.92 | 4.95 / 5.00 GB |
| 12 concurrent users | 20.21 s | 1,689 | 83.58 | 0 (0%) | 67.17 | 722.79 | 1,102.32 | 143.01 | 7.38 / 8.50 | 5.08 / 5.12 GB |

### 3.1 Per-endpoint latency at 12 concurrent users

| Endpoint | Requests | Errors | RPS | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|---:|
| Workspaces list | 236 | 0 | 11.68 | 46.09 | 91.10 | 121.03 |
| Journeys API | 204 | 0 | 10.09 | 37.94 | 81.32 | 123.96 |
| Research tasks API | 196 | 0 | 9.70 | 40.20 | 82.41 | 119.56 |
| Activity dashboard | 170 | 0 | 8.41 | 58.50 | 104.85 | 131.08 |
| Galaxy neighborhood | 171 | 0 | 8.46 | 100.36 | 157.35 | 223.25 |
| Processing status | 136 | 0 | 6.73 | 67.24 | 127.31 | 158.23 |
| Private PDF download | 99 | 0 | 4.90 | 56.77 | 97.76 | 111.68 |
| Journey page render | 133 | 0 | 6.58 | 91.16 | 161.39 | 236.97 |
| Galaxy page render | 138 | 0 | 6.83 | 114.02 | 218.49 | 272.37 |
| Retrieval v2 (hybrid) | 206 | 0 | 10.19 | 640.94 | 1,131.40 | 1,193.05 |

The dominant latency contributor was retrieval v2, which calls the CPU BGE-M3 embedding service for the query; the embedding service averaged ~5.3 CPU cores during load. PostgreSQL connections peaked at 34 (active max 2–4) across all levels; background task queue depth stayed 0 during the read-heavy mixed load.

### 3.2 Isolated read-path probe (6 concurrent clients, 8 s)

| Path | Requests | Errors | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|
| Galaxy neighborhood | 211 | 0 | 71.89 | 133.29 | 165.39 |
| Galaxy internal library search | 340 | 0 | 40.06 | 84.46 | 120.83 |
| Retrieval v2 hybrid | 51 | 0 | 257.15 | 523.81 | 627.91 |

---

## 4. Isolation requirements verification

| Requirement | Result | Evidence |
|---|---|---|
| User A cannot access User B's private documents | **PASS** | 3 team cross-tenant checks: foreign workspace/processing/file all 404; processing/file 404 bodies identical to random-UUID missing-resource responses (no existence oracle); post-load same-tenant downloads 200, foreign 404. |
| Workspace boundaries enforced | **PASS** | Non-member `/api/w/:ws`, tasks, audit, retrieval, journey snapshot, library resource, website detail all return 404; load tested 3 separate tenant workspaces simultaneously; retrieval returns only 4 authorized items per workspace. |
| Workspace roles enforced | **PASS** | Member cannot list members (403), rename workspace (403), manage providers (403), read audit (403), edit another's task/path (403). Admin can list members (200) but cannot rename workspace (403) or edit another researcher's path (403). Owner-only rename/audit succeeded. |
| Journey ownership and shared-resource semantics | **PASS** | Paths/nodes visible to workspace members; path mutable only by owning researcher (`adminEdit` 403, `otherAddNode` 403, `ownEdit` 200); node canonical PAPER target links to `/library/<resourceId>`; Journey→Galaxy browser scenario passed. |
| Concurrent operations do not corrupt research state | **PASS** | 12 concurrent uploads → all `READY`, 24 chunks/embeddings persisted, all files downloadable, hybrid retrieval working for all teams after 60 s of mixed load; 0 errors; task/report/library/journey state persisted after concurrent operations. |
| Session revocation does not invalidate unrelated sessions | **PASS** | Per-session logout revoked only that session; independent session stayed 200; admin revoke targeted only target user's sessions; unrelated users' sessions remained usable. |
| Background jobs preserve ownership/workspace context | **PASS** | `DocumentVersion.workspaceId` matched uploader workspace; `BackgroundTask.createdById` matched member; Qdrant point payloads carried correct `workspaceId`, `paperId`, document/chunk/embedding IDs; retrieval validated canonical PostgreSQL rows (no cross-tenant citations). |
| Errors do not leak private information | **PASS** | Denied responses contained no stack traces/secrets; foreign and missing paper/file responses identical; logs checked for 9 tested secrets → 0 leaks. |

---

## 5. Failure scenarios and recovery

| Scenario | Method / observation | Result |
|---|---|---|
| Database interruption | Stop PostgreSQL; `/api/health` → 503 `database:error`; app stayed alive; restart → 200; session/PDF intact | **PASS** |
| Object storage interruption | Stop MinIO; `/api/health` 200; PDF download 503 controlled message; restart → 200, SHA match | **PASS** |
| Qdrant interruption | Stop Qdrant; retrieval degraded to lexical `dense-unavailable`; restart → hybrid | **PASS** |
| Worker restart / queue backlog | Stop worker; 4/12-upload scenario left tasks `QUEUED`/`PENDING`; restart → worker claimed and completed; dedicated test reached `READY` in 2,186 ms; embedding queue drained to 0 | **PASS** |
| Application restart | SIGTERM 105 ms; health unavailable while down; restart restored session/PDF/hybrid retrieval | **PASS** |
| Embedding interruption | Stop embedding; retrieval degraded lexical `embedding-failed`; restart (BGE-M3 ready ~6 s) → hybrid | **PASS** |
| Network interruption | OS firewall/`netem` packet loss not used (no root); dependency outage tested by stopping loopback service endpoints | **PASS WITH LIMITATION** |
| LLM timeout | 50 ms `AbortSignal.timeout` against real vLLM → `TimeoutError` at ~51 ms; no crash/secret leak | **PASS** |
| Authentication failure / provider rate limit | Wrong key → 401; controlled loopback 429 provider → app provider test returned structured `{ok:false,status:429}`; no crash | **PASS** |
| Full-stack restart (host-restart simulation) | Stop all staging processes 653 ms; cold start 10,921 ms; health/session/PDF SHA/hybrid retrieval 11/11 persisted | **PASS** |
| Actual host OS reboot | Not performed on shared workstation (would disrupt unrelated host services and requires authorization) | **NOT TESTED** |

---

## 6. Acceptance thresholds and interpretation

No universal performance target was assumed. For this staging environment and intended small-to-medium self-hosted scope, observed results support:

- Zero HTTP errors at tested 4/8/12 concurrent authenticated users over 20 s per level.
- Interactive API p95 stayed below ~0.5 s for non-retrieval reads and below ~1.2 s for hybrid retrieval at 12 concurrent users on the 12-logical-CPU host.
- Resource headroom remained (peak staged RSS ~5.1 GB of 30 GiB; host system CPU ~66–79% during load with embedding CPU utilization dominant).
- The public scholarly/LLM/embedding network variability and browser rendering cost are separate from local API capacity.

---

## 7. Limitations

1. **Tested concurrency cap:** 12 simultaneous authenticated users across 3 workspaces on one host; no claim is made for >12 concurrent users or multiple servers.
2. **Single-node in-process controls:** rate limiting and metrics counters are per-process; horizontal scaling changes their behavior (see Phase H scaling strategy).
3. **No real OS reboot or packet-loss/firewall simulation:** full-stack stop/start and service-stop failure injection were used because the host is a shared workstation without root firewall control.
4. **Local Docker unavailable:** container recreation validated by required CI Compose smoke, not locally.
5. **Synthetic fixture scale:** PDFs were small (1–2 pages); large PDFs, large libraries, and long soak tests were not run.

---

## 8. Conclusion

Under fresh realistic multi-researcher load against the isolated staging deployment, ResearchFlow handled 12 concurrent synthetic researchers with zero errors, correct tenant/role/journey/document isolation, preserved ownership of background jobs, and transparent degradation/recovery across PostgreSQL, MinIO, Qdrant, embedding, worker, and full-stack restarts. The result supports the small/medium self-hosted scope with the explicit limitations above; it does not certify high-availability or unbounded concurrency.
