# ResearchFlow — Final Release Candidate Qualification

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase I
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Previous verdict:** `READY WITH DOCUMENTED LIMITATIONS` (PR #53)
**Final overall verdict:** **READY WITH DOCUMENTED LIMITATIONS**

No `v0.1.0` tag, software GitHub Release, container registry publication, public DNS/firewall change, or public production deployment was created. This report is a qualification decision input, **not** publication authorization.

---

## 1. Executive summary

ResearchFlow was validated in an isolated, non-public staging deployment using the supported self-hosted Profile A topology (Node 24.24.0, Next.js 16.5.3, PostgreSQL 16.14 with 83 migrations, bucket-scoped MinIO, Qdrant v1.20.3, real BGE-M3 embedding service, worker, local TLS proxy, local TLS SMTP) plus a real local vLLM `Qwen3.5-4B-AWQ-4bit` tool-calling model for AI/Agent qualification.

Evidence established:

- Clean deployment, migration/upgrade (80→83), TLS/headers, secure auth/session/password-reset flows, private PDF upload/processing/hybrid retrieval, restart/outage recovery, and full-stack cold restart persistence.
- 12 simultaneous synthetic researchers across 3 workspaces with **zero HTTP errors** across 4,366 mixed-load requests at 4/8/12 concurrency; 51/51 functional security/isolation checks; 51/51 adversarial OCI sandbox checks; 15/15 Agent cross-user isolation; 7/7 Agent gateway/proxy auth checks.
- Encrypted backup (6 artifacts) and isolated restore (DB counts, 29 S3 objects hash-verified, 78 Qdrant points/1024-dim, Hermes hashes, restored app login/PDF SHA/hybrid retrieval 11/11); alert webhook delivery for failed backup, stale backup and dependency health failure; restore/corrupt-backup guards.
- 65 Playwright browser tests passed (58 release-critical API/workflow specs + 7 PDF preview/reader/zoom specs); 11/11 workflow API checks passed.
- Real local LLM provider validation (stream/non-stream/tool/timeout/auth-failure/rate-limit mock/context/concurrent), real BGE-M3 validation and failure recovery, and **successful Agent conversational turns with the capable local tool-calling model**, including a multi-step 2-tool turn. The prior `ACC-03` local-7B limitation is superseded for capable tool-calling models; `AGENT_ENABLED=false` remains the default and production Agent enablement is not authorized by this milestone.

The overall verdict **remains READY WITH DOCUMENTED LIMITATIONS**: new evidence reduces the Agent conversational limitation and strengthens deployment, multi-user, security, resilience and capacity confidence, but accepted container exceptions/operational risks, lack of an authorized public host/public TLS/DNS/firewall validation, unavailable hosted/paid provider credentials/off-host backup/external alerting, local Docker absence, and untested WebKit/manual assistive-device coverage remain explicit conditions. The verdict is **not** automatically upgraded to `PUBLICATION READY`.

---

## 2. Separate qualification decisions

| # | Dimension | Decision | Basis / remaining conditions |
|---|---|---|---|
| 1 | **Technical deployment readiness** | **READY WITH DOCUMENTED LIMITATIONS** | Fresh deploy, 83 migrations, 80→83 upgrade, app/worker, private storage, Qdrant/embedding, TLS/auth, restart/outage recovery, backup/restore, browser/API flows passed. Local Docker unavailable (CI Compose smoke authoritative); host restart simulated. |
| 2 | **Real-host deployment readiness** | **READY FOR ISOLATED SELF-HOSTED STAGING; CONDITIONAL FOR PUBLIC/REMOTE HOST** | Isolated local host staging with production topology passed; no authorized remote/public server was available. Public CA TLS, DNS, firewall, public reverse-proxy scan, `/bootstrap` claim-before-exposure and off-host backups require operator validation on the chosen host. |
| 3 | **Multi-researcher readiness** | **READY WITH DOCUMENTED LIMITATIONS** | 12 synthetic users / 3 workspaces concurrently with 0 errors, correct isolation/roles/job context and outage recovery. Single-node tested scope only; >12 concurrent/HA/multi-node untested. |
| 4 | **Security acceptance** | **PASS WITH DOCUMENTED LIMITATIONS (CONDITIONAL)** | 51/51 functional checks, abuse rate-limit checks, gateway/Agent isolation, fail-closed service auth, no new blocking code defect; fresh Trivy scan 0 CRITICAL / 10 HIGH matching unchanged owned exceptions, 0 blocking; `pnpm audit` clean; 0 open CodeQL/Dependabot alerts. Requires explicit release-manager acceptance of ten unexpired HIGH exceptions (`ACC-01`) and accepted operational risks (`ACC-02`); local Docker inspection unavailable. |
| 5 | **Operational readiness** | **READY WITH DOCUMENTED LIMITATIONS** | Backup/restore/recovery + alert webhook + metrics + audit validated (backup ~3.3 s, restore ~9.2 s small fixture; nominal RPO ≤24h, measured RTO ~9.2 s for fixture). Off-host backup, system-wide timers, production pager/SIEM, disk/certificate/CPU/memory/queue/auth-failure/migration alerts remain operator duties/gaps. |
| 6 | **AI integration readiness** | **READY WITH DOCUMENTED LIMITATIONS** | Real local LLM (vLLM Qwen3.5-4B) streaming/non-streaming/tool/context/timeout/auth/rate-limit/concurrent validated; real BGE-M3 auth/dimensions/throughput/persistence/retrieval/failure recovery validated. Hosted paid LLM/embedding APIs, external SMTP relay/Resend, live SearXNG and keyed scholarly providers unvalidated; legacy paper-chat path requires HTTPS provider and rejected local HTTP loopback upstream. |
| 7 | **Agent readiness** | **CONDITIONALLY QUALIFIED — host-native OCI with capable tool-calling model; NOT production-enabled by default** | Isolated host-native OCI qualification passed live turns (populated/empty/multi-step tool calls), 15/15 isolation, 7/7 gateway/proxy auth, 51/51 OCI isolation; cleaned sandboxes; default `AGENT_ENABLED=false` and Compose non-Agent unchanged. Operator must validate chosen model/provider/context; host limits (cgroup CPU quota not delegated, AppArmor not loaded; Landlock enforced), hosted providers untested, and no public Agent enablement authorized. |
| 8 | **Release candidate qualification** | **READY WITH DOCUMENTED LIMITATIONS** | Core Profile A non-Agent release candidate is technically qualified for self-hosted deployment subject to documented conditions/acknowledgments; unconditional publication/public release is not authorized. |

---

## 3. Release gate verification

| Gate | Result |
|---|---|
| Main branch stability | Baseline `main` `b82c541` clean; required checks on baseline all success (CI run `50398949925`, Deployment smoke `50398949947`, CodeQL `50398949926`; 9/9 contexts). |
| Required CI checks | 9 required contexts defined in `main-protection`; baseline all green; integration of this milestone's docs through reviewed PR and required checks verified in repository history (see final PR/merge evidence). |
| CodeQL | Analyze (javascript-typescript) and Analyze (python) success on baseline run `50398949926`; 0 open code-scanning alerts at audit time. |
| Dependency audit | `pnpm audit --prod --audit-level high` → `No known vulnerabilities found`; 0 open Dependabot alerts. |
| Container vulnerability scan | Fresh Trivy 0.70.0 on baseline main image scan artifact: policy PASS, **0 CRITICAL / 10 HIGH accepted exceptions / 0 blocking**; image ID `sha256:8a6b769a…548a0`; SBOM retained; exceptions unchanged/unexpired; `check_image_vulns.py` tests 6/6 pass. Local Docker absent. |
| Database migrations | Fresh 83 migrations; 80→83 upgrade rehearsal 10 s, 0 failed, drift none, fixture intact; schema drift verified. |
| Browser E2E | 65 freshly executed Playwright tests passed (58 release-critical + 7 PDF preview/reader/zoom); legacy non-gated `private-pdf-workflow.spec.ts` English-locale selector ambiguity noted; Chromium 159 staging + Chrome 159 hardware-accelerated render comparison. Required CI Browser E2E gate remains 25 specs / 115 tests. |
| Security findings | No new blocking code vulnerability; 10 accepted Debian HIGH exceptions + ACC-02 require acknowledgment; 51/51 functional checks; local/public-host scans limited as above. |
| Documentation completeness | README, CHANGELOG, ROADMAP, V0.1.0 release notes, RELEASE_PROCESS, SELF-HOSTED-INSTALLATION, UPGRADING, architecture/deployment docs reviewed; version/runtime/migration/required-check/Agent-default claims match actual state; no `v0.1.0` tag/release exists; new real-world qualification reports added and README status updated with current evidence. Historical reports left intact. |
| Deployment reproducibility | `pnpm install --frozen-lockfile`; Node 24.24.0 tarball SHA-256 verified; production build; pinned model revision; deterministic migrations; CI image build/Compose smoke; local native deploy/restore reproducible. Remaining non-digest-pinned bases noted from prior audit (`ACC-01`/container governance gaps) unchanged. |
| Backup and recovery | Encrypted backup + isolated restore + restored workflow verified; guards verified; off-host/timers remain operator duties. |
| Operational monitoring | Health/metrics/audit/backup age and webhook alerts verified; capacity/CPU/memory/certificate/queue/auth-failure/failed-migration alerts not built in (operator external monitoring). |
| Multi-user isolation | 51/51 security checks + 15/15 Agent isolation + 51/51 OCI isolation + 12-user concurrent isolation checks passed. |
| External integrations | Local vLLM LLM, local BGE-M3, local TLS SMTP, public scholarly search/health validated; hosted paid/external credentials, live SearXNG, keyed providers unavailable. |

---

## 4. Release documentation review

- **README.md / CHANGELOG.md / docs/release/ROADMAP.md / V0.1.0-RELEASE-NOTES.md:** consistently state pre-`v0.1.0`, no tag/release, Node 24 LTS `>=24.15.0` / Docker pinned 24.24.0, Next.js 16.5.3, 83 migrations, 9 required checks, 25 release-critical Playwright specs/115 tests, Agent host-native OCI/disabled by default, Compose non-Agent. A current real-world qualification summary is added to README linking the new reports; historical milestone evidence is preserved without rewriting.
- **docs/deployment/SELF-HOSTED-INSTALLATION.md, PRODUCTION-DEPLOYMENT.md, UPGRADING.md, docs/engineering/RELEASE_PROCESS.md:** reviewed and consistent with supported profiles, Compose loopback exposure, TLS/XFF overwrite duty, `/bootstrap` claim-before-exposure, backup/restore and release gating; no capability not validated by this milestone is claimed.
- **Architecture docs:** topology, security contract, embedding/Qdrant, Agent/OCI docs are consistent with observed behavior (Postgres canonical, Qdrant derived, provider-agnostic LLM proxy, host-native OCI Agent).
- **Historical reports:** preserved; the prior production acceptance `ACC-03` local-7B failure remains historically accurate and is superseded for capable models by this milestone's Phase G report, while `AGENT_ENABLED=false` default remains.

---

## 5. Remaining blockers / conditions before unconditional publication

No unresolved code-level blocking defect was found in tested core Profile A scope. Before unconditional `PUBLICATION READY` or any public release, responsible owners must close or explicitly accept:

1. **Release-manager acceptance of container exceptions and operational risks:** ten unexpired Debian HIGH exceptions (`ACC-01`, owner `release-manager`, review-by 2027-03-31) and accepted risks `ACC-02` (bootstrap claim-before-exposure, optional browser `--no-sandbox` off by default, single-node in-process rate limiting + proxy XFF overwrite, CSRF via SameSite=Lax, legacy settings default workspace, Agent OCI prerequisites). Exceptions were not silently suppressed/widened.
2. **Real authorized host/public exposure validation:** deploy on the chosen host, configure public DNS/TLS (public CA, cert expiry monitoring), firewall, reverse proxy overwrite/XFF and SSE timeouts, claim `/bootstrap` before exposure, run external TLS/header scan, verify Docker/Compose on a Docker-capable host if local parity is required beyond required CI.
3. **Optional production integration credentials:** live-validate each optional integration intended for production (hosted LLM provider via HTTPS, external embedding API, external SMTP/Resend relay, live SearXNG/external-search profile, keyed scholarly providers) including auth failure, rate limit, timeout, delivery, no-secret-leakage checks; legacy paper-chat requires an HTTPS LLM endpoint.
4. **Operational duties:** install backup/health timers, configure off-host encrypted storage with separate passphrase custody, production alert webhook/pager/SIEM, external checks for disk capacity/certificate expiry/high CPU-memory/queue backlog/auth failures/failed migrations, and perform scheduled restore drills.
5. **Agent enablement decision:** keep `AGENT_ENABLED=false` default and Compose non-Agent. Before enabling for real users, validate the chosen capable tool-calling model/provider (context, tool behavior, latency, rate limits) and host OCI posture (cgroup CPU quota/AppArmor where required); public Agent enablement requires explicit authorization.
6. **Manual assistive/cross-browser QA:** WebKit/Safari, manual NVDA/VoiceOver, physical touch device and real OS forced-colors sessions remain unperformed from prior milestone; not claimed as certified.
7. **Explicit publication authorization:** separate release-manager authorization is required to create `v0.1.0` tag, software GitHub Release, public container image publication, public DNS/firewall exposure, or public production deployment. **Not granted by this milestone.**

---

## 6. Required release-manager decisions

| Decision | Recommended disposition |
|---|---|
| Accept ten container HIGH exceptions (`ACC-01`) and operational risks (`ACC-02`) | Required explicitly before unconditional publication; keep owned exceptions visible and unexpired. |
| Approve public deployment host/TLS/DNS/firewall/proxy configuration and `/bootstrap` claim procedure | Required before any public exposure; staging success is not deployment authorization. |
| Approve/validate hosted LLM/embedding/SMTP/SearXNG/keyed-provider integrations intended for production | Only after live validation with real credentials; keep optional integrations disabled until validated. |
| Approve off-host backup/scheduling/monitoring setup | Required before relying on disaster recovery. |
| Decide whether to enable Agent for real users | Not recommended as default; if enabled, require capable model/provider validation and host OCI prerequisites; separate explicit authorization. |
| Authorize `v0.1.0` tag/GitHub Release/container publication/public deployment | **Not authorized here** — requires separate explicit release-manager decision after above conditions. |

---

## 7. Final decision

**Overall verdict: READY WITH DOCUMENTED LIMITATIONS.**

ResearchFlow's current stabilized code (`b82c541` baseline plus documentation-only qualification integration) is technically qualified for the supported self-hosted, non-Agent Profile A deployment and has been validated for small/medium multi-researcher use within tested limits (up to 12 concurrent users on a single 12-CPU/30GiB host, zero errors), with strong security/isolation, restoration, resilience, AI/embedding, and conditional host-native OCI Agent evidence. It is **not** unconditionally certified for public release, public-host exposure, hosted-provider integrations, high availability, or URL/accessibility certification until the remaining explicit conditions and release-manager decisions above are satisfied.

**Public release/deployment scope:** no public deployment, container publication, `v0.1.0` tag or GitHub Release was created. **v0.1.0 is technically qualified with documented limitations for self-hosted non-Agent use; public release is NOT authorized.**

---

## 8. Evidence reports (this milestone)

1. [`DEPLOYMENT-ENVIRONMENT-ASSESSMENT.md`](./DEPLOYMENT-ENVIRONMENT-ASSESSMENT.md)
2. [`REAL-HOST-DEPLOYMENT-REPORT.md`](./REAL-HOST-DEPLOYMENT-REPORT.md)
3. [`MULTI-RESEARCHER-RELIABILITY-REPORT.md`](./MULTI-RESEARCHER-RELIABILITY-REPORT.md)
4. [`SECURITY-AND-ISOLATION-ASSESSMENT.md`](./SECURITY-AND-ISOLATION-ASSESSMENT.md)
5. [`OPERATIONAL-RESILIENCE-REPORT.md`](./OPERATIONAL-RESILIENCE-REPORT.md)
6. [`RESEARCH-WORKFLOW-ACCEPTANCE.md`](./RESEARCH-WORKFLOW-ACCEPTANCE.md)
7. [`AI-AND-AGENT-QUALIFICATION.md`](./AI-AND-AGENT-QUALIFICATION.md)
8. [`PERFORMANCE-AND-CAPACITY-REPORT.md`](./PERFORMANCE-AND-CAPACITY-REPORT.md)
9. `FINAL-RELEASE-CANDIDATE-QUALIFICATION.md` (this report)
10. [`ISSUE-REGISTER.md`](./ISSUE-REGISTER.md) (prioritized register for this milestone)
