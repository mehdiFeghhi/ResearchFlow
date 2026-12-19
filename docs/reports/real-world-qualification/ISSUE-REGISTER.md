# ResearchFlow — Real-World Qualification Issue Register

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Scope:** Prioritized findings from real-host staging, multi-researcher concurrency, security/isolation, operational resilience, workflow, AI/Agent, and capacity qualification. No product redesign or speculative feature work was performed. No new application code defect required a code fix in this milestone; no code changes were made.

---

## 1. Open / accepted items (carried or updated with new evidence)

| ID | Priority | Item | New evidence / disposition | Owner / review |
|---|---|---|---|---|
| **RWQ-01** | P2 (release-manager condition) | Ten unexpired Debian HIGH container findings (`ACC-01`). | Fresh Trivy 0.70.0 scan on baseline main image (`50398949947` artifact): policy PASS, **0 CRITICAL / 10 HIGH**, all matching unchanged owned exceptions, 0 blocking, no fixed Debian bookworm release in scan. Validate with release-manager acceptance; keep exceptions visible/unexpired; no suppression/widening. | `release-manager`, review-by 2027-03-31 |
| **RWQ-02** | P2 (release-manager condition) | Accepted operational/security risks (`ACC-02`): `/bootstrap` claim-before-exposure, optional Chromium `--no-sandbox` off by default, single-node in-process rate limits + proxy XFF-overwrite duty, CSRF relies on SameSite=Lax, legacy `/api/settings/*` session-default workspace, Agent host-native prerequisites. | Re-validated in staging: rate limiter resettable by restart and per-process (confirmed), XFF spoofing blocked only when proxy overwrites header; bootstrap first-run still operator duty; no change to accepted design. Requires explicit acknowledgment. | Product/release owner |
| **RWQ-03** | P2 (environment limitation) | No local Docker/Compose runtime on validation host. | Docker absent; Podman rootless unusable (missing conmon/newuidmap). Required CI Deployment smoke (image/SBOM/Trivy/Compose first-use/restart) succeeded on baseline main `50398949947`; local MinIO binary version differs from pinned Compose image. Optionally repeat on Docker-capable host; keep CI gate required. | Release engineer |
| **RWQ-04** | P2 (authorization / infrastructure) | No authorized remote/public staging-production host, public DNS, public CA TLS, firewall change, or off-host backup destination. | Not fabricated; loopback-only isolated staging used. Public TLS/DNS/firewall/reverse-proxy scan, SSL certificate expiry monitoring, off-host encrypted backup and production alert destination require operator setup on the chosen host and explicit authorization. No public deployment created. | Operator / release manager |
| **RWQ-05** | P2 (external credentials) | Hosted/paid LLM, external embedding API, external SMTP/Resend relay, live SearXNG, keyed scholarly provider credentials unavailable. | Local real vLLM Qwen3.5-4B, real BGE-M3, local TLS SMTP, public OpenAlex/Crossref/arXiv search and optional external-search Node service were validated. Crossref health timed out once (`NETWORK`, 16.9 s) while live search succeeded; provider availability varied. Validate each optional production integration live before enablement. | Operator / release manager |
| **RWQ-06** | P2 (operational limitation) | Monitoring gaps: no built-in alerts for disk capacity, TLS certificate expiry, high CPU/memory, queue backlog thresholds, repeated auth failures, or failed migrations. | Healthcheck covers app/MinIO/Qdrant/embedding/worker-unit/log/sandbox; backup failure, stale backup, and health failure alerts delivered to local authenticated webhook; metrics expose background task/DB/backup age/agent gauges. Operators must configure external capacity/cert/resource/queue/auth/migration monitoring. | Operator |
| **RWQ-07** | P2 (coverage limitation) | WebKit/Safari, manual screen-reader (NVDA/VoiceOver), physical touch device, real OS forced-colors not re-verified. | Fresh Chromium browser validation: 65 Playwright tests passed (58 release-critical + 7 PDF specs); Firefox/accessibility limitations remain from prior milestone as documented. Not a beta blocker; required before universal accessibility/cross-browser claims. | QA / accessibility reviewer |
| **RWQ-08** | P2 (operational observation) | Fatal invalid-config startup refuses service but Next process remained alive until timeout in one test. | MinIO-root identity and placeholder `AUTH_SECRET` startup tests logged explicit refusal errors and did not serve normally; Next 16 process did not self-exit before the 20 s timeout. Supervisors should enforce startup timeout/restart policy. Low risk fail-closed behavior; consider improving process exit in a future hardening change. | Maintainers |
| **RWQ-09** | P3 (documentation/test hygiene) | Legacy non-gated `private-pdf-workflow.spec.ts` fails in English locale on ambiguous `Search` button locator after PDF upload/render/citation steps. | Release-critical PDF specs (`preview-pdf`, `pdf-reader-completion`, `pdf-zoom`) 7/7 pass; API/worker/SHA/retrieval pass. This legacy spec is outside the 25-spec CI gate; fix selector/test scope separately (not done here to avoid unrelated test churn). | Maintainers |
| **RWQ-10** | P3 (UI/path limitation) | Legacy paper-chat workspace LLM config expects HTTPS/public provider; local HTTP loopback vLLM was rejected by safe-fetch `disallowed-scheme`. | Provider-connection path explicitly supports local loopback VLLM/OLLAMA for provider discovery/Agent; legacy paper-chat path requires an HTTPS provider. Live paper-chat streaming success not claimed with local HTTP; hosted HTTPS provider credential unavailable. | Operator / product |
| **RWQ-11** | P3 (Agent qualification scope) | Agent enabled qualification used local vLLM Qwen3.5-4B AWQ (16k, language-only, qwen3_coder) on host-native OCI with host limits (cgroup CPU quota not delegated, AppArmor not loaded; Landlock enforced). | 3 live conversational runs succeeded (single tool, empty library, 2-tool multi-step); 15/15 isolation, 7/7 gateway/proxy auth, 51/51 OCI isolation. Model quality/latency varies (first turn ~26 s, warm multi-step ~7 s); larger/hosted tool-calling model not validated. Keep `AGENT_ENABLED=false` default; validate chosen model/provider before enabling for real users. | ML/platform engineer / release manager |
| **RWQ-12** | P3 (capacity scope) | Capacity claims limited to 12 concurrent synthetic users on single 12-CPU/30 GiB host; no >12 concurrent, multi-node HA, long soak, large PDF/library, or real disk-exhaustion tests. | Measured zero errors at 4/8/12 concurrency; CPU BGE-M3 dominant (~5.3 cores avg, 2.34 GB RSS; single query p50 ~108 ms; batch32 ~13–17 embeddings/s). Capacity profiles are estimates; larger deployment requires architecture/load validation. Real disk fill replaced by `ulimit` write-failure simulation. | Operations / release manager |

