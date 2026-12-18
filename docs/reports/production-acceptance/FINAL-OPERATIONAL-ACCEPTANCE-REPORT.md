# ResearchFlow — Final Operational Acceptance Report

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase H
**Baseline:** `b3ba7cac9a739809fcf7f40bfed4816ccbd37a9b` (`main`)
**Operational fixes PR:** [#53](https://github.com/mehdiFeghhi/ResearchFlow/pull/53) — code commit `6969805` (verified required checks: CI `50393176752`, Deployment smoke `50393176492`, CodeQL `50393176759`, all `success` on that code commit; docs/reports added in follow-up commits on the same PR)

## FINAL VERDICT: **READY WITH DOCUMENTED LIMITATIONS**

No public release, tag, registry push or public deployment was created. This report is an evidence-backed deployment decision input, **not** publication authorization.

---

## 1. Executive summary

The stabilized application was exercised end-to-end as an isolated, non-public production deployment with real PostgreSQL, MinIO, Qdrant v1.20.3, BGE-M3 embedding service, TLS reverse proxy, SMTP TLS test server, local Ollama provider, live public scholarly providers, backup/restore rehearsal, and Agent OCI smoke/isolation. Two production defects found during this milestone were fixed in PR #53: **SMTP STARTTLS always rejected real servers** (negotiated TLS state bug) and **Compose optional external-search invoked removed pnpm**. Both were verified after fixing. Required CI on the fix commit passed all 9 gates including actual Docker image/SBOM/Trivy policy and Compose first-use smoke.

The system is **technically ready for the supported self-hosted Profile A (non-Agent) deployment** with documented limitations and operator duties. It is **operationally ready for real users in that scope**, but not unconditionally certified: accepted container exceptions, untested live hosted-provider/SMTP-relay/SearXNG credentials, unverified WebKit/manual assistive sessions, local Docker execution limitation (compensated by CI), and a failed local 7B Agent conversational turn remain explicit conditions/limitations. No code-level blocker remains for core Profile A deployment after acknowledging those conditions; **Agent conversational deployment is not ready to claim** until validated with a capable model/provider.

## 2. Consolidated acceptance matrix

Statuses: **PASS**, **PASS WITH LIMITATION**, **FAIL**, **NOT TESTED**, **NOT APPLICABLE**.

### 2.1 Infrastructure and deployment

| Requirement | Status | Evidence / note |
|---|---|---|
| Clean first-time deployment | **PASS** | Isolated fresh PostgreSQL 16 + 83 migrations + app/worker/TLS proxy; CI Compose fresh smoke `success`. |
| Environment configuration and startup validation | **PASS** | Mode-0600 env; production startup rejected MinIO root identity; placeholders/weak secret checks reviewed and observed. |
| Secret injection / no tracked credentials | **PASS** | Only `.env.example` tracked; generated local env outside Git; reports contain no secrets. |
| Database initialization and persistence | **PASS** | PostgreSQL 16.14 isolated cluster; restart retained data/session/PDF. |
| Migration execution | **PASS** | Fresh 83 migrations, 0 failed. |
| Upgrade path from supported baseline | **PASS** | 80→83 upgrade rehearsal fixture preserved, zero drift; current app booted on upgraded DB. |
| Rollback / recovery procedure | **PASS WITH LIMITATION** | Backup restore into isolated targets passed; in-place schema rollback not supported; old-binary→new-binary rolling rollback not locally executed. |
| TLS reverse proxy / headers | **PASS WITH LIMITATION** | Apache TLS proxy + local CA verified HSTS/CSP/security headers and full browser flows; public CA/DNS/production proxy and explicit spoofed-XFF rate-limit test not covered; operator-owned config. |
| Health and observability | **PASS WITH LIMITATION** | `/api/health`, `/api/metrics` auth, backup age, logs/audit spool validated; no live alert webhook/pager/SIEM; `/api/health` does not include object/Qdrant by design. |
| Graceful shutdown / restart | **PASS** | SIGTERM app/worker clean exits (~207 ms); restarts persisted data; CI Compose restart step passed. |
| Local Docker/Compose execution | **PASS WITH LIMITATION** | **Not executable locally** (Docker absent; Podman rootless blocked by missing `newuidmap`); actual Docker/Compose validated by required CI Deployment smoke. |
| Optional external-search Compose command | **PASS** | Defect fixed (direct Node/tsx); Node-only command verified health/degraded/401/502/graceful shutdown. |
| Optional SearXNG live runtime | **NOT TESTED** | No live SearXNG instance/container locally; service accepts config and fails visibly when absent; procedure documented. |

### 2.2 Services and runtime

| Requirement | Status | Evidence / note |
|---|---|---|
| PostgreSQL fresh/upgrade/restart/outage | **PASS** | Fresh 83; 80→83; restart persistence; DB-down health 503/start-up survival → recovery 200. |
| MinIO provisioning/upload/retrieval/restart/outage | **PASS WITH LIMITATION** | Bucket-scoped app + read-only backup identities, upload/download SHA exact, restart persistence, outage 503→recovery; local image version/provisioning helper differs from pinned path validated by CI Compose smoke. |
| Qdrant initialization/persistence/restart/outage | **PASS** | Exact v1.20.3 asset; 2 points/1024-dim; restart retained; outage degraded to lexical then hybrid recovered; snapshot restore passed. |
| Real BGE-M3 embedding service | **PASS** | Real CPU service metadata/dim/revision; parity/paraphrase vectors; transcription to 2 embeddings and Qdrant indexing. |
| Background worker | **PASS** | Extraction/chunk/embedding index completed; graceful signal; CI DB/worker contracts passed. |
| Agent disabled by default | **PASS** | `AGENT_ENABLED=false` default; live routes 404; Compose non-Agent. |
| Agent host-native OCI isolation/lifecycle | **PASS WITH LIMITATION** | OCI smoke health true; adversarial isolation **51/51 PASS**; fail-closed missing rootfs; kill/reprovision; host CPU quota not delegated/AppArmor not enforced (documented host limits). |
| Agent full conversational turn | **FAIL (local 7B model)** | Real sandbox + LLM proxy called, Hermes returned empty response at 16k and 32k context; ResearchFlow truthfully marked run FAILED `empty_final_answer`. Requires capable tool-calling model/provider; not an OCI isolation failure. |

### 2.3 Security

| Requirement | Status | Evidence / note |
|---|---|---|
| Container image build / SBOM / Trivy policy | **PASS** | Required CI run `50393176492`: policy PASS, image ID `sha256:34ffc06d…cf750e`, 0 CRITICAL / 10 HIGH matching owned exceptions / 0 blocking. |
| CRITICAL container findings | **PASS** | 0. |
| HIGH container findings | **PASS WITH LIMITATION** | 10 unfixed Debian bookworm findings under owned unexpired exceptions (`release-manager`, reviewBy 2027-03-31); no new findings; exceptions not suppressed/widened. |
| Dependency audit | **PASS** | `pnpm audit --prod --audit-level high` → no known vulnerabilities. |
| Secret handling / tracked files | **PASS** | No tracked `.env`; secret-pattern grep only synthetic test fixtures; no secrets in reports/logs/screenshots. |
| Container permissions | **PASS WITH LIMITATION** | Non-root UID 1001, cap_drop ALL, no-new-privileges, loopback ports defined and CI image/Compose verified; local `docker inspect` unavailable. |
| Network exposure / internal services | **PASS** | Local services loopback; Compose publishes only loopback app port; internal search networks; no public deployment. |
| Reverse-proxy trust / rate limiting | **PASS WITH LIMITATION** | Local TLS proxy + `TRUST_PROXY` used; single-node in-process rate limits and proxy XFF-overwrite requirement accepted (`ACC-02`); no multi-node/load test. |
| Auth boundaries / session revocation / CSRF | **PASS WITH LIMITATION** | Workspace 404 isolation, logout revocation, secure cookie, single-use verify token, CSRF SameSite=Lax accepted design. Bootstrap claim-before-exposure remains operator duty. |
| Backup security / restore guards | **PASS** | GPG AES-256, separate passphrase, config encrypted, live-target guard refused exit 2, hash/count verification passed. |
| SMTP TLS security | **PASS** | STARTTLS bug fixed; CA-signed local TLS server verified cert+auth; production rejects insecure SMTP flag. |
| Agent sandbox isolation | **PASS** | 51/51 isolation checks; no host/Ollama/Postgres/internet access; 401 proxy/gateway unauth; Landlock ABI7; caps 0; seccomp; no-new-privs; missing rootfs fail-closed. |
| GitHub governance/alerts | **PASS** | 9 required checks active; CodeQL/Deployment smoke/CI success on fix commit; API reported 0 open code-scanning/Dependabot/secret-scanning alerts at audit time. |

### 2.4 External integrations

| Requirement | Status | Evidence / note |
|---|---|---|
| Generic LLM provider configuration + real inference | **PASS WITH LIMITATION** | Real local Ollama connection created/tested healthy (2 models); real non-stream PONG 2,958 ms; real SSE stream 25 chunks/26 events 1,143 ms; real tool call `get_time`; timeout and 404 model failure handled. Auth-failure/429 not inducible on local no-auth Ollama; hosted paid providers not available. |
| Embeddings endpoint/auth/dimensions/retrieval/failure | **PASS** | Real local BGE-M3 + auth 401/model 422/empty 400; 1024-dim vectors; cosine paraphrase 0.8053 vs unrelated 0.3048; full hybrid retrieval 10/10. External embedding API credentials unavailable. |
| SMTP auth/verification/reset/errors | **PASS WITH LIMITATION** | Fixed STARTTLS; real TLS SMTP AUTH PLAIN delivered reset + verification captures; token verified single-use; auth failure/connect refused mapped; external relay/resend live credentials unavailable. |
| Scholarly providers (OpenAlex/Crossref/arXiv) | **PASS WITH LIMITATION** | Live health all true (2.6 s/3.2 s/1.3 s); live search 200 12 results (6 OpenAlex + 6 Crossref); invalid/empty 400; no keyed/rate-limited live provider failure; Semantic Scholar off by default. |
| External search service / SearXNG | **PASS WITH LIMITATION** | Node-only service health/readyz/401/502/graceful shutdown verified; live SearXNG profile not run. |
| Agent conversational model capability | **FAIL (local 7B model)** | See §2.2; requires capable provider/model with verified Agent tool behavior. |

### 2.5 Backup / disaster recovery

| Requirement | Status | Evidence / note |
|---|---|---|
| Encrypted backup creation | **PASS** | Core backup ~3 s (5 artifacts) and Hermes backup ~4 s (6 artifacts); manifest counts/hashes; GPG AES-256; passphrase separate. |
| Integrity verification / isolated restore | **PASS** | ~9–10 s local restore; counts equal; S3 hash verify 1/1; Qdrant 2 points/1024 dims; Hermes 616/616 files; failures empty; live-target guard refused exit 2. |
| Restored app startup + critical workflow | **PASS** | Restored app health 200; login 303; private PDF SHA matched; restored hybrid retrieval 10/10 checks. |
| RPO/RTO large-scale/off-host/alert | **PASS WITH LIMITATION** | Daily timer nominal RPO ≤24 h; measured times small-loopback fixture only; off-host copy, timer install, live alert webhook and large-data benchmark not executed. |

### 2.6 Browser / accessibility

| Requirement | Status | Evidence / note |
|---|---|---|
| Chromium 159 functional flows + axe | **PASS** | All flows passed; 6 axe page scans 0 violations (24–32 passes each); 0 console errors. |
| Firefox 151 functional flows + axe | **PASS** | Same flows passed; 6 axe scans 0 violations; 0 console errors. |
| WebKit / Safari | **NOT TESTED** | Playwright WebKit download stalled twice (500 s/600 s timeouts at 0–10 %); no system WebKit browser. |
| Keyboard / dialog / theme / RTL / mobile emulation / reduced motion | **PASS** | Tab order, Enter login, command dialog Escape, dark/light persistence, RTL fa Today/Journey, 390 px layouts, tap navigation, reduced-motion Journey passed in Chromium and Firefox. |
| Forced colors | **PASS WITH LIMITATION** | Chromium emulated `forced-colors: active` layout passed; no real OS high-contrast session. |
| Manual screen reader / physical touch device | **NOT TESTED** | No NVDA/JAWS/VoiceOver/Orca session; no physical phone/tablet; automated accessibility evidence is not manual certification. |

### 2.7 Publication authorization

| Requirement | Status | Note |
|---|---|---|
| Actual publication decision / authorization | **NOT APPLICABLE / NOT GRANTED** | No `v0.1.0` tag, software GitHub Release, registry publish or public deployment created. Existing `docs-walkthrough-2026-12` docs asset was not modified by this milestone. Publication remains an explicit release-manager decision. |

## 3. Non-PASS item disposition register

This register does **not** silently convert untested items into accepted risks.

| Item | Description | Risk | Evidence | Operational impact | Required action | Responsible role | Blocks deployment? |
|---|---|---|---|---|---|---|---|
| **Local Docker/Compose not executed** | Host lacks Docker; Podman rootless blocked by missing `newuidmap`. | Local container parity gap; packaging defects could theoretically differ from native processes. | Required CI Deployment smoke `50393176492` image build/scan + Compose smoke `success`; Dockerfile/Compose audit. | Core deployment relies on required CI for container packaging. | Optionally repeat Compose smoke on a Docker-capable host; keep CI gate required. | Release engineer | **No** — CI required check passes; condition of evidence limitation. |
| **10 HIGH container findings** | Unfixed Debian bookworm packages (`dpkg`, `gzip`, `libacl1`, ncurses×4, systemd libs×2, `perl-base`). | Local privilege escalation/DoS if attacker gains code execution in container; mitigated by non-root/cap-drop/no package managers/runtime non-use. | Scan `50393176492`; exceptions file owner `release-manager`, reviewBy 2027-03-31. | Residual container risk; must be visible to release decision. | Explicit release-manager acceptance; re-review by 2027-03-31 or update base image when fixes land; never suppress. | Release manager / security reviewer | **For unconditional PUBLICATION READY** yes until acknowledged; not a code blocker for self-hosted deployment. |
| **Hosted/paid LLM, external embedding API, external SMTP/Resend relay, SearXNG live, keyed scholarly providers** | No external credentials/live services; local real Ollama, BGE-M3, TLS SMTP and public scholarly APIs were validated. | Unverified provider-specific auth/TLS/rate-limit/delivery/TOS behavior. | `EXTERNAL-INTEGRATION-VALIDATION.md` with reproducible procedures. | Optional integrations must not be enabled in production without live validation; core Profile A works lexically/without optional providers. | Before enabling an integration: configure real credentials and run documented live checks (auth failure, delivery, rate limits, timeouts, no secret leakage). | Operator / release manager | **Conditional:** blocks enabling affected optional integration; does not block core Profile A. |
| **WebKit/Safari** | Playwright WebKit binary unavailable; no system WebKit. | Browser-engine rendering/behavior differences unknown. | Chromium 159 + Firefox 151 pass; download attempts timed out. | Safari/iOS users unverified. | Run WebKit in an environment with installer access; manual Safari/macOS/iOS check before claiming universal browser support. | QA / release manager | **For unconditional cross-browser readiness** yes; not a blocker for documented Chromium/Firefox scope. |
| **Manual screen reader, physical touch, real OS forced-colors** | Automated axe/keyboard/emulated tests only. | Assistive-technology/touch usability defects may remain. | Axe 0/6 pages per browser; keyboard/touch emulation passed. | Accessibility certification not claimed. | Manual NVDA/VoiceOver session, physical iOS/Android device, OS high-contrast check. | QA / accessibility reviewer | **For unconditional accessibility certification** yes; not a blocker for beta with documented limitation. |
| **Agent conversational turn with local 7B model** | Live Agent run failed truthfully `empty_final_answer` at 16k and 32k context; no tool call. | Agent conversations may not function with insufficient model/tool capacity. | OCI smoke + isolation 51/51 pass; Agent logs `notification_no_reply`; run status FAILED `empty_final_answer`; provider connection/Ollama API real inference separately passed. | Agent must remain disabled by default; do not enable conversational Agent until validated with capable model/provider. | Validate Agent end-to-end with a hosted or larger tool-capable model/provider meeting tool-schema/context needs; keep truthful failure invariant and `AGENT_ENABLED=false` default. | ML/platform engineer / release manager | **Yes for enabling conversational Agent**; **No for core non-Agent Profile A**. |
| **Container image digest/requirements gaps** | Postgres tag, MinIO builder bases, embedding Python base/requirements ranges remain not fully digest/lock pinned; embedding profile lacks explicit memory/PID limits. | Reproducibility/supply-chain drift risk; resource risk if embedding enabled. | `CONTAINER_GOVERNANCE.md`, `INFRASTRUCTURE-READINESS-AUDIT.md`, local embedding CPU run. | Operator should pin/verify digests and set resource limits for their rollout. | Pin remaining bases/requirements and add embedding limits in a future hardening PR; monitor advisories. | Maintainers / security reviewer | **No** for v0.1.0 core under accepted risk; document in release notes. |
| **Backup scale/off-host/timers/alert** | Local rehearsal small fixture; timers not installed in disposable session; webhook not delivered; no large-data benchmark. | Production RTO could differ; backup lapse without monitoring/off-host copy. | Backup/restore report; metrics backup age passed; scripts reviewed. | Operator must install timers, configure webhook/off-host storage and periodically restore-test. | Enable timers on real host, configure alert destination/off-host copy, perform scheduled drill. | Operator | **No** with operator duty acknowledged; required before relying on disaster recovery. |
| **Production public TLS/DNS/proxy** | Local self-signed CA proxy tested; no public CA/DNS/proxy deployment. | Misconfiguration could expose app or weaken headers/cookies. | Local Apache TLS headers + secure cookies + browser flows passed; docs specify loopback publish/TLS. | Operator must configure real reverse proxy, firewall, `APP_URL`, HSTS, XFF overwrite, claim bootstrap. | Follow deployment checklist on target host; verify via external TLS scan; keep port 3000 loopback. | Operator | **No** for code; **Yes** for actual public exposure until configured. |

## 4. Dimension verdicts and publication decision

| Dimension | Status |
|---|---|
| **Technical deployment readiness (core Profile A, self-hosted)** | **READY WITH DOCUMENTED LIMITATIONS** — fresh deploy, migrations, TLS auth, core workflows, upload/storage/embedding/Qdrant/retrieval, background worker, restart/outage recovery, upgrade rehearsal and CI image/Compose smoke passed. |
| **Operational acceptance** | **READY WITH DOCUMENTED LIMITATIONS** — backup/restore, monitoring, graceful shutdown, upgrade/recovery and operator runbooks demonstrated; operator duties (TLS/XFF, bootstrap, timers/off-host backups, optional integration setup) remain explicit. |
| **Security acceptance** | **CONDITIONAL PASS WITH DOCUMENTED LIMITATIONS** — no open code P0/P1; 10 owned unexpired container HIGH exceptions and accepted operational risks require explicit release-manager acknowledgment. |
| **External integration readiness** | **READY FOR VALIDATED LOCAL PATHS / CONDITIONAL FOR HOSTED SERVICES** — real local Ollama, BGE-M3, TLS SMTP, public scholarly APIs and fixed external-search command passed; paid/hosted credentials, SearXNG live and Agent capable model remain conditional. |
| **Disaster recovery readiness** | **PASS WITH DOCUMENTED LIMITATIONS** — full encrypted isolated restore including restored app workflow and Hermes homes passed; large-scale/off-host/alerting duties remain. |
| **Actual authorization to publish** | **NOT GRANTED BY THIS MILESTONE** — no tag, public release, registry publish or public deployment created; publication requires separate explicit authorization after accepting conditions. |

## 5. Remaining blockers / conditions before an unconditional release claim

**No unresolved code-level blocking defect remains in tested core Profile A scope after PR #53 fixes.** Before claiming unconditional `PUBLICATION READY` or publishing publicly, the responsible owners must close/acknowledge:

1. Explicit release-manager acceptance of the ten unexpired container HIGH exceptions (`reviewBy 2027-03-31`) and accepted operational risks (`ACC-01`, `ACC-02`).
2. Real-host/production-proxy validation (public TLS, DNS, firewall, XFF overwrite, `/bootstrap` claimed before exposure) and Docker/Compose execution on a Docker-capable host if local parity is required beyond required CI.
3. Live validation with real credentials of each optional integration intended for production (hosted LLM, external embedding API, external SMTP/Resend relay, SearXNG/keyed scholarly provider).
4. Agent conversational validation with a capable tool-calling model/provider; retain `AGENT_ENABLED=false` until then.
5. Manual assistive-technology/physical-touch and WebKit/Safari validation before claiming cross-browser/accessibility certification.
6. Operator setup of scheduled backups, off-host storage, alert webhook and documented restore drill; explicit authorization to create `v0.1.0` tag/release/deployment.

## 6. Final decision

**READY WITH DOCUMENTED LIMITATIONS.** ResearchFlow is technically ready for the supported self-hosted, non-Agent Profile A deployment after operator duties and accepted-risk acknowledgment, and operationally ready for real users within that documented scope; it is not unconditionally certified for publication, hosted-provider/Agent-enabled use, or all browsers/assistive technologies until the conditions above are closed. **No public release was created.**

## 7. Evidence reports (this milestone)

- [`INFRASTRUCTURE-READINESS-AUDIT.md`](./INFRASTRUCTURE-READINESS-AUDIT.md)
- [`CONTAINER-AND-SERVICE-VALIDATION.md`](./CONTAINER-AND-SERVICE-VALIDATION.md)
- [`SECURITY-ACCEPTANCE-REPORT.md`](./SECURITY-ACCEPTANCE-REPORT.md)
- [`EXTERNAL-INTEGRATION-VALIDATION.md`](./EXTERNAL-INTEGRATION-VALIDATION.md)
- [`BACKUP-AND-DISASTER-RECOVERY-REPORT.md`](./BACKUP-AND-DISASTER-RECOVERY-REPORT.md)
- [`BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md`](./BROWSER-AND-ACCESSIBILITY-ACCEPTANCE.md)
- [`DEPLOYMENT-REHEARSAL-REPORT.md`](./DEPLOYMENT-REHEARSAL-REPORT.md)
- `FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md` (this report)