---

## 2. Updated prior limitation status

| Prior item | Status after this milestone |
|---|---|
| **ACC-03** (Agent failed with local 7B Ollama model; `AGENT_ENABLED=false`) | **Superseded for capable tool-calling models.** Live isolated OCI runs succeeded with local vLLM Qwen3.5-4B AWQ at 16k context (tool call + final answer + multi-step). 7B model-context warning remains; `AGENT_ENABLED=false` default and no production enablement authorization remain. |
| **LIM-01** (no local Docker / native Agent OCI re-run) | Local Docker still unavailable (CI authoritative); **host-native Agent OCI smoke/isolation newly re-run (51/51)** and live Agent turns validated in this milestone. |
| **LIM-02** (live provider boundaries) | **Partially reduced:** real local vLLM LLM streaming/tool/concurrent and real BGE-M3 embedding/queries validated; hosted paid LLM/embedding APIs, external SMTP/Resend, SearXNG live, keyed scholarly providers still not validated. Public TLS/public host still unavailable. |
| **LIM-03** (manual assistive/cross-browser) | Unchanged (WebKit/manual screen-reader/touch/real forced-colors not performed); fresh Chromium 65 tests passed. |
| **LIM-04** (performance scope) | **Reduced:** measured multi-user 12-user mixed load, resource consumption, retrieval/embedding/browser GPU-vs-SwiftShader timings, and capacity profiles; still no >12 concurrency, multi-node, long soak, or dedicated RTX browser FPS claim. |
| **LIM-05** (optional governance/legacy specs) | Unchanged/observed: 0 open CodeQL/Dependabot alerts; legacy spec selector issue recorded as RWQ-09. |
| **LIM-06..LIM-09** (Docker/Podman, WebKit, hosted credentials, production acceptance scope) | Remain explicit limitations/operator duties; see RWQ-03..RWQ-07, RWQ-12. |

---

## 3. New application defects requiring code change

**None identified in tested scope.** The two defects found in the prior production-acceptance milestone (SMTP STARTTLS, Compose external-search command) remain fixed and were exercised indirectly/again as relevant. No code refactoring or feature changes were made in this milestone.

---

## 4. Priority summary

- **P0:** none.
- **P1:** none open in tested core Profile A scope.
- **P2 conditions/limitations:** RWQ-01..RWQ-08 (container exceptions/operational risks, Docker/public-host/credentials/monitoring/coverage/startup-process observation).
- **P3 follow-ups:** RWQ-09..RWQ-12.
- **Overall:** **READY WITH DOCUMENTED LIMITATIONS**; no public release/deployment/tag authorized.
