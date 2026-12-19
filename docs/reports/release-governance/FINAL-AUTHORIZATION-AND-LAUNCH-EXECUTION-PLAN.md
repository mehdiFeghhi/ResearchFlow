# ResearchFlow v0.1.0 — Final Authorization and Launch Execution Plan

**Date:** 2026-12-19 (UTC)
**Milestone:** Final Authorization & Production Launch Execution Planning
**Verified baseline:** `5f3afe4fc47c5f5dd12c2aae36669196428322ca` (`main`, merge of PR #58)
**Document status:** **PLANNING COMPLETE — NOTHING AUTHORIZED, ACCEPTED, PROVISIONED, TAGGED, PUBLISHED OR DEPLOYED**

> **Authority boundary:** this document is a planning and decision-preparation record produced by a technical agent. It does **not** accept security risks, sign human approvals, authorize publication, provision external infrastructure, enable Agent or optional hosted integrations, or change the **CONDITIONAL GO** decision. No domain, IP address, credential, cloud resource, provider, certificate, firewall rule or deployment detail was invented. All values shown as `<...>` are operator-supplied placeholders. All signature, authorization and acceptance fields are intentionally blank.
>
> **Planning completion does not equal execution.** The repository baseline is verified; the remaining conditions are human authorization, external infrastructure provisioning, operational drills and separate publication/deployment authorization.

---

## 1. Executive Summary

### 1.1 Authoritative state re-verified on `5f3afe4fc47c5f5dd12c2aae36669196428322ca`

The baseline was checked against the current repository and GitHub APIs on 2026-12-19 UTC. Prior reports were read as evidence, not assumed to be current without checking.

| Check | Current verified observation on `5f3afe4...` | Status |
|---|---|---|
| Local/remote `main` | Local `main` = `origin/main` = remote `main` = `5f3afe4fc47c5f5dd12c2aae36669196428322ca`; clean primary worktree; existing `stash@{0}` preserved; PR #58 merged at this commit; no open PRs | **VERIFIED** |
| Required CI checks | All 9 ruleset contexts `completed/success` on `5f3afe4`: CI run [`50521934906`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50521934906), Deployment smoke run [`50521934882`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50521934882), CodeQL run [`50521934816`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50521934816) | **VERIFIED** |
| Ruleset `main-protection` (`29466749`) | Active; required contexts = 9 (Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python)); unchanged | **VERIFIED** |
| Container scan artifact | Deployment smoke run `50521934882` `image-scan` artifact inspected: policy **PASS**, **0 CRITICAL / 10 HIGH**, 10 matching unchanged owned exceptions, **0 blocking**; image ID `sha256:881460d02a7c24fbd430d4f81c65cc1e1235d4062be3e4a9cad0a4d5e830009e` (CI build ID, **not** a published registry digest); `researchflow-app.spdx.json` (4,193,250 bytes), `trivy-image.json`, `image-scan-summary.txt`, `image-id.txt` present | **VERIFIED** |
| Exceptions file and policy tests | `deploy/security/image-scan-exceptions.json` git blob `b8b34f3456f9a635edb487fe5cef52e99ebc69c0`, 10 entries, owner `release-manager`, `reviewBy` `2027-03-31`; `python3 deploy/scripts/test_check_image_vulns.py -v` → 6/6 tests OK | **VERIFIED** |
| Dependency audit and GitHub alerts | `pnpm audit --prod --audit-level high` → `No known vulnerabilities found`; 0 open code-scanning alerts; 0 open Dependabot alerts; 0 open secret-scanning alerts; private vulnerability reporting enabled; secret scanning and push protection enabled; non-provider patterns/validity checks remain disabled (documented limitation) | **VERIFIED** |
| Tags, releases, publication state | Only documentation pre-release/tag `docs-walkthrough-2026-12` exists; **no `v0.1.0` tag**, **no software GitHub Release**, no published container image, no production credentials or external infrastructure change created by previous milestones | **VERIFIED (pre-release state)** |
| Disabled capability defaults | `AGENT_ENABLED=false` (Compose non-Agent), `WEBSITE_BROWSER_RENDERING=off`, `EXTERNAL_SEARCH_ENABLED=false`, embedding profile opt-in/off, Semantic Scholar off by default, hosted/paid providers unconfigured in release defaults | **VERIFIED (repository defaults)** |
| Existing qualification reports | [`docs/reports/final-production-readiness/`](../final-production-readiness/FINAL-V0.1.0-RELEASE-RECOMMENDATION.md) and [`docs/reports/release-governance/`](./RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md) read and preserved; no code, policy, exception, ruleset or workflow change made by this plan | **VERIFIED** |

### 1.2 What this plan resolves

This plan consolidates every remaining condition between the current **CONDITIONAL GO** and any authorized v0.1.0 release or deployment:

- **Human authorization package:** all 10 `ACC-01` HIGH container findings, all 7 `ACC-02` operational/security risks, and separate approval records for `REL-04`/`REL-05`, `REL-06`/`REL-07`, `REL-08`/`REL-09`, and `REL-10`.
- **Infrastructure provisioning sequence:** 15 operator-owned items covering host, DNS, public CA TLS, reverse proxy, firewall, trusted-proxy/XFF, administrative endpoints, bootstrap claim-before-exposure, off-host encrypted backup, key custody, scheduling/retention, restore drills, external monitoring, alerting/escalation and security event monitoring.
- **Release artifact sequence:** exact 12-step sequence from final main verification through tag creation and GitHub Release publication, explicitly separating automated workflow steps from manual human steps and recording the current workflow gaps (SHA-256 manifest and cryptographic provenance/attestation are manual/deferred).
- **Controlled deployment procedure:** five gated stages with rollback triggers, recovery procedures and explicit retention of `AGENT_ENABLED=false` throughout v0.1.0 launch.
- **Responsibility matrix, readiness dashboard, launch checklist, blocking conditions and transition criteria:** every requirement is assigned an owner, status classification and explicit evidence requirement.

### 1.3 Planning outcome vs execution state

| Dimension | Current state |
|---|---|
| Technical qualification of documented Profile A release candidate | **VERIFIED on baseline** (self-hosted, single-node, non-Agent) |
| Human risk acceptance (`ACC-01`, `ACC-02`) | **HUMAN APPROVAL REQUIRED — unsigned** |
| Scope/limitation approvals (`REL-04`–`REL-09`) | **HUMAN APPROVAL REQUIRED — unsigned** |
| Publication/deployment authorization (`REL-10`) | **HUMAN APPROVAL REQUIRED — NOT AUTHORIZED** |
| Public infrastructure (`REL-01`) | **OPERATOR ACTION REQUIRED — NOT PROVISIONED / NOT VERIFIED** |
| Production DR (`REL-02`) and monitoring (`REL-03`) | **OPERATOR ACTION REQUIRED — NOT OPERATIONAL / NOT VERIFIED** |
| Release artifacts (`v0.1.0` tag, GitHub Release, GHCR image) | **NOT CREATED; HUMAN AUTHORIZATION REQUIRED** |
| Public deployment | **NOT AUTHORIZED / NOT DEPLOYED** |
| Agent and optional hosted integrations | **DISABLED / DEFERRED; enablement NOT AUTHORIZED** |
| **Overall decision** | **CONDITIONAL GO remains unchanged; not converted to GO by this document** |

### 1.4 Non-claims

This plan does not claim that public deployment is ready, that any risk has been accepted, that third-party notices/legal review is complete, that production DR or monitoring is operational, that universal accessibility/cross-browser or >12-user/HA capacity is qualified, or that any security policy/finding was suppressed. Historical dated evidence remains historical; the exact final release commit must be re-verified after all final documentation merges.

---

## 2. Outstanding Authorization Decisions

No field below is signed. Recommendations are technical-agent recommendations only. A recommendation, an existing exception entry, or a green CI run is **not** human approval. Signature records must name the authorized human, role, date (UTC), explicit option and conditions. Authoritative approval forms remain [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) §5, [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md) §4/§5, [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md) §5 and [`ACCESSIBILITY-AND-SCALABILITY-SCOPE.md`](./ACCESSIBILITY-AND-SCALABILITY-SCOPE.md) §5.

### 2.1 ACC-01 — explicit acceptance documentation for all 10 HIGH container findings

**Scope:** 10 HIGH package findings representing 6 distinct CVEs, all Debian 12.15 base-OS components with no fixed Debian bookworm package in the current scan (`fix_deferred` or `affected`). None was suppressed, downgraded or misclassified as a false positive. Full technical reasoning is in [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) §3.3.

| # | CVE identifier | Affected component / installed version | Residual risk | Existing mitigation | Recommended acceptance conditions | Required operator controls | Human decision (pending) |
|---|---|---|---|---|---|---|---|
| 1 | `CVE-2026-91094` | `dpkg` `1.21.23` (CWE-22 path traversal in quilt source-package handling; `fix_deferred`) | **Low** — local file modification/deletion only after local code execution or deliberate processing of a malicious Debian source package; no network application path and no root/host escape by itself | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; npm/corepack/pnpm/yarn removed from runtime; no `dpkg`/`apt` invoked by app, worker, migrations or Compose entrypoints; loopback-only app port; 2 GB/512 PID limits | Accept as residual risk with runtime posture retained; rebuild and rescan every release; re-review by `2027-03-31` or when Debian publishes a fixed package; never suppress or broaden policy | Do not invoke `dpkg`/`apt` or process untrusted `.dsc`/source packages in the container; keep image minimal; patch/rebuild when fixed package available; maintain supervisor restart/timeout | `[ ] Accept`  `[ ] Reject` |
| 2 | `CVE-2026-41992` | `gzip` `1.12-1` (CWE-126/global buffer over-read in LZH decompression; `fix_deferred`) | **Low** — requires a process to run system `gzip` on crafted LZW+LZH inputs in one invocation; system gzip is not invoked by app, worker, healthchecks, migrations or backup/restore path (`tar -cf` uncompressed + GPG; Node uses bundled zlib) | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; runtime process path does not invoke system `gzip`; loopback-only app port; minimal runtime image | Accept as residual risk with runtime posture retained; rebuild/rescan every release; re-review by `2027-03-31` or on Debian fix; record that system `gzip` is outside the application path | Do not feed untrusted files to system `gzip` inside the container; do not add workflows requiring system gzip; rebuild when fixed package available | `[ ] Accept`  `[ ] Reject` |
| 3 | `CVE-2026-54369` | `libacl1` `2.3.1-3` (CWE-59 link following in libacl pathname APIs; `fix_deferred`) | **Low** — local ACL manipulation/privilege escalation requires a privileged local consumer of libacl on an attacker-controlled path; app/worker run unprivileged and ship no privileged libacl consumer | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no setuid wrapper shipped; no user-supplied host/path ACL operation exposed; loopback-only app port | Accept as residual risk with non-root/cap-drop posture retained; rebuild/rescan every release; re-review by `2027-03-31` or on Debian fix; host-level libacl usage patched by host operator | Keep container unprivileged with no added capabilities/setuid helpers; do not add host path ACL manipulation; patch/rebuild when fixed package available; patch host packages separately | `[ ] Accept`  `[ ] Reject` |
| 4 | `CVE-2025-69720` | `libncursesw6` `6.4-4` (CWE-121/CWE-120 stack overflow in `infocmp`; `affected`) | **Very low** — requires local execution of vulnerable ncurses/`infocmp` tooling with crafted terminal-description input; no TTY/terminal UI or terminfo processing in server/worker runtime | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no TTY allocation; no interactive shell/terminal feature; no `infocmp` invocation in app/worker/healthcheck/backup path; loopback-only app port | Accept as residual risk (single CVE spanning four ncurses package findings); retain no-TTY/minimal runtime posture; rebuild/rescan on every release; re-review by `2027-03-31` or Debian fix; do not classify as false positive | Do not allocate TTYs or expose terminal/debug shells; do not process untrusted terminfo/terminal-description data; rebuild when fixed ncurses package available | `[ ] Accept`  `[ ] Reject` |
| 5 | `CVE-2025-69720` | `libtinfo6` `6.4-4` (same ncurses advisory; `affected`) | **Very low** — same terminal-tooling class; no interactive terminal or untrusted terminfo input in the service runtime | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no TTY; `infocmp`/terminal tooling not invoked; loopback-only app port | Same acceptance conditions as finding #4; retain no-TTY/minimal runtime posture; rebuild/rescan and re-review by `2027-03-31`/Debian fix | Same operator controls as finding #4; keep terminal tooling out of runtime paths; patch/rebuild when fixed | `[ ] Accept`  `[ ] Reject` |
| 6 | `CVE-2025-69720` | `ncurses-base` `6.4-4` (same ncurses advisory; `affected`) | **Very low** — terminal capability data is a base component not used by the Node/Prisma server path; exploit requires local vulnerable terminal tooling with crafted input | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no TTY/interactive terminal; no terminal-data input processed by app/worker | Same acceptance conditions as finding #4; retain runtime posture; rebuild/rescan and re-review by `2027-03-31`/Debian fix | Same operator controls as finding #4; do not expose terminal sessions or accept untrusted terminfo; patch/rebuild when fixed | `[ ] Accept`  `[ ] Reject` |
| 7 | `CVE-2025-69720` | `ncurses-bin` `6.4-4` (same ncurses advisory; `affected`) | **Very low** — requires invoking vulnerable terminal CLI tools inside the container; the product exposes no terminal tooling | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no TTY; terminal CLI tools not invoked by app/worker; loopback-only app port | Same acceptance conditions as finding #4; retain runtime posture; rebuild/rescan and re-review by `2027-03-31`/Debian fix | Same operator controls as finding #4; do not run untrusted terminal tools in container; patch/rebuild when fixed | `[ ] Accept`  `[ ] Reject` |
| 8 | `CVE-2026-16742` | `libsystemd0` `252.39-1~deb12u2` (CWE-269/CWE-347 `systemd-homed` signature/privilege issue; `fix_deferred`) | **Very low in container** — container does not run systemd or `systemd-homed` as PID 1; no D-Bus/systemd sockets, `pid: host`, privileged mode or host device mounts; host systemd risk remains outside the image | Container is non-systemd and non-privileged; non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no host sockets/devices; Compose non-Agent; loopback-only app port | Accept as residual risk **for the container only**; require host operator to patch host systemd/homed independently; rebuild/rescan on Debian fix; re-review by `2027-03-31` | Host operator patches host systemd/homed separately and records host posture; never mount host D-Bus/systemd sockets or enable privileged/host-PID mode; rebuild when fixed Debian package available | `[ ] Accept`  `[ ] Reject` |
| 9 | `CVE-2026-16742` | `libudev1` `252.39-1~deb12u2` (same systemd advisory; `fix_deferred`) | **Very low in container** — udev/device management is not exercised in the unprivileged container; no host device passthrough or systemd manager; host risk remains operator-owned | Non-systemd/non-privileged container; non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no device mounts or host sockets | Same acceptance conditions as finding #8; container-only residual risk; require independent host systemd/OS patching; rebuild/rescan on Debian fix | Same operator controls as finding #8; no device passthrough/privileged mode; patch host packages separately; rebuild when fixed | `[ ] Accept`  `[ ] Reject` |
| 10 | `CVE-2026-9538` | `perl-base` `5.36.0-7+deb12u4` (CWE-789 excessive allocation in Perl `Archive::Tar`; `fix_deferred`) | **Low** — memory exhaustion/DoS only if a process invokes Perl `Archive::Tar` on an attacker-controlled tar archive; Perl is not invoked by app, worker, upload path, migrations or backup/restore script; container limits bound impact | Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; Perl/Archive::Tar not invoked in runtime or backup path; uploads accept PDFs parsed by Node libraries; `mem_limit: 2g`, `pids_limit: 512`; loopback-only app port | Accept as residual risk with runtime posture/limits retained; rebuild/rescan on every release; re-review by `2027-03-31` or Debian fix; never suppress/downgrade | Do not process untrusted tar archives with Perl or add tar-upload workflows; retain container memory/PID limits; rebuild when fixed Debian package available | `[ ] Accept`  `[ ] Reject` |

**ACC-01 global decision (select one, blank):**
`[ ] Accept all 10 findings as residual risk with conditions`
`[ ] Accept with exceptions (list rejected finding IDs): ______________________`
`[ ] Reject — block v0.1.0 public release until remediation`

**ACC-01 sign-off (blank):** Release manager name/role: __________________ Signature: __________________ Date (UTC): __________
**Security reviewer concurrence (blank):** Name/role: __________________ Signature: __________________ Date (UTC): __________

> **Blocking rule:** ACC-01 acceptance is required before any public-release/publication authorization. If any finding is rejected, public release is **NO-GO** until remediation is available and re-verified. Existing policy exceptions are not human acceptance. Full duplicate approval forms are in [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) §5.1.

### 2.2 ACC-02 — seven operational/security risk decisions (risk vs operational obligation)

Each item separates the **residual risk to be accepted** from the **operator obligation that must be executed and evidenced**. Accepting a risk does not mark its operational obligation complete.

| ID | Type / distinction | Risk / condition | Recommended disposition | Required operator control / evidence | Human decision (pending) |
|---|---|---|---|---|---|
| **ACC-02.1** | **Residual risk + mandatory operational control** | Unauthenticated first-run `/bootstrap` allows the first visitor to create initial platform admin/owner and workspace; no setup-secret gate exists. High if exposed unclaimed. | Accept as operator-controlled risk **only** with mandatory claim-before-exposure procedure; future setup-secret gate deferred. | Deploy with public DNS/firewall/proxy closed; verify local `/api/health`; claim `/bootstrap` locally or via SSH port-forward as intended owner; verify second bootstrap refused; then open public path. If exposed unclaimed: close access, treat owner as compromised, rebuild/rotate. Evidence: commands/timestamps/responses in deployment record (see §4 INF-08 and §6 Stage 1). | `[ ] Accept with operator condition`  `[ ] Reject` |
| **ACC-02.2** | **Risk of optional capability** | Optional website Chromium renderer launches with `--no-sandbox` when enabled (`auto`/`require`); untrusted web content processed unsandboxed. Default is `off`. | Accept default-off; explicitly keep `WEBSITE_BROWSER_RENDERING=off` in v0.1.0; do not enable without host/container isolation and future review. | Verify `WEBSITE_BROWSER_RENDERING=off` in production env and running config; no renderer enablement in v0.1.0; document limitation. Evidence: redacted env/config check. | `[ ] Accept (keep off)`  `[ ] Reject` |
| **ACC-02.3** | **Design risk + mandatory operator control** | In-process single-node auth rate limiting resets on restart and is not shared across replicas; `TRUST_PROXY=true` trusts proxy-provided first `X-Forwarded-For`. Spoofed XFF can bypass limits if proxy does not overwrite it. | Accept single-node limitation; require overwriting reverse proxy and edge rate limiting; shared/distributed limiter deferred. | Reverse proxy must **overwrite** client-supplied `X-Forwarded-For`/`X-Real-IP`; set `TRUST_PROXY=true` only behind that proxy and `false` otherwise; configure edge per-IP/route limits; test rotating spoofed XFF against auth rate-limit bucket. Evidence: proxy config (redacted) + spoof test output (see §4 INF-06). | `[ ] Accept with operator condition`  `[ ] Reject` |
| **ACC-02.4** | **Residual design risk + obligation** | CSRF posture relies on `SameSite=Lax` cookies + origin/JSON checks, not per-request CSRF tokens; same-site sibling-subdomain risk remains. | Accept documented design for v0.1.0; require dedicated origin/hostname not shared with untrusted sibling applications; token-based CSRF deferred. | Deploy on dedicated hostname/origin (`<public-hostname>`) with no untrusted sibling apps; do not weaken cookie attributes; record origin choice. Evidence: DNS/hostname ownership and deployment record (see INF-02/INF-04). | `[ ] Accept with dedicated-origin condition`  `[ ] Reject` |
| **ACC-02.5** | **Residual compatibility risk** | Legacy `/api/settings/*` routes resolve the session-default workspace rather than workspace-scoped `/api/w/[id]/*`; low same-user ambiguity, no cross-tenant access found. | Accept low-risk legacy compatibility behavior; prefer workspace-scoped APIs; migration of legacy routes deferred. | Avoid shared untrusted accounts; use workspace-scoped APIs where available; document limitation in operator/user guidance. Evidence: accepted limitation reference in release record. | `[ ] Accept`  `[ ] Reject` |
| **ACC-02.6** | **Operational obligation carrying residual data-loss risk** | Backup/restore tooling is verified on a tiny fixture, but off-host destination, separated passphrase/KEK custody, installed timers, retention/RPO/RTO, capacity monitoring and scheduled restore drills are not provisioned in production. Data loss risk if backups remain only on the app host or keys are lost/co-located. | Accept as operator prerequisite **only** after completing DR plan items before relying on production DR and before public deployment criteria are met. | Provision off-host encrypted destination; separate passphrase/KEK custody; install/monitor backup timers; approve retention/RPO/RTO; perform and record restore drill from off-host copy with restored-app smoke; monitor capacity; test failure/staleness alerts. Evidence: §4 INF-09–INF-12. | `[ ] Accept (operator prerequisite)`  `[ ] Reject` |
| **ACC-02.7** | **Conditional capability risk + exclusion decision** | Agent requires host-native OCI prerequisites (crun, user namespaces, Landlock/seccomp, cgroup/systemd user scopes, pinned Agent image/rootfs), a capable tool-calling model and provider-specific validation; host limits differ; hosted/larger models unvalidated. | Approve keeping Agent disabled (`AGENT_ENABLED=false`) and excluded from v0.1.0; any future enablement requires separate qualification plan and explicit authorization. | Verify `AGENT_ENABLED=false`, Compose non-Agent, Agent routes return 404 `AGENT_DISABLED`; do not configure Agent/LLM proxy/Tool Gateway/host OCI sandbox for v0.1.0; record evidence in deployment smoke. | `[ ] Approve keep disabled`  `[ ] Reject (request future qualification)` |

**ACC-02 global sign-off (blank):** Release manager name/role: __________________ Signature: __________________ Date (UTC): __________
**Operator acknowledgment (for operator-dependent items, blank):** Name/role: __________________ Signature: __________________ Date (UTC): __________

### 2.3 Additional approval records (all pending, all blank)

#### REL-04 / REL-05 — optional integrations and Agent restrictions

| Decision | Recommended scope | Evidence / restriction | Human decision |
|---|---|---|---|
| **REL-04: Release profile optional integrations** | Release v0.1.0 with **no hosted/paid integrations enabled** by default: hosted/paid LLM APIs, external embedding APIs, Resend/external SMTP relay (until operator configures/test production email), live SearXNG/external search, Docling sidecar, Semantic Scholar/keyed scholarly providers, and website Chromium renderer remain off/unconfigured. Local validated alternatives (local vLLM/Ollama, local BGE-M3 profile, public OpenAlex/Crossref/arXiv, local TLS SMTP verification) are documented scope. | [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md) §2–§4; [`V0.1.0-RELEASE-MANIFEST.md`](./V0.1.0-RELEASE-MANIFEST.md) §4.2. Any per-integration enablement requires real-credential live validation (auth failure, rate limit/timeout, delivery, secret non-leakage), operator acceptance and a separate records update. | `[ ] Approve default-off scope`  `[ ] Reject` |
| **REL-04: Public deployment email** | Require operator-configured, tested production email delivery (`EMAIL_PROVIDER=smtp` with TLS/STARTTLS or `resend`) before public exposure; `file` outbox is non-production only. | Public deployment checklist §2; Stage 1–4 smoke requires signup verification/password reset delivery test. | `[ ] Approved as public-deployment condition`  `[ ] Rejected` |
| **REL-05: Agent in v0.1.0** | Keep `AGENT_ENABLED=false` and Compose explicitly non-Agent; exclude Agent from v0.1.0 release profile and deployment. Agent routes must return 404 `AGENT_DISABLED`; no Agent credentials, host OCI runtime, Tool Gateway or LLM Proxy exposed. | [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md) §3.8, §6; prior host-native OCI evidence remains dated/conditional only. | `[ ] Approve keep disabled`  `[ ] Reject / request separate qualification` |
| **REL-05: Future Agent enablement** | **Not authorized** by v0.1.0. Requires executing the separate future qualification plan (entry gates, pinned artifacts, model/provider validation, security/isolation tests, operations/monitoring/backup/capacity validation, documentation and separate human authorization). | Governance doc §6; current status **DEFERRED / NOT AUTHORIZED**. | `[ ] Acknowledge not authorized` |

**Sign-off (blank):** Release manager: __________________ Security reviewer: __________________ Engineering reviewer: __________________ Date (UTC): __________

#### REL-06 / REL-07 — accessibility and scalability limitations

| Decision | Documented scope / limitation | Recommended disposition | Human decision |
|---|---|---|---|
| **REL-06: Accessibility/browser scope** | Verified dated automated/emulated coverage: Chromium 159 + Firefox 151 production-build flows, 0 axe violations on six representative pages, keyboard/focus, RTL Persian, responsive/touch emulation, reduced motion, forced-colors emulation; CI Browser E2E green on baseline. **Not verified:** WebKit/Safari, manual screen-reader (NVDA/JAWS/VoiceOver/Orca), physical touch devices, real OS forced-colors/high-contrast, manual contrast/zoom/reflow audit, exhaustive pages/locales/themes. No universal certification or WCAG conformance claim. | Accept documented limitation for self-hosted v0.1.0 within tested scope; perform manual/WebKit validation before any universal accessibility/cross-browser claim. | `[ ] Accepted as documented limitation`  `[ ] Require additional validation before release` |
| **REL-07: Scalability/capacity scope** | Verified dated single-node staging: up to 12 concurrent synthetic users / 3 workspaces / 20 s levels on 12-logical-CPU/30 GiB host, 4,366 requests, 0 HTTP errors; CPU BGE-M3 embedding bottleneck; planning estimates (core ~4 vCPU/8 GB/40 GB; medium ~12–16 vCPU/16–32 GB/100 GB) are not guarantees. **Not verified:** >12 concurrent users, HA/multi-node/failover, multi-hour soak, large PDF/library, disk-exhaustion, production-scale restore, multi-worker/GPU scaling. | Accept tested small/medium single-node scope with documented limitations; re-test/qualify before larger or HA commitments. | `[ ] Accepted as documented limitation`  `[ ] Require additional capacity validation` |

**Sign-off (blank):** Release manager: __________________ Security/engineering reviewer: __________________ Date (UTC): __________

#### REL-08 / REL-09 — remaining limitations and deferred hygiene

| Decision | Documented limitation / gap | Recommended disposition | Human decision |
|---|---|---|---|
| **REL-08: Local Docker parity / container hardening / supervision** | Local Docker daemon unavailable on validation host (CI Deployment smoke authoritative); rebuilt image IDs can differ due runtime `apt-get upgrade` while finding set matches; some non-app service bases/requirements tag/range-pinned; app/worker writable rootfs; embedding profile lacks explicit memory/PID ceilings; invalid-config Next.js process can linger until supervisor terminates; no byte-identical reproducibility, checksum automation or cryptographic build attestation. | Accept documented limitations; use CI required gates as authoritative; operator configures supervisor restart/startup timeout; optional hardening/reproducibility/attestation improvements deferred to future work. | `[ ] Accepted`  `[ ] Require remediation before release` |
| **REL-09: Legacy hygiene / optional governance** | Non-gated legacy `private-pdf-workflow.spec.ts` selector ambiguity; legacy paper-chat HTTPS-provider requirement; legacy `/api/settings/*`; secret-scanning non-provider patterns/validity checks and `dependabot.yml` disabled; release workflow lacks automated SHA-256 checksum manifest and provenance attestation. | Accept as deferred/optional; do not present legacy paths as fully qualified; track future maintenance; require explicit human/legal review of third-party notices before public distribution. | `[ ] Accepted / deferred`  `[ ] Require remediation` |
| **REL-09: Third-party notices / legal review** | No standalone `THIRD-PARTY-NOTICES`/`NOTICE` file exists; `README.md` acknowledgements + SPDX SBOM retained; `LICENSE` is AGPL-3.0. | **Pending human/legal review** before public distribution: assemble notices from SBOM/lockfile or record explicit human acceptance; any new file requires docs PR and 9 checks. | `[ ] Approved (notices reference): __________`  `[ ] Rejected / require assembly` |

**Sign-off (blank):** Release manager: __________________ Engineering reviewer: __________________ Date (UTC): __________

#### REL-10 — publication and deployment authorization (separate options)

No box is pre-checked. A signature authorizes only the separately selected action(s). Tag/GitHub Release/GHCR publication does **not** authorize DNS/TLS/firewall changes or public deployment; public deployment remains a separate action requiring `REL-01`/`REL-02`/`REL-03` evidence and operator sign-off.

- [ ] Authorized to create annotated Git tag `v0.1.0` on exact release commit `__________________________________`.
- [ ] Authorized to run `.github/workflows/release.yml` with `version=0.1.0`, `notes_file=docs/release/V0.1.0-RELEASE-NOTES.md`, `publish=true` and publish `ghcr.io/mehdifeghhi/researchflow-app:0.1.0` plus immutable `@sha256:<digest>` and GitHub Release `v0.1.0` with SBOM/scan/summary/image-ID/digest assets.
- [ ] Authorized to change public DNS/TLS/firewall and deploy publicly on host/domain: ______________________ (requires REL-01/REL-02/REL-03 completed/evidenced and operator sign-off).
- [ ] Authorized to create production credentials/secrets as specified in operator record: ______________________ (if separate from deployment authorization).
- [ ] **NOT AUTHORIZED — remain pre-publication / no public deployment** (current state).

**Conditions/restrictions:** __________________________________________________________________
**Release manager / project owner name/role:** __________________ **Signature:** __________________ **Date (UTC):** __________
**Security reviewer (ACC-01/ACC-02 concurrence):** __________________ **Date (UTC):** __________
**Engineering reviewer (technical gates):** __________________ **Date (UTC):** __________
**Operator (REL-01/02/03/public deployment):** __________________ **Date (UTC):** __________

---

## 3. Security Acceptance Matrix

Status terms used below are the task-standard classifications: **VERIFIED**, **IMPLEMENTED**, **OPERATOR ACTION REQUIRED**, **HUMAN APPROVAL REQUIRED**, **NOT VERIFIED**, **DEFERRED**. Technical reassessment is not human acceptance.

| ID / item | Technical observation on baseline | Human disposition required | Current classification | Required evidence to close |
|---|---|---|---|---|
| ACC-01 — `CVE-2026-91094` `dpkg` | Valid HIGH; no fixed bookworm package; low practical exploitability; not reachable from network app path | Release manager accept/reject with conditions | **HUMAN APPROVAL REQUIRED** | Signed §2.1/per-finding decision in register §5.1; retained non-root/cap-drop posture; rescan artifact on release commit |
| ACC-01 — `CVE-2026-41992` `gzip` | Valid HIGH; `fix_deferred`; system gzip not invoked by app/worker/backup | Release manager accept/reject | **HUMAN APPROVAL REQUIRED** | Signed decision; rescan artifact; declaration no untrusted system-gzip use |
| ACC-01 — `CVE-2026-54369` `libacl1` | Valid HIGH; `fix_deferred`; no privileged libacl consumer in product | Release manager accept/reject | **HUMAN APPROVAL REQUIRED** | Signed decision; host patching evidence; rescan artifact |
| ACC-01 — `CVE-2025-69720` `libncursesw6`/`libtinfo6`/`ncurses-base`/`ncurses-bin` (4 findings) | Valid HIGH; `affected`; `infocmp`/terminal tooling not invoked; no TTY in service runtime | Release manager accept/reject (4 per-finding rows) | **HUMAN APPROVAL REQUIRED** | Signed per-finding decisions; no-TTY/runtime posture evidence; rescan artifact |
| ACC-01 — `CVE-2026-16742` `libsystemd0`/`libudev1` (2 findings) | Valid HIGH; `fix_deferred`; container non-systemd; host systemd outside image | Release manager accept/reject; host operator patch commitment | **HUMAN APPROVAL REQUIRED** | Signed decisions; host systemd/OS patch record; container static/runtime posture evidence |
| ACC-01 — `CVE-2026-9538` `perl-base` | Valid HIGH; `fix_deferred`; Perl/Archive::Tar not invoked by product path | Release manager accept/reject | **HUMAN APPROVAL REQUIRED** | Signed decision; container limits evidence; rescan artifact |
| ACC-01 policy/integrity | Current scan PASS; 0 CRITICAL / 10 HIGH matching unchanged exceptions; 0 blocking; 6/6 policy tests; exceptions blob unchanged | None under policy, but human acceptance still required above | **VERIFIED** | Re-run policy gate on exact final release commit; record artifact and exception blob |
| ACC-02.1 bootstrap claim-before-exposure | No setup-secret gate; claim procedure documented; staging verified second bootstrap refused | Release manager + operator approval; operator execution | **HUMAN APPROVAL REQUIRED** + **OPERATOR ACTION REQUIRED** | Signed decision + claim-before-exposure evidence on authorized host |
| ACC-02.2 renderer `--no-sandbox` | Default `off`; optional enablement unsandboxed | Release manager approval to keep off | **HUMAN APPROVAL REQUIRED** (default verified) | Signed keep-off decision; env/runtime evidence |
| ACC-02.3 rate limits + XFF trust | Single-node in-process limits; proxy overwrite duty | Release manager + operator approval | **HUMAN APPROVAL REQUIRED** + **OPERATOR ACTION REQUIRED** | Signed decision; proxy overwrite config + spoof test on authorized host |
| ACC-02.4 CSRF `SameSite=Lax` | Cookies HttpOnly/Secure/Lax; origin/JSON checks; no per-request CSRF token | Release manager approval with dedicated-origin condition | **HUMAN APPROVAL REQUIRED** | Signed decision; dedicated hostname/origin record |
| ACC-02.5 legacy settings semantics | Session-default workspace on legacy routes; no cross-tenant issue found | Release manager approval | **HUMAN APPROVAL REQUIRED** | Signed decision |
| ACC-02.6 backup/DR operator discipline | Tooling verified on fixture; off-host/key custody/schedule/drills not operational | Release manager + operator approval | **HUMAN APPROVAL REQUIRED** + **OPERATOR ACTION REQUIRED** | Signed decision; INF-09–INF-12 evidence |
| ACC-02.7 Agent prerequisites | Agent disabled default; host OCI requirements/model capability not production authorized | Release manager approval to keep disabled | **HUMAN APPROVAL REQUIRED** (disabled default verified) | Signed keep-disabled decision; `AGENT_DISABLED` smoke evidence |
| REL-04 optional/hosted integrations | Defaults off/unconfigured; some local alternatives validated; hosted/paid APIs/relay/SearXNG/keyed providers not live-validated | Release manager approval of default-off scope; per-integration future validation | **HUMAN APPROVAL REQUIRED** (defaults verified) | Signed §2.3 decision; defaults verified in production env; any future enablement live-validation record |
| REL-05 Agent release profile | Excluded/disabled; future qualification plan documented; production enablement not authorized | Release manager approval to exclude/keep disabled | **HUMAN APPROVAL REQUIRED** / future enablement **DEFERRED** | Signed decisions; non-Agent Compose/env verification; 404 `AGENT_DISABLED` evidence |
| REL-06 accessibility scope | Chromium/Firefox automated/emulated verified dated; WebKit/manual AT/touch/forced-colors not verified | Release manager/human acceptance of limitation | **HUMAN APPROVAL REQUIRED**; unverified areas **NOT VERIFIED** | Signed scope decision; manual validation plan if required |
| REL-07 capacity scope | Up to 12 concurrent users/single node verified dated; >12/HA/soak/large-data not verified | Release manager/human acceptance of limitation | **HUMAN APPROVAL REQUIRED**; expansion scope **NOT VERIFIED** | Signed scope decision; capacity validation if required |
| REL-08 parity/hardening/supervision | Local Docker unavailable (CI authoritative); image IDs vary; some bases not digest-pinned; startup timeout required; no attestation/checksum automation | Human acceptance of documented limitations | **HUMAN APPROVAL REQUIRED**; hardening/attestation **DEFERRED** | Signed acceptance; CI gate evidence on final commit; operator supervisor config; optional future hardening |
| REL-09 legacy hygiene | Non-gated legacy spec selector ambiguity; legacy routes/HTTPS provider requirement; optional governance features disabled | Human acceptance/deferral | **DEFERRED** / **HUMAN APPROVAL REQUIRED** for notices | Signed decision; documented legacy limitations; legal/third-party notices disposition |
| Third-party notices / license | AGPL-3.0 `LICENSE` matches OCI label; no standalone notices file; SBOM retained | Human/legal review before public distribution | **HUMAN APPROVAL REQUIRED** | Notices file or explicit legal approval reference; SPDX SBOM; license check |
| Public host/DNS/TLS/firewall/proxy validation | No public infrastructure or external validation exists; local-CA rehearsal only | Operator execution; release manager authorization | **OPERATOR ACTION REQUIRED** / **NOT VERIFIED** | INF-01–INF-08 and external validation evidence on authorized host |
| Production DR / backup / key custody | Tooling verified on loopback fixture; off-host destination/key custody/timers/drills absent | Operator execution; release manager approval | **OPERATOR ACTION REQUIRED** / **NOT VERIFIED** | INF-09–INF-12 evidence and restore-report/smoke |
| External monitoring/alerting/SIEM | Health/metrics/webhook locally verified; external probes/pager/SIEM/capacity/cert alerts absent | Operator execution; release manager threshold approval | **IMPLEMENTED** (app-side verified) + **OPERATOR ACTION REQUIRED** + **NOT VERIFIED** (external) | INF-13–INF-15 evidence, alert tests and approval record |
| Publication/tag/GitHub Release/GHCR | Nothing created; release workflow manual `workflow_dispatch` with default `publish=false`; 9-check gate required | Separate explicit human authorization | **HUMAN APPROVAL REQUIRED** | Signed REL-10; final commit/tag/workflow run artifacts/checksums/provenance |

**Matrix rule:** any new CRITICAL or unexcepted HIGH finding, any policy/exception weakening, any secret exposure, any failed required check, or any unverified public-exposure claim changes the relevant row to blocking until reviewed and resolved or explicitly accepted under a recorded human decision.

---

## 4. Infrastructure Provisioning Sequence

All items are operator-owned and **not provisioned** in the current environment. Placeholders are operator-supplied; no domain, IP, credential, account, provider or resource is assumed. The sequence is dependency-ordered; items may be executed in parallel only where dependencies permit. Infrastructure provisioning and DNS/TLS/firewall changes require prior REL-10 authorization for the specific host/domain changes.

### INF-01 — Production host requirements

- **Required action:** Provision an authorized Linux x86_64 host (`<authorized-host>`), patched and NTP-synchronized, with supported Docker Engine 24+ and Compose v2 (or documented alternative native systemd path); review capacity against the tested small/medium single-node scope and planning estimates; enable default-deny host firewall; install container/supervisor restart policy with startup timeout; ensure disk/inode/log rotation/capacity monitoring; no untrusted sibling workloads.
- **Responsible role:** Infrastructure Operator (capacity review with Release Manager; host authorization by Project Owner/Release Manager).
- **Dependencies:** Signed REL-10 authorization for target host/infrastructure; named operator/incident contacts; ACC-02/REL-08 acceptance as applicable.
- **Required evidence:** `uname -a`; `timedatectl`/chrony status; `docker version`; `docker compose version`; capacity/host sizing record; supervisor restart/startup-timeout config; disk/inode/log-rotation configuration; host firewall baseline; no-secret host inventory.
- **Acceptance criteria:** Host meets supported OS/runtime requirements; clock synchronized; capacity approved against documented scope (4 vCPU/8 GB/40 GB is only a planning estimate; BGE-M3 needs more CPU/RAM or GPU/remote embedding); supervisor timeout/restart policy configured; no untrusted sibling workloads; monitoring hooks defined.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public deployment (REL-01); does not block artifact preparation.

### INF-02 — DNS and domain configuration

- **Required action:** Choose an operator-owned dedicated public hostname `<public-hostname>` (not a sibling/untrusted shared origin; ACC-02.4); publish A and/or AAAA record(s) pointing to authorized public ingress `<public-ingress-ip>`; verify resolution from external networks; secure DNS provider account (MFA/least privilege); configure CAA only if CA requires; record TTL/renewal handling. Do not create records until authorized.
- **Responsible role:** Infrastructure Operator (Release Manager authorization).
- **Dependencies:** INF-01 authorized host/ingress; signed REL-10 authorization for DNS changes; INF-04 proxy ingress plan.
- **Required evidence:** Authorized hostname/ingress change record; external `dig +short A <public-hostname>` / `dig +short AAAA <public-hostname>` outputs with timestamp and network location; DNS account security confirmation; CAA record decision.
- **Acceptance criteria:** External resolution matches authorized ingress; only intended records exist; dedicated origin confirmed; DNS change evidenced and reversible; no wildcard unless explicitly approved.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure; requires explicit authorization before changing DNS.

### INF-03 — Public CA TLS

- **Required action:** Issue a publicly trusted certificate for `<public-hostname>` from `<public-ca/acme-client>` (ACME HTTP-01/TLS-ALPN-01/DNS-01 or operator-chosen CA); configure automated renewal and reload; enforce TLS 1.2/1.3 (prefer 1.3), strong cipher suites, no SSLv3/TLS 1.0/1.1; enable HSTS `max-age=31536000; includeSubDomains`; protect private keys (0600/secret store) and record rotation; configure external expiry/renewal monitoring and alerts (recommended 30/14/7-day thresholds); verify externally with `openssl s_client -connect <public-hostname>:443 -servername <public-hostname>` and an external TLS scan.
- **Responsible role:** Infrastructure Operator (Security Reviewer verifies scan evidence).
- **Dependencies:** INF-02 DNS; INF-04 reverse proxy; authorized public ingress; TLS change authorization under REL-10.
- **Required evidence:** Certificate chain/issuer/expiry/protocol output; renewal configuration/status; key permission/custody/rotation record; external TLS scan report; alert configuration/test; timestamp/network location.
- **Acceptance criteria:** Valid publicly trusted chain for `<public-hostname>`; auto-renewal verified; TLS 1.2/1.3 only with strong ciphers; HSTS/headers observed externally; expiry/renewal alerts configured; local/self-signed CA is **not** accepted for public deployment.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure.

### INF-04 — Reverse proxy

- **Required action:** Provision operator-selected `<reverse-proxy>` that terminates public TLS and forwards to `127.0.0.1:3000` with correct public `Host` and `X-Forwarded-Proto: https`; do not expose port 3000 directly; set request body limit compatible with `MAX_PDF_UPLOAD_MB` (default 50 MB; staging used 60 MB); configure bounded client timeouts/header limits; disable permissive CORS and authenticated-response caching; preserve application CSP/security headers (`nonce` + `strict-dynamic`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS); redirect HTTP→HTTPS (or keep HTTP closed if no redirect/ACME need); restrict metric/cron/admin paths where appropriate; ensure no request smuggling/ambiguous forwarding headers.
- **Responsible role:** Infrastructure Operator (Configuration reviewed by Release Manager/Engineering Reviewer).
- **Dependencies:** INF-02, INF-03; deployed stack from Stage 1 (INF-08); REL-10 authorization for proxy/TLS changes.
- **Required evidence:** Redacted proxy configuration; local config validation output; external `curl -fsS -D - https://<public-hostname>/api/health`; `curl -sI https://<public-hostname>/` header output; HTTP redirect response; TLS scan; body-limit test; proof port 3000 is not externally reachable.
- **Acceptance criteria:** TLS terminates at proxy; app remains loopback-bound; headers/redirect/body limits verified externally; no authenticated response caching/CORS weakening; no direct app exposure; proxy restart/config persistence documented.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure.

### INF-05 — Firewall configuration

- **Required action:** Configure default-deny inbound firewall; allow only required public TCP 443 (and TCP 80 only if needed for ACME HTTP-01/redirect, otherwise keep closed); restrict SSH/administration to trusted management/VPN sources; explicitly deny public access to app 3000, PostgreSQL 5432, MinIO 9000/9001, Qdrant 6333/6334/6335, embedding 8001, external-search/SearXNG 8080/8090, SMTP/internal ports (e.g., 22525) and metrics; keep Compose internal networks unexposed; configure required outbound egress (HTTPS 443/DNS 53/NTP 123/ACME/email/off-host backup/monitoring) with allowlisting where practical; test from an external network for both IPv4/IPv6.
- **Responsible role:** Infrastructure Operator.
- **Dependencies:** INF-01, INF-04; REL-10 authorization for firewall changes; Stage 2 external validation window.
- **Required evidence:** Firewall ruleset export/screenshot (redacted); external port probe results (`nc -vz`/nmap targeted scan for 3000/5432/9000/9001/6333/6334/6335/8001/8080/8090/22525 etc.) with commands, timestamps, source network; egress allowlist record.
- **Acceptance criteria:** Only intended public ports (443, optional 80) reachable from external networks; all internal service ports refused/filtered; admin access restricted; required egress works; IPv4/IPv6 covered if used; evidence recorded.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure.

### INF-06 — Trusted proxy configuration

- **Required action:** Configure reverse proxy to **overwrite** any client-supplied `X-Forwarded-For`/`X-Real-IP` (never append/trust untrusted values); set `TRUST_PROXY=true` only behind this overwriting proxy (`false` otherwise); set `APP_URL=https://<public-hostname>`, `RESEARCHFLOW_DEPLOYMENT_MODE=production`, `SESSION_COOKIE_SECURE=true`; verify app security headers and cookie attributes; test rotating spoofed XFF headers against auth/login/reset rate-limit buckets and record that the bucket is keyed by real client IP.
- **Responsible role:** Infrastructure Operator (release engineer verifies application env/proxy behavior).
- **Dependencies:** INF-04; production env/secrets provisioning (Stage 1); INF-07 admin protections as applicable.
- **Required evidence:** Redacted proxy XFF overwrite config; verified env/config (no secrets); spoofed-XFF test transcript/result; cookie attribute and header output; proxy/app restart persistence check.
- **Acceptance criteria:** Spoofed XFF has no effect on rate-limit key; `TRUST_PROXY` only enabled behind the trusted proxy; correct public origin/cookie security; headers preserved; test evidence recorded.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure and satisfies ACC-02.3 operator condition.

### INF-07 — Administrative endpoint protection

- **Required action:** Protect/restrict administrative and operational endpoints: `/api/metrics` requires bearer `METRICS_TOKEN` (≥16 chars, constant-time compare; 404 if unset/short) and should be restricted to trusted monitoring network/path; `/api/cron/*` requires `CRON_SECRET` (≥16 chars non-placeholder; 404 if unset); `/api/admin/*` requires authenticated platform-admin role (non-admin 403) and should optionally be restricted at proxy to trusted admin network; `/api/health` may be public read-only for external uptime and must contain no secrets; Agent/Tool Gateway/LLM Proxy/internal endpoints must remain disabled/not exposed; never cache these paths; do not add permissive CORS.
- **Responsible role:** Infrastructure Operator (Security Reviewer verifies boundary tests).
- **Dependencies:** INF-04, INF-06; production secrets/tokens configured; Agent disabled.
- **Required evidence:** Redacted proxy ACL/route config; external tests for `/api/metrics` unauthenticated/cookie-only (404) and bearer-authorized (200), `/api/cron/*` without secret (404), `/api/admin/*` as non-admin (403)/admin (200), `/api/health` (200 no secrets), Agent route (404 `AGENT_DISABLED`); token configured in env not logs.
- **Acceptance criteria:** Endpoints return designed 404/401/403/200 responses; no token/secret leakage; admin/metrics/cron only reachable by authorized identities/networks; Agent/internal services not exposed.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks public exposure.

### INF-08 — Bootstrap ownership claim (mandatory claim-before-exposure)

- **Required action:** Deploy with public DNS/firewall/proxy **closed** and no public path to the unclaimed instance; verify local `/api/health` 200; reach app locally or via SSH port-forward (`ssh -L <local-port>:127.0.0.1:3000 <authorized-host>`) and complete `/bootstrap` as the intended owner with a strong unique password; confirm second `/bootstrap` attempt cannot create another owner/workspace; sign in, verify Workspace/owner membership, verify email/invitation path, upload/extract/retrieve a test PDF; only then proceed to open restricted/public path. If accidentally exposed unclaimed, close access immediately and treat owner as attacker-controlled; rebuild/rotate secrets and credentials before re-exposure.
- **Responsible role:** Infrastructure Operator (Release Manager verifies closure evidence).
- **Dependencies:** INF-01, INF-04, INF-05 closed public path; production env/secrets provisioned; Stage 1 private validation.
- **Required evidence:** Timestamped deployment/config proof public path closed during claim; `/api/health` output; `/bootstrap` claim transcript; second-bootstrap refusal response; owner sign-in/workspace/PDF smoke evidence; incident note if exposed unclaimed (with rotation/rebuild evidence).
- **Acceptance criteria:** Owner claimed before any public exposure; second owner creation refused; core smoke passed; evidence recorded with timestamp; no unclaimed instance ever publicly reachable.
- **Blocking status:** **OPERATOR ACTION REQUIRED** (satisfies ACC-02.1 mandatory control) — blocks public exposure.

### INF-09 — Off-host encrypted backup

- **Required action:** Provision off-host encrypted backup destination `<off-host-backup-destination>` separated from the application host by failure domain (separate host/account/region/or equivalent, operator-selected; no provider assumed); transmit only already GPG-encrypted timestamped backup directories (`<timestamp>/*.gpg` + `manifest.json`) over encrypted/authenticated transport; use dedicated least-privilege write/read credentials (separate from app, MinIO root, SSH root, production admin); enable immutability/object-lock/versioning where available and prevent silent overwrite; verify manifest SHA-256 and decryptability of at least one test artifact in temp location leaving no plaintext; monitor capacity/growth; document destination owner, credential rotation, retention and tested restore path. Never store passphrase/KEK inside backup destination or same failure domain as the only copy.
- **Responsible role:** Infrastructure Operator.
- **Dependencies:** INF-10 key custody setup; INF-01 host/backup tooling (`deploy/scripts/backup-run.sh`); production env/backup config.
- **Required evidence:** Redacted destination/access configuration; credential scope/rotation record; uploaded manifest SHA-256 verification transcript; test decrypt/cleanup log; capacity monitoring configuration; documented destination path and restore path.
- **Acceptance criteria:** Off-host encrypted copy exists in separate failure domain; integrity and decryptability verified; least-privilege credentials; previous backups protected from app credentials; monitoring active; no secret values in evidence.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks production DR reliance (REL-02) and public deployment criteria.

### INF-10 — Encryption key custody

- **Required action:** Custody `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` (mode 0600) with a secure recovery copy kept separate from the backup destination and app host failure domain; custody `LLM_KEY_ENCRYPTION_SECRET` (KEK) separately from database/object backups and from the only backup copy; document access ownership, dual control/recovery, rotation procedure and secure offline/secret-store storage; ensure keys are never committed, placed in build args/image layers/reports or co-located with backups; confirm losing KEK makes stored provider keys unrecoverable; test recovery/retrieval without exposing secret values.
- **Responsible role:** Infrastructure Operator (security reviewer verifies separation/custody controls; Release Manager approves).
- **Dependencies:** INF-09 destination; production secret provisioning; operator security policy.
- **Required evidence:** Custody/access record (names/roles, storage locations, no secret values); file permission verification (`stat` mode 0600); separation diagram/statement; rotation and recovery drill transcript (redacted); confirmation passphrase/KEK not in backup destination or Git.
- **Acceptance criteria:** Both secrets recoverable through documented custody; separated from backups and each other per plan; least-privilege access; rotation/recovery documented and tested; no leakage.
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks production DR reliance (REL-02, ACC-02.6).

### INF-11 — Backup scheduling and retention

- **Required action:** Install/enable backup scheduling (repository systemd timers `researchflow-backup.timer` daily 02:30 UTC + randomized 20 min, `Persistent=true`, or approved equivalent) on `<authorized-host>`; record actual schedule and monitoring; choose and record local and off-host retention (wrapper default local 14 days; suggested off-host 30–90 days pending approval); prune only after successful backup/verified restore and after off-host verification; approve RPO/RTO assumptions (proposed RPO ≤24 h, RTO ≤4 h for documented small/medium single-node scope — **not SLAs**; tiny-fixture rehearsal times are not production guarantees); verify `last-success.json`/`last-failure.json`, backup-age metric, stale/failure alerts and storage capacity monitoring; consider WAL archiving/point-in-time recovery as future work (deferred).
- **Responsible role:** Infrastructure Operator (retention/RPO/RTO approved by Release Manager/Project Owner).
- **Dependencies:** INF-09, INF-10; alert destination INF-14; production backup env.
- **Required evidence:** Timer unit enabled/status output and next-run; retention/RPO/RTO approval record; successful scheduled backup status files; failure/staleness alert test logs; capacity monitoring output; prune-safety verification.
- **Acceptance criteria:** Schedule installed and monitored; retention/RPO/RTO approved and recorded; backups succeed to off-host destination; failure/stale alerts delivered; pruning only after verified backup; limitations documented honestly.
- **Blocking status:** **OPERATOR ACTION REQUIRED** + **HUMAN APPROVAL REQUIRED** (retention/RPO/RTO) — blocks production DR assurance (REL-02).

### INF-12 — Restore drills

- **Required action:** Provision a dedicated restore/admin target role with target-DB create/drop permission (or pre-created isolated target DB); prepare isolated target database, bucket with bucket-scoped restore identity, optional isolated Qdrant URL/API key and Hermes root; run `deploy/scripts/restore-verify.sh` from the **off-host** backup copy into isolated targets; record `restore-report.json` (`ok:true`, failures empty, expected counts = restored counts, S3 hashes, Qdrant points/dimensions, Hermes hashes); start restored app against restored targets and smoke-test health, login, workspace, private PDF SHA and retrieval (hybrid if enabled, lexical otherwise); record measured duration, dataset size, report path; verify guards refuse live DB/bucket and tampered ciphertext; schedule drills before initial public launch, after schema/upgrade changes and quarterly proposed cadence (pending approval); do not edit/rollback applied migrations in place.
- **Responsible role:** Infrastructure Operator (Engineering Reviewer witnesses/validates restored-app smoke).
- **Dependencies:** INF-09, INF-10, INF-11; isolated restore targets; production config knowledge.
- **Required evidence:** `restore-report.json`; guard test outputs (exit codes); restored app smoke logs (health/login/PDF SHA/retrieval); measured duration/dataset/report path; approved drill cadence/calendar; note that restore was from off-host copy.
- **Acceptance criteria:** Restore from off-host copy succeeds with `ok:true` and matching hashes/counts; restored app smoke passes; guards proven; drill scheduled and recorded; actual RTO measured on target data (not assumed).
- **Blocking status:** **OPERATOR ACTION REQUIRED / NOT VERIFIED** — blocks production DR reliance (REL-02) and public deployment criteria.

### INF-13 — External monitoring

- **Required action:** Configure external uptime/blackbox probes from at least two external locations (if available) against `https://<public-hostname>/api/health` (or public root), TLS chain/expiry, HTTP→HTTPS redirect and latency; scrape `/api/metrics` with `Authorization: Bearer <METRICS_TOKEN>` from trusted monitoring network, plus host/container metrics (CPU, memory, swap, disk/inodes, network, container restarts/OOM); ship structured JSON app/worker/proxy logs and audit events to `<log-store/SIEM>`; monitor backup job exit, `last-failure.json`, `last-success.json`, `researchflow_backup_age_seconds`, **off-host copy age/integrity**, capacity/growth; monitor certificate expiry/renewal (30/14/7-day thresholds), migration/deploy failures, GitHub security alerts/required-check/release failures; define retention (recommended ≥30 days time series; log defaults 14/90 days adjustable per policy) and access controls; test every alert path end-to-end.
- **Responsible role:** Infrastructure Operator (Security Reviewer verifies log/SIEM access and retention).
- **Dependencies:** INF-03, INF-04, INF-05, INF-11; `<monitoring-provider>`; production tokens/secrets.
- **Required evidence:** Monitoring configuration/query screenshots (redacted); probe results from external locations; metrics scrape evidence; host/container metric series; log/SIEM ingestion evidence; retention/access policy record; alert-delivery test logs; note backup-age metric alone does not verify off-host copy.
- **Acceptance criteria:** All matrix signals probed/monitored; external HTTPS/TLS/redirect verified; resource/disk/inode/queue/backup/security alerts configured; test alerts delivered; retention/access documented; no secrets in monitor/log outputs.
- **Blocking status:** **OPERATOR ACTION REQUIRED** — app-side endpoints are **IMPLEMENTED/VERIFIED locally**, external monitoring is **NOT VERIFIED**; blocks production operational assurance (REL-03).

### INF-14 — Alerting and escalation

- **Required action:** Define P1–P4 severity conditions and operator-approved thresholds (proposed examples from DR plan: health failure >2 min P1; DB down 1–2 min P1; disk >80%/predicted full <24 h P2, >90% critical; memory >90% 5 min; CPU >85% 10 min; queue backlog/oldest pending threshold; backup failure/staleness/off-host stale; TLS expiry/renewal failure; auth-failure spike; failed migration); configure primary/secondary pager/phone or on-call channel, incident channel, security/release contacts and `<pager-destination>`/`<alert-webhook-destination>`; document escalation path operator → maintainer → security reviewer → release manager/owner; define incident response targets (proposed: P1 acknowledge ≤15 min, mitigation ≤1 h, updates ≤30 min; P2 acknowledge ≤30 min during coverage, mitigation ≤4 h; pending human approval); test each alert path end-to-end (health failure, dependency failure, backup failure/staleness, disk/memory/TLS, auth spike, webhook delivery).
- **Responsible role:** Infrastructure Operator (thresholds/escalation approved by Release Manager/Project Owner).
- **Dependencies:** INF-13; production alert receiver configuration; on-call/contact roster.
- **Required evidence:** Alert rules/thresholds configuration; contact/escalation roster (no secrets); end-to-end alert test transcript/timestamps for each P1/P2 path; runbook links; human approval record for thresholds/incident targets; pager delivery confirmation.
- **Acceptance criteria:** Every required P1/P2 signal reaches tested production destination(s); escalation contacts and runbooks recorded; thresholds/incident targets approved; no unresolved delivery failures; synthetic alerts captured with expected payloads.
- **Blocking status:** **OPERATOR ACTION REQUIRED** + **HUMAN APPROVAL REQUIRED** (thresholds/escalation) — blocks production assurance (REL-03).

### INF-15 — Security event monitoring

- **Required action:** Ship app/worker/proxy structured JSON logs and audit events to `<siem-destination>`/log store; alert on repeated 401/403/429 auth failures, login anomalies, admin/privilege changes, config/secret errors, SSRF/disallowed-fetch attempts, provider/webhook anomalies, GitHub security alerts (code scanning/Dependabot/secret scanning) and required-check/release workflow failures; route alerts to release manager/security reviewer; protect logs (may contain user metadata), restrict access and define retention; confirm audit spool draining and log-sink health; define evidence-preservation and credential-rotation/incident procedure; review security alerts/audit events on a documented schedule.
- **Responsible role:** Infrastructure Operator (Security Reviewer owns verification/sign-off).
- **Dependencies:** INF-13, INF-14; production log/SIEM credentials; GitHub notification routing.
- **Required evidence:** Redacted SIEM ingestion/alert configuration; test alert for auth-failure spike and admin/privilege change; audit export/review schedule; log retention/access record; GitHub security/check/release alert routing verification; incident/rotation procedure reference.
- **Acceptance criteria:** Security events ingested and alerts tested/delivered; audit review cadence documented; access/retention controls recorded; GitHub security workflow failures routed to named owners; no sensitive secrets in logs.
- **Blocking status:** **OPERATOR ACTION REQUIRED** — app-side structured logging/audit is **VERIFIED (local)**, SIEM/security monitoring is **NOT VERIFIED**; blocks production assurance (REL-03).

---

## 5. Release Artifact Sequence

No tag, GitHub Release, container image publication, checksum record or provenance record is created by this plan. The only release automation is the manual `workflow_dispatch` workflow in [`.github/workflows/release.yml`](../../../.github/workflows/release.yml); its `publish` input defaults to `false`. When `publish=true`, it requires an existing matching tag on HEAD and all 9 required checks green on that commit, then builds/scans/pushes and creates the GitHub Release. The release manager must execute only after signed approvals.

### 5.1 Precise sequence

| Step | Action | Automated / Manual | Responsible role | Output / evidence | Gate / status |
|---|---|---|---|---|---|
| **1** | **Final main verification** | **Mixed:** GitHub push CI is automated; manual verification/record required | Release Manager (Technical Agent may inspect/record evidence) | `git fetch origin --prune`; local `main` = `origin/main` = remote `main`; exact SHA; clean tree; no open PRs; all 9 required contexts success on exact SHA; ruleset active/9 contexts; 0 open security alerts; `pnpm audit --prod --audit-level high` clean; image-scan policy PASS/0 CRITICAL/matching accepted HIGH/0 blocking; exceptions blob reviewed; policy tests 6/6 | **Required before tag.** Current baseline verified on `5f3afe4` (CI `50521934906`, Deployment smoke `50521934882`, CodeQL `50521934816`), but must be re-verified on final release commit. |
| **2** | **Final release commit identification** | **Manual** | Release Manager | Record exact final `main` SHA (after all final docs/notices/notes merges) in authorization checklist/manifest; ensure no unreviewed commits after it; record tag target | **Required before tag.** If any commit is added, re-run step 1 and step 3–4 as applicable. |
| **3** | **Release notes finalization** | **Manual docs change** (PR through required checks) | Release Manager with maintainers | Update `docs/release/V0.1.0-RELEASE-NOTES.md` and `CHANGELOG.md` for final publication date/exact commit; replace prepared draft notice with final release statement; do not fabricate GHCR digest in notes—reference immutable `image-digest.txt`/manifest and record actual digest post-publication as applicable; all 9 checks green on merge | **HUMAN APPROVAL REQUIRED / before tag.** Use [`V0.1.0-RELEASE-NOTES.md`](../../release/V0.1.0-RELEASE-NOTES.md) and [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md) §3.2. |
| **4** | **Third-party notices review** | **Manual human/legal review** | Project Owner / Release Manager with legal reviewer | Assemble third-party notices from SPDX SBOM/lockfile/README acknowledgements, or record explicit legal/human acceptance; add notices file via docs PR if required (all 9 checks green); record disposition reference | **HUMAN APPROVAL REQUIRED / before public distribution.** No standalone notices file currently exists; SPDX SBOM retained; no legal conclusion claimed yet. |
| **5** | **Container build** | **Automated inside manual workflow** (`workflow_dispatch`; optional preflight with `publish=false`) | Release Manager initiates; CI executes | `docker build --pull --iidfile image-id.txt -t researchflow-app:0.1.0 .`; Docker image ID recorded; build succeeds from exact release commit/tag | **Human initiation required; no fabrication.** Runtime `apt-get upgrade` means image IDs can differ across rebuilds; CI Deployment smoke build is authoritative preview, publication run build is release-of-record. |
| **6** | **Security rescan** | **Automated (Trivy + policy gate + identity verification)**; manual review of result | Release Manager reviews; CI executes | `trivy-image.json` (CRITICAL,HIGH, ignore-unfixed=false); `image-scan-summary.txt` from `deploy/scripts/check_image_vulns.py` with unchanged `deploy/security/image-scan-exceptions.json`; policy PASS, 0 CRITICAL, all HIGH accepted/owned/unexpired, 0 blocking; scanned image ID equals `image-id.txt` | **BLOCKING if policy fails or new/unaccepted CRITICAL/HIGH appears.** Re-scan on exact release tag; no suppression/policy weakening. |
| **7** | **SBOM generation** | **Automated** (`anchore/sbom-action`, SPDX JSON) | CI executes; Release Manager retains/reviews | `researchflow-app.spdx.json` generated from the built image, uploaded as workflow artifact/release asset | **Required release asset.** No sealed claims beyond generated SPDX metadata. |
| **8** | **SHA-256 checksum recording** | **Manual** (workflow does not automate a checksum manifest) | Release Manager / maintainer | Compute and record SHA-256 for SBOM, Trivy JSON, scan summary, `image-id.txt`, `image-digest.txt`, source archives, release notes; record hashes in authorization/manifest evidence (no fabricated values) | **HUMAN ACTION REQUIRED / gap documented in manifest §3.3.** Automated checksum manifest is a deferred workflow improvement. |
| **9** | **Provenance documentation** | **Manual** | Release Manager | Record workflow run URL, exact release commit SHA, annotated tag object SHA, workflow inputs (`version=0.1.0`, `notes_file=docs/release/V0.1.0-RELEASE-NOTES.md`, `publish=true`), actor, timestamps, image ID, registry digest, SBOM/scan artifacts; note absence of cryptographic attestation/Sigstore (deferred) | **HUMAN ACTION REQUIRED / before publication record complete.** No provenance record exists until the authorized run; manual record is mandatory. |
| **10** | **Immutable image digest recording** | **Automated capture** (workflow `docker inspect RepoDigests` → `image-digest.txt`) + **manual verification/record** | CI captures; Release Manager verifies/records | `ghcr.io/mehdifeghhi/researchflow-app:0.1.0` pushed by authorized `publish=true` run; immutable `@sha256:<digest>` written to `image-digest.txt` and attached to GitHub Release; operator deploys by digest/reviewed version+digest | **Only produced by authorized publication run.** Current CI image ID `sha256:881460d0...009e` is not a published digest; do not fabricate digest before push. |
| **11** | **Release tag creation** | **Manual human-only action** | Release Manager / Project Owner (signed REL-10) | Annotated Git tag `v0.1.0` on exact release commit SHA; `git cat-file -t v0.1.0` = `tag`; `git rev-parse v0.1.0^{commit}` equals release SHA; push tag; never move/delete | **HUMAN AUTHORIZATION REQUIRED.** The publication workflow requires the tag to exist at HEAD; therefore tag creation must precede the `publish=true` run. No tag currently exists. |
| **12** | **GitHub Release publication** | **Manual workflow initiation + automated publication inside workflow** | Release Manager / Project Owner (signed REL-10); CI executes | Run `.github/workflows/release.yml` via `workflow_dispatch` with `version=0.1.0`, `notes_file=docs/release/V0.1.0-RELEASE-NOTES.md`, `publish=true`; workflow verifies tag/9 checks, rebuilds/scans/policy-verifies/SBOM, logs in GHCR, pushes image, writes digest, creates `v0.1.0` GitHub Release with notes and uploads SBOM/Trivy/summary/image-ID/digest assets; post-publication manual verification records digest/asset checksums/provenance/run URL and updates manifest/evidence | **HUMAN AUTHORIZATION REQUIRED / NOT AUTHORIZED.** Public deployment is a separate operator action and does not occur automatically from the release workflow. |

### 5.2 Workflow ordering and reproducibility notes

1. **Preflight vs publication run:** A preflight `workflow_dispatch` with `publish=false` (or the final commit's required CI Deployment smoke run) can confirm build/scan/SBOM readiness before tag creation. It does **not** publish and does not produce a registry digest. Because the runtime image runs `apt-get upgrade`, a later publication run may produce a different image ID/finding set; the publication run is the release-of-record and must pass policy/review.
2. **Tag-before-publish constraint:** the workflow's `publish=true` path checks `git describe --tags --exact-match HEAD == v0.1.0` and `git rev-parse refs/tags/v0.1.0^{commit} == GITHUB_SHA`, plus all 9 required check conclusions `success` on that commit. Do not tag until steps 1–4 approvals/evidence are complete.
3. **No digest in tag content:** the actual image digest is generated at publication after the tag exists. Release notes must not invent it; the workflow attaches `image-digest.txt`, and the release manager records the resolved digest in the post-publication evidence/manifest. Updating the GitHub Release body with the resolved digest may be done manually via `gh release edit` under the same signed authorization if exact in-body digest is desired; no automated edit exists today.
4. **Current baseline artifacts are pre-publication only:** baseline image ID `sha256:881460d02a7c24fbd430d4f81c65cc1e1235d4062be3e4a9cad0a4d5e830009e`, SBOM 4,193,250 bytes, policy PASS/0 CRITICAL/10 HIGH/0 blocking on `5f3afe4` are CI evidence, not a published release image. No `v0.1.0` tag or GitHub Release exists.

---

## 6. Controlled Deployment Procedure

**Scope:** Profile A self-hosted, single-node, non-Agent deployment. **Keep `AGENT_ENABLED=false` throughout the v0.1.0 launch unless separately qualified and explicitly authorized.** Keep optional hosted integrations, website renderer, external search/SearXNG, Docling and Semantic Scholar disabled/unconfigured; optional embedding remains off unless the operator has separately live-validated the local BGE-M3 profile and accepted it. Public deployment requires separate signed REL-10 authorization and completion of REL-01/REL-02/REL-03 evidence. Each stage must pass exit criteria before proceeding; failure triggers rollback/hold and evidence preservation.

### Stage 1 — Private production environment validation

**Entry:** Signed REL-10 deployment authorization for the authorized host; named operator/rollback/incident contacts; final release artifact (or reviewed pre-release candidate for private validation) identified; public DNS/firewall/proxy path closed; ACC-01/ACC-02 accepted for the deployment scope.

**Actions:**
1. Provision host per INF-01 and record host facts/runtime/capacity/NTP/supervisor timeout.
2. Populate `production.env`/`.env` (mode 0600, service-account owned, not committed) from templates with unique high-entropy secrets generated on the host: `AUTH_SECRET`, `INGEST_API_KEY`, `POSTGRES_PASSWORD`, `MINIO_ROOT_*`, bucket-scoped `S3_*`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET` (KEK), `METRICS_TOKEN`, optional `CRON_SECRET`, alert webhook token, `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE`; set `NODE_ENV=production`, `RESEARCHFLOW_DEPLOYMENT_MODE=production`, `APP_URL=https://<public-hostname>` (or documented private origin during closed validation), `SESSION_COOKIE_SECURE=true`, `AGENT_ENABLED=false`, `WEBSITE_BROWSER_RENDERING=off`, `EXTERNAL_SEARCH_ENABLED=false` (unless separately validated), blank embedding URL for lexical-only; configure email delivery (production SMTP TLS/STARTTLS or Resend) or explicitly record email untested in private-only validation.
3. Validate Compose/config (`docker compose -f docker-compose.prod.yml config --quiet`), start stack (`up -d --build` or pull reviewed immutable image digest), confirm `minio-provision`, `migrate`, app, worker healthy; record `docker compose ps`; verify 83 migrations applied / 0 failed; `/api/health` 200 `status:"ok"`; `/api/metrics` bearer behavior; secure cookies; login; workspace isolation (non-member/cross-tenant 404); upload PDF → worker READY → private download SHA; optional hybrid retrieval fallback/recovery if configured. Do **not** reuse stale local `node_modules` (use frozen lockfile in any build).
4. **Bootstrap claim:** with public path closed, claim `/bootstrap` locally/SSH-forward as intended owner using strong unique password; confirm second bootstrap refused; verify owner/workspace and PDF smoke (INF-08). Do not expose the instance until closure is recorded.
5. Verify optional disabled capabilities: Agent routes 404 `AGENT_DISABLED`; Compose non-Agent; renderer off; hosted integration keys absent/unconfigured; no secrets in logs/evidence (scan).

**Exit criteria:** All Stage 1 checks pass; migration count 83/0 failed; health/auth/isolation/PDF/hybrid-or-lexical verified; bootstrap claimed and closure evidenced; secrets not leaked; config fail-closed behavior confirmed.

**Rollback triggers:** failed migrations/schema drift; app restart loop/health failure; auth/session/tenant-isolation or private-PDF authorization failure; secret/config validation failure; accidental public exposure before claim; any unaccepted critical/high finding or secret leak. **Recovery:** stop stack / keep public path closed; preserve logs/evidence; restore from pre-upgrade backup to isolated target or rebuild clean with rotated secrets; do not edit applied migrations in place; use previous immutable digest if applicable; re-run Stage 1.

### Stage 2 — External connectivity and security verification

**Entry:** Stage 1 complete; bootstrap already claimed and verified closed; signed authorization for opening limited external path/DNS/TLS; INF-02–INF-07 configured (public path may be source-allowlisted during validation).

**Actions (from external networks, record command/output/timestamp/location):**
1. DNS verification: `dig +short A <public-hostname>` / `AAAA` expected records only (INF-02).
2. HTTPS reachability/chain: `curl -fsS -D - https://<public-hostname>/api/health` → 200 `status:"ok"`, no secrets; `openssl s_client -connect <public-hostname>:443 -servername <public-hostname>`; external TLS scan; TLS 1.2/1.3 only, valid chain/expiry, HSTS present (INF-03).
3. Redirect: `curl -I http://<public-hostname>/` → HTTPS redirect (or HTTP closed if no redirect/ACME).
4. Security headers: CSP nonce/strict-dynamic, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, HSTS; no permissive CORS; no authenticated caching.
5. Port exposure: targeted external probes of 3000/5432/9000/9001/6333/6334/6335/8001/8080/8090/22525; only intended public ports open; internal services denied/filtered; IPv4/IPv6 covered if published (INF-05).
6. Auth boundary: unauthenticated `/api/metrics` 404; cookie-only 404; bearer 200; `/api/cron/*` 404 without secret; `/api/admin/*` non-admin 403/admin 200; `/bootstrap` second-claim refused externally; `/api/health` public no secrets; secure cookie attributes observed (INF-07).
7. Trusted proxy/XFF: rotating spoofed `X-Forwarded-For`/`X-Real-IP` headers against auth rate-limit; verify bucket keyed by real client IP and spoofing has no effect (INF-06).
8. Real browser over public HTTPS: no mixed content/console errors; login, PDF upload/read/download, retrieval smoke; email delivery test if public email flows are in scope.

**Exit criteria:** All external checks pass and are recorded; no unexpected ports/services; TLS/headers/redirect valid; auth/admin/metrics boundaries correct; XFF spoof test passes; bootstrap closure confirmed externally.

**Rollback triggers:** DNS mismatch; TLS invalid/expired/non-public chain or weak protocol; missing headers/mixed content; internal port exposed; metrics/admin/cron/bootstrap weakness; XFF spoof bypass; auth/tenant isolation failure. **Recovery:** close public path at firewall/proxy; fix DNS/TLS/proxy/firewall/config; rotate affected credentials/sessions if security failure; re-run Stage 2 from external network; preserve evidence.

### Stage 3 — Backup and recovery validation

**Entry:** Stage 1–2 complete (or private validation if no public exposure yet); INF-09–INF-12, INF-13–INF-14 configured; off-host backup destination and separated key custody ready; production alert receiver ready.

**Actions:**
1. Run backup to local staging + off-host encrypted destination; verify 6 encrypted artifacts + manifest, manifest SHA-256/off-host integrity, decryptability test, capacity monitor; verify `last-success.json` and backup-age metric.
2. Verify backup failure/staleness alerts (simulate failure/missing/stale status in isolated test or documented safe mechanism; production alert test without corrupting real backups) and delivery to production receiver (`backup-failed`/`backup-stale`/health webhook).
3. Execute restore drill from off-host copy into isolated target DB/bucket/Qdrant/Hermes using dedicated restore role; verify `restore-report.json` `ok:true`, expected counts == restored, S3 hashes, Qdrant points/dimensions; verify live-DB/live-bucket/tampered-ciphertext guards; measure duration/dataset; start restored app on isolated port/host and verify health, login, workspace, private PDF SHA, retrieval; record report path/logs.
4. Verify certificate renewal/expiry alerts, external uptime/resource/TLS/disk/queue/migration/security alerts and escalation contacts (INF-13/INF-14); confirm retention/RPO/RTO approval recorded.

**Exit criteria:** Off-host encrypted backup verified; restore drill from off-host copy passes with restored-app smoke; alert delivery/end-to-end tests pass; retention/RPO/RTO/drill cadence approved and recorded; capacity monitoring active.

**Rollback triggers:** backup failure repeated/ciphertext mismatch; off-host copy missing/stale; restore report failure/count/hash mismatch; guard failure; restored app smoke failure; key custody problem; alert path undelivered; retention/pruning unsafe. **Recovery:** pause deployment/public expansion; do not prune backups; fix destination/key/role/identity; preserve evidence; rerun drill; rotate credentials if compromise suspected; re-run Stage 3.

### Stage 4 — Restricted initial public access

**Entry:** Stage 1–3 passed with recorded evidence; signed REL-10 authorization for public deployment/DNS/TLS/firewall; signed ACC-01/ACC-02 and REL-04–REL-09 decisions; named on-call/incident/rollback contacts; monitoring/pager/SIEM operational.

**Actions:**
1. Open public ingress to a restricted initial cohort or source allowlist/VPN-controlled path as approved by operator (no built-in application feature flag assumed; use proxy allowlist/access control). Keep public exposure minimal.
2. Verify bootstrap remains closed; signup/email verification (real production email), login/logout, password reset, session revocation, invitations; workspace isolation; PDF upload/processing/private download; retrieval; admin boundary; rate limiting/edge limits.
3. Monitor real traffic/errors/health/metrics/logs/audit/security events, backup success/freshness, TLS renewal, resource/capacity and pager delivery; record observation results and any anomalies; verify no Agent/optional integration exposure.
4. If success criteria are met for the operator-approved observation window (proposed minimum 24 h, not approved yet), expand to intended public users; otherwise hold/roll back.

**Exit criteria:** Restricted cohort successfully completes core flows; no unresolved P1/P2 incidents; security/health/backup/TLS/monitoring signals green; logs/evidence show no secret leakage or unauthorized exposure; operator approves expansion.

**Rollback triggers:** any P1/P2 incident; auth/verification/email failure; tenant-isolation/private-PDF authorization defect; rate-limit/XFF weakness; unexpected ports/exposure; bootstrap re-opened or unclaimed exposure; backup/TLS/monitoring failure; security alert spike or suspected compromise; material capacity degradation beyond approved thresholds. **Recovery:** restrict/close public path at proxy/firewall; preserve logs/audit evidence; revert app/worker to previous immutable digest or restore from pre-change backup; rotate affected secrets/sessions; fix and re-run relevant stage; incident report for security events.

### Stage 5 — Post-deployment monitoring and stabilization

**Entry:** Stage 4 exit criteria met and operator authorized expansion to intended public users.

**Actions:**
1. Maintain continuous external/internal monitoring, alerting, pager/SIEM review, backup off-host success/freshness, certificate renewal, capacity/disk/inode/CPU/memory/queue, migration/deploy health, auth failure spikes, GitHub security/check/release alerts.
2. Run scheduled restore drills (pre-launch done; after schema/upgrade changes; proposed quarterly), record actual RPO/RTO, update runbooks/registers, review exception expiry (`2027-03-31` or sooner on Debian fixes) and rebuild/rescan for fixes.
3. Process change/upgrade management: pre-upgrade backup + restore verification; forward-only migrations; rollback via previous immutable digest or restore/forward fix; never move/delete release tag; record operational incidents and post-incident reviews.
4. Keep Agent disabled and optional hosted integrations off unless a separate future qualification and explicit human authorization is completed. Document residual limitations honestly in user/operator communications.

**Exit criteria:** Stable operation for the operator-approved stabilization period with no unresolved P1/P2; monitoring/alerting/SIEM proven; backups/restores/drills current; security/exception reviews current; runbooks/contacts current; final operator/release-manager sign-off recorded for steady-state operation.

**Rollback triggers throughout stabilization:** any trigger from Stages 1–4 recurring; lost backup/restore assurance; expired cert; unpatched critical/high unaccepted finding; secret compromise; unauthorized Agent/integration enablement; capacity/SLO breach beyond approved thresholds. **Recovery:** follow incident/DR runbook, preserve evidence, close public path where security/availability at risk, rotate credentials/sessions/KEK if compromise, restore isolated targets, forward-fix migrations, and re-enter the appropriate stage gate before resuming.

**Rollback/recovery general rules:** pre-restore state stays isolated until validation completes; no in-place migration rollback; do not prune backups during incident; record timeline, RPO/RTO actuals, evidence paths and post-incident actions; credential/session rotation uses documented `AUTH_SECRET`/password/admin revocation procedures; if compromise suspected, involve Security Reviewer immediately.

---

## 7. Responsibility Matrix

Roles are placeholders to be filled by named humans. The **Technical Agent** is not a human signatory. Rows use **A** = accountable decision/ownership, **R** = executes/prepares evidence, **C** = consulted/reviews, **I** = informed. Human signature authority remains with the named role; no automatic delegation.

| Activity / decision | Project Owner | Release Manager | Infrastructure Operator | Security Reviewer | Technical Agent |
|---|---|---|---|---|---|
| ACC-01 risk acceptance (10 findings) | C / co-approves if separate | **A/R (signs)** | I | C (concurrence required) | Prepares analysis/recommendation only; **cannot accept** |
| ACC-02 operational/security acknowledgments (7 items) | C / co-approves if separate | **A/R (signs)** | R (operator items; signs operator acknowledgment) | C (concurrence) | Documents/recommends; **cannot accept** |
| REL-04 optional integration scope | C | **A/R (signs)** | C/R for configured services | C | Audits/defaults/recommends; **cannot enable integrations** |
| REL-05 Agent release exclusion / future qualification | C | **A/R (signs)** | R host prerequisites if ever authorized | C | Documents; **cannot enable Agent** |
| REL-06/REL-07 scope limitation acceptance | C | **A/R (signs)** | I/C | C | Records verified scope; **cannot accept limitations** |
| REL-08/REL-09 limitation/deferral decisions; third-party notices | C/legal review | **A/R (signs)** | C for supervision/Docker parity | C | Documents gaps; **cannot grant legal approval** |
| REL-10 tag / GitHub Release / GHCR publication authorization | **A (owner authorization if separate)** | **A/R (signs separate options)** | I | C (security concurrence) | **Cannot authorize publication or create tag/release/image** |
| REL-10 public deployment/DNS/TLS/firewall authorization | **A** | **A/R (signs)** | R (executes after authorization) | C | **Cannot authorize or provision external infrastructure without explicit authorization** |
| REL-01 public host/DNS/TLS/proxy/firewall/bootstrap/external validation | I | C/A (authorizes specific changes) | **A/R (provisions & evidences)** | C (verifies security tests) | May document/check specs; **cannot provision external infra without explicit authorization** |
| REL-02 off-host backup/key custody/schedule/retention/restore drills | I | A (approves RPO/RTO/retention) | **A/R (provisions/drills)** | C (custody/controls) | Tooling verified; **cannot provision/custody production keys** |
| REL-03 external monitoring/alerting/SIEM/pager | I | A (approves thresholds/escalation) | **A/R (provisions/tests)** | C (security monitoring) | App-side tooling/docs only; **cannot configure production destinations** |
| Final main verification and CI evidence | I | **A/R (verifies/records)** | I | C | **R (inspects/records evidence)**; cannot waive failures |
| Release artifact build/scan/SBOM | I | **A/R (initiates/reviews)** | C | C (scan/policy review) | Supports workflow/docs; cannot publish |
| SHA-256 checksum and provenance record | I | **A/R (records)** | C | C | Computes/records evidence only under direction; no fabrication |
| Release tag creation / GitHub Release / GHCR publication | A (authorizes) | **A/R (executes after signed REL-10)** | I | C | **Cannot perform or authorize** |
| Deployment Stages 1–5 | I/A (authorizes scope) | **A/R (authorizes/gates)** | **R (executes/evidences)** | C (security verification) | May support tests/inspection; **cannot deploy publicly without authorization** |
| Incident/rollback declaration and recovery | I | **A/R** | **R (executes rollback/recovery)** | C (security incident review) | Supports diagnosis/implementation; cannot accept risk or authorize public resume |
| Security event monitoring / audit review | I | C | R (operates SIEM/pager) | **A/R (reviews/signs)** | Supports analysis; cannot suppress alerts/findings |
| Enable Agent or optional hosted integrations | A (separate future authorization) | A (separate decision) | R only after qualification/authorization | C (security qualification) | **May not enable without explicit human authorization; excluded from v0.1.0** |

**Technical Agent authority limits (explicit):** Technical agents may inspect, implement, test, document and recommend. They may **not** accept risks on behalf of the project owner, sign human approvals or acceptance records, authorize publication, provision external infrastructure without explicit authorization, or enable Agent or optional hosted integrations without authorization. This plan itself was prepared under those limits; all human fields remain blank.

---

## 8. Launch Readiness Dashboard

### 8.1 Requirement dashboard

| Requirement | Classification | Evidence / current state | Owner / next action |
|---|---|---|---|
| Repository baseline and clean worktree on baseline | **VERIFIED** | `main` = `origin/main` = `5f3afe4...`; clean; stash preserved; PR #58 merged; no open PRs | Release Manager re-verifies on final release commit |
| Required 9 CI checks on baseline | **VERIFIED** | CI `50521934906`, Deployment smoke `50521934882`, CodeQL `50521934816` all success on `5f3afe4` | Re-run/record on exact final release commit |
| Ruleset `main-protection` (9 contexts) | **VERIFIED** | Ruleset `29466749` active; 9 required contexts; unchanged | Do not modify; re-check before tag |
| Container scan/policy gate | **VERIFIED** | Policy PASS; 0 CRITICAL / 10 HIGH matching unchanged exceptions; 0 blocking; image ID `sha256:881460d0...009e`; SPDX SBOM 4,193,250 bytes; exceptions blob `b8b34f...c69c0` | Re-scan on exact release commit/tag; record final artifacts |
| Policy unit tests | **VERIFIED** | `test_check_image_vulns.py` 6/6 OK | Re-run as part of verification as needed |
| Dependency audit / GitHub alerts / secret hygiene | **VERIFIED** | `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning alerts; private vuln reporting enabled; secret scanning/push protection enabled; only env templates tracked | Recheck before publication; preserve historical alert inventory review |
| Disabled capability defaults | **VERIFIED** | `AGENT_ENABLED=false`; Compose non-Agent; renderer off; external search off; embedding opt-in; hosted providers unconfigured | Keep through launch; verify in deployment env/smoke |
| ACC-01 human acceptance (10 findings) | **HUMAN APPROVAL REQUIRED** | Technical reassessment complete and recommendations only; no signature | Release Manager signs register §5.1; if rejected → NO-GO/remediation |
| ACC-02 acknowledgments (7 items) | **HUMAN APPROVAL REQUIRED** | Risk vs operational obligations documented; unsigned | Release Manager (+ operator for operator items) signs §5.2; operator executes controls |
| REL-04 optional/hosted integration scope | **HUMAN APPROVAL REQUIRED** | Defaults off/unconfigured; hosted/embedding/Resend/SearXNG/keyed not live-validated | Release Manager signs default-off scope; per-integration validation before any enablement |
| REL-05 Agent decision | **HUMAN APPROVAL REQUIRED** | Disabled default verified; future qualification plan exists; production enablement not authorized | Release Manager signs keep-disabled/exclusion |
| REL-06 accessibility/browser limitations | **HUMAN APPROVAL REQUIRED** | Chromium/Firefox automated/emulated verified dated; WebKit/manual AT/touch/forced-colors not verified | Human accepts scope or requests manual validation before broader claims |
| REL-07 scalability/capacity limitations | **HUMAN APPROVAL REQUIRED** | Up to 12 users/single-node verified dated; no >12/HA/soak/large-data claim | Human accepts tested scope or requests additional validation |
| REL-08 local Docker parity/hardening/supervision | **HUMAN APPROVAL REQUIRED** (hardening/attestation **DEFERRED**) | CI authoritative; local Docker unavailable; image IDs vary; supervisor timeout/restart required; no checksum/provenance automation | Human accepts documented limitations; operator configures supervisor timeout; future hardening deferred |
| REL-09 legacy hygiene/optional governance | **DEFERRED** | Legacy spec/routes/HTTPS-provider notes; optional governance features disabled; documented | Acknowledge deferral; do not present legacy paths as fully qualified |
| Third-party notices/legal review | **HUMAN APPROVAL REQUIRED** | No standalone notices file; README acknowledgements + SPDX SBOM; AGPL-3.0 license present | Human/legal review/assembly before public distribution |
| REL-01 public infrastructure provisioning/validation | **OPERATOR ACTION REQUIRED** (external state **NOT VERIFIED**) | No authorized public host/DNS/public CA TLS/firewall/proxy/external validation; local-CA rehearsal only | Operator executes INF-01–INF-08 on authorized host after REL-10 authorization |
| REL-02 off-host backup/key custody/schedule/restore drills | **OPERATOR ACTION REQUIRED** (tooling **VERIFIED** on fixture; production **NOT VERIFIED**) | Backup/restore scripts verified on tiny fixture; off-host destination/key custody/timers/retention/drills not operational | Operator executes INF-09–INF-12; Release Manager approves retention/RPO/RTO |
| REL-03 external monitoring/alerting/SIEM | **IMPLEMENTED** (app-side **VERIFIED** locally) + **OPERATOR ACTION REQUIRED** (external **NOT VERIFIED**) | `/api/health`, bearer `/api/metrics`, structured logs/audit, `notify.py` verified locally; no external uptime/host/disk/cert/queue/auth/migration alerts/pager/SIEM | Operator executes INF-13–INF-15; Release Manager approves thresholds/escalation |
| Public deployment external validation | **NOT VERIFIED** | No public DNS/TLS/headers/port/XFF/bootstrap external evidence exists | Execute Stage 2 and record output/timestamps after provisioning |
| Production-scale restore/RTO benchmark | **NOT VERIFIED** | Tiny-fixture rehearsal only (~3.3 s backup/~9.2 s restore, not guarantees); no production-scale drill | Operator records actual drill duration/dataset/report |
| Hosted/paid integrations live validation | **NOT VERIFIED** | Contract only/mock tests; no real credentials; defaults off | Keep disabled; live-validate per integration before any future enablement |
| WebKit/manual assistive/touch/real forced-colors validation | **NOT VERIFIED** | Automated Chromium/Firefox only; no universal certification | Future accessibility roadmap; do not claim beyond scope |
| Capacity >12 users / HA / multi-node / soak | **NOT VERIFIED** | Tested up to 12 concurrent users single node; no HA/soak | Future scalability qualification; no unsupported claims |
| Post-v0.1.0 accessibility/scalability/hardening/attestation improvements | **DEFERRED** | Documented roadmaps in governance docs; no code changes in this plan | Track future releases |
| Final release commit identification/tag/release/GHCR | **HUMAN APPROVAL REQUIRED** | Not created; workflow manual, `publish` default false; REL-10 unsigned | Release Manager/owner signs REL-10; execute §5 sequence after approvals |
| Technical qualification of Profile A release candidate | **VERIFIED** (documented scope) | Final readiness reports + governance package; current baseline checks green; no code-level blocker in tested scope | Maintain as CONDITIONAL GO until transition criteria met |

### 8.2 Final launch checklist with explicit evidence requirements

All items are unchecked until executed/evidenced on the authorized final release/host. Baseline evidence shown is **not** final launch completion.

**A. Authorization and security acceptance**
- [ ] ACC-01 global/per-finding decisions signed by named Release Manager and Security Reviewer in register §5.1 — **evidence:** signed record with options/conditions/date (UTC).
- [ ] ACC-02 all 7 decisions signed (Release Manager; Operator for operator items) in register §5.2 — **evidence:** signed record; risk vs operator obligation recorded; operational controls verified.
- [ ] REL-04 default-off integration scope and public email condition signed — **evidence:** signed §2.3 record; production env confirms disabled/unconfigured defaults.
- [ ] REL-05 Agent exclusion/keep-disabled and future qualification acknowledgment signed — **evidence:** signed record; `AGENT_ENABLED=false`; Agent 404 `AGENT_DISABLED`.
- [ ] REL-06 and REL-07 documented scope limitations accepted — **evidence:** signed record; no universal accessibility/cross-browser or >12/HA claim in release materials.
- [ ] REL-08 and REL-09 limitation/deferral decisions accepted; third-party notices/legal review disposition recorded — **evidence:** signed record; notices file or legal acceptance reference; SBOM retained.
- [ ] REL-10 separate publication options explicitly signed (or explicitly remain NOT AUTHORIZED) — **evidence:** signed checklist §4/§5 with named humans/dates; no publication action before signature.

**B. Release baseline and artifact integrity**
- [ ] Final release commit identified on clean `main`, no open PRs, ruleset active, 9/9 required checks green — **evidence:** commit SHA, run URLs/check conclusions, ruleset query, `git status`; re-verified after all final docs merges.
- [ ] Dependency audit clean; 0 open code-scanning/Dependabot/secret-scanning alerts; secret scanning/push protection/private reporting confirmed — **evidence:** command/API outputs with date; historical alert inventory reviewed if changed.
- [ ] Release notes and CHANGELOG finalized without fabricated digest — **evidence:** docs PR merged with 9/9 checks; final notes path/commit.
- [ ] Pre-publication container build/scan/SBOM on exact release commit or preflight run passes — **evidence:** workflow/CI run URL, `image-id.txt`, `image-scan-summary.txt` PASS/0 CRITICAL/10 accepted HIGH/0 blocking, `trivy-image.json`, `researchflow-app.spdx.json`; exceptions blob unchanged.
- [ ] Annotated tag `v0.1.0` created on exact release commit after REL-10 signature — **evidence:** tag object SHA, `v0.1.0^{commit}` equals release SHA, `git cat-file -t v0.1.0` = tag.
- [ ] Authorized publication workflow (`version=0.1.0`, `notes_file=docs/release/V0.1.0-RELEASE-NOTES.md`, `publish=true`) succeeds — **evidence:** workflow run URL, image digest `sha256:<digest>`, published image resolves, GitHub Release `v0.1.0` created with notes and attached SBOM/Trivy/summary/image-ID/digest assets.
- [ ] SHA-256 checksums and provenance record completed — **evidence:** computed hashes of SBOM/Trivy/summary/image-ID/digest/source archives/notes; workflow run/commit/tag-object/inputs/actor/timestamp/image ID/digest; note absence of cryptographic attestation.

**C. Public infrastructure and security validation (if public deployment is authorized)**
- [ ] Host/runtime/capacity/NTP/supervisor timeout verified — **evidence:** INF-01 command outputs/config.
- [ ] DNS A/AAAA externally verified and dedicated origin recorded — **evidence:** INF-02 dig outputs/timestamps/network location.
- [ ] Public CA certificate issued/renewal verified/expiry alerts configured/TLS policy scanned — **evidence:** INF-03 certificate chain/scan/renewal status/alert test.
- [ ] Reverse proxy TLS/headers/redirect/body limits/no-cache verified externally — **evidence:** INF-04 config + curl/openssl outputs.
- [ ] Firewall default-deny and external port probes pass — **evidence:** INF-05 ruleset + external IPv4/IPv6 probes only 443/optional 80 open.
- [ ] Trusted proxy XFF overwrite and spoof test pass; `TRUST_PROXY`/origin/cookie settings verified — **evidence:** INF-06 config + spoof transcript.
- [ ] Administrative/metrics/cron/Agent boundaries verified — **evidence:** INF-07 external responses (404/401/403/200, `AGENT_DISABLED`).
- [ ] Bootstrap claimed before exposure; second claim refused — **evidence:** INF-08 closed-path proof, claim transcript, closure response.

**D. Operations, DR and monitoring (if public deployment is authorized)**
- [ ] Off-host encrypted backup destination provisioned and integrity/decryptability verified with least-privilege credentials — **evidence:** INF-09 config/manifest verification/scope audit.
- [ ] Passphrase and KEK custody separated, documented, recovery/rotation tested without leakage — **evidence:** INF-10 custody record/perms/test.
- [ ] Backup schedule installed/monitored; retention/RPO/RTO approved; failure/stale alerts tested — **evidence:** INF-11 timer status/approval/status files/alert logs.
- [ ] Restore drill from off-host copy passes with restored-app smoke and guards; duration/dataset/report recorded — **evidence:** INF-12 `restore-report.json`, smoke logs, cadence approval.
- [ ] External uptime/TLS/resource/log/SIEM/backup/security monitoring configured and tested — **evidence:** INF-13 configs/probes/metrics/logs/alert tests.
- [ ] Alert thresholds/escalation/pager/on-call contacts approved and tested — **evidence:** INF-14 rules/roster/test transcripts/approval.
- [ ] Security event monitoring/SIEM, retention/access and GitHub alert routing verified; audit review scheduled — **evidence:** INF-15 config/test/schedule/access record.
- [ ] Deployment Stages 1–5 exit criteria and rollback contacts/runbooks recorded — **evidence:** stage records, smoke logs, monitoring results, incident/rollback readiness.

**E. Final decision**
- [ ] All blocking conditions §9 resolved or explicitly accepted by authorized humans; all evidence rows §8.2 complete; transition criteria §10 met for the specific authorized scope — **evidence:** signed final authorization record and decision notice (scoped GO or scoped NO-GO/CONDITIONAL GO).
- [ ] Public launch record confirms Agent remains disabled and optional hosted integrations remain off — **evidence:** deployment env/config/runtime smoke.

---

## 9. Blocking Conditions

### 9.1 Current blockers (not resolved; remain open)

| ID | Blocking condition | Blocks | Required resolution / evidence |
|---|---|---|---|
| **B-01** | ACC-01 human acceptance unsigned (10 HIGH findings / 6 CVEs) | Public release/publication authorization; if rejected, public release is NO-GO until remediation | Signed ACC-01 decisions + rescan policy PASS on exact release commit; no suppression |
| **B-02** | ACC-02 human acknowledgments unsigned (7 items); operator controls not executed | Public release authorization; public exposure for operator-dependent items | Signed ACC-02 decisions + INF-06/08/09–12 evidence as applicable |
| **B-03** | REL-06/REL-07/REL-08/REL-09 scope/limitation decisions unsigned; third-party notices/legal review pending | Publication/release authorization (notices); broader accessibility/capacity claims | Signed decisions; notices assembly or explicit legal approval; no overclaims |
| **B-04** | REL-10 publication/deployment authorization not granted | `v0.1.0` tag, GitHub Release, GHCR image publication, DNS/TLS/firewall changes, public deployment, production credentials | Signed separate REL-10 options by authorized humans; none inferred |
| **B-05** | REL-01 public host/DNS/public CA TLS/firewall/reverse proxy/bootstrap/external validation not provisioned or verified | Public exposure/deployment | Execute INF-01–INF-08 on authorized host with recorded evidence/timestamps; external validation Stage 2 |
| **B-06** | REL-02 off-host encrypted backup, separated key custody, timer installation, retention/RPO/RTO approval and restore drills not operational | Relying on production DR; public deployment criteria | Execute INF-09–INF-12 with evidence; approved retention/RPO/RTO and off-host restore drill |
| **B-07** | REL-03 external monitoring/pager/SIEM/capacity/TLS/security-event alerts not provisioned or tested | Production operational assurance; public deployment criteria | Execute INF-13–INF-15 with tested alert delivery and approval record |
| **B-08** | REL-04 hosted/paid integrations, external embedding API, Resend/external SMTP relay, live SearXNG and keyed scholarly providers not live-validated | Enabling any affected optional integration | Keep disabled/unconfigured for v0.1.0; per-integration real-credential validation + acceptance before future enablement; production email required before public exposure |
| **B-09** | REL-05 Agent production enablement not qualified/authorized; host OCI prerequisites/model/provider unvalidated for production | Enabling Agent | Keep `AGENT_ENABLED=false` and Compose non-Agent; separate future qualification plan and explicit authorization |
| **B-10** | Final release commit/tag/notes/notices/checksums/provenance not finalized; release workflow not executed | Release publication | Complete §5 steps after approvals; verify exact final commit checks green; record manual checksums/provenance/digest |

### 9.2 Automatic stop / NO-GO triggers

Any of the following blocks or reverses authorization until reviewed and resolved by authorized humans: rejection of ACC-01 (or any unaccepted finding remains in release image); new unaccepted CRITICAL/HIGH finding or policy failure; policy/exception weakening or suppression; any required check red on final commit; any secret committed/exposed; public exposure before bootstrap claim; unexpected public port/service or security-header/TLS failure; auth/tenant-isolation/private-PDF authorization defect; backup/restore failure or lost key custody; unauthorized Agent or optional hosted integration enablement; any action attempted without signed REL-10 authorization.

### 9.3 Items not blocking the documented self-hosted release-candidate scope

Documented limitations accepted only if humans sign the relevant decisions and within tested scope: accessibility/browser breadth (REL-06), capacity beyond 12 users/HA (REL-07), local Docker parity/supervision/reproducibility/attestation (REL-08), legacy hygiene/optional governance (REL-09), historical README line (DOC-01). These do not become universal claims and do not block artifact preparation alone, but they still require explicit human acknowledgment where noted. **No code-level blocker is open in the tested core Profile A scope.**

---

## 10. Final Transition Criteria from CONDITIONAL GO to GO

### 10.1 Criteria (all applicable to the authorized scope)

**A. Governance and human authorization**
1. All human signatures recorded with named authorized person, role, explicit option, conditions and date (UTC): ACC-01 global + per-finding; ACC-02 all 7; REL-04/REL-05; REL-06/REL-07; REL-08/REL-09; REL-10 separate options; project owner (if separate), release manager, security reviewer, engineering reviewer, operator (for deployment) as applicable.
2. No signature inferred from recommendations, prior reports, green CI, exception file entries or this plan. All blank fields completed only by humans.
3. If ACC-01 is rejected or any risk decision is rejected, transition to GO is denied; outcome is NO-GO until remediation/re-decision.

**B. Technical and release artifact readiness**
4. Final release commit identified on clean synchronized `main`, no open PRs, ruleset `main-protection` active with 9 required contexts, all 9 checks green on that exact commit (CI, Deployment smoke, CodeQL). Baseline `5f3afe4` evidence is current, but final release commit must be freshly verified.
5. Dependency audit clean; 0 open code-scanning/Dependabot/secret-scanning alerts; secret scanning/push protection/private reporting enabled; no secret in Git/logs/artifacts.
6. Container image policy PASS on exact release build/tag: 0 CRITICAL, HIGH only accepted/owned/unexpired exceptions (or fewer), 0 blocking; exceptions unchanged or explicitly reviewed; policy tests 6/6; SPDX SBOM/Trivy/summary/image-ID retained.
7. Release notes/CHANGELOG finalized; third-party notices/legal review disposition recorded; disabled capabilities list confirmed (Agent, hosted/paid integrations, renderer, external search, Docling, Semantic Scholar, etc.).
8. Annotated tag `v0.1.0` created on exact release commit only after REL-10 signature; authorized `publish=true` workflow run succeeds; immutable digest recorded/verified; GitHub Release assets and checksums/provenance record complete; no unreviewed commits after release commit.

**C. Public deployment readiness (required only if GO scope includes public deployment; artifact publication alone is a narrower scope)**
9. REL-01/INF-01–INF-08 executed and evidenced on authorized host: host, DNS, public CA TLS, reverse proxy, firewall, trusted-proxy/XFF, admin endpoint protection and claim-before-exposure all verified externally.
10. REL-02/INF-09–INF-12 executed and evidenced: off-host encrypted backup, separate passphrase/KEK custody, installed schedule, approved retention/RPO/RTO, restore drill from off-host copy and restored-app smoke all pass.
11. REL-03/INF-13–INF-15 executed and evidenced: external uptime/TLS/resources/log/SIEM/backup/security monitoring, tested alert delivery/pager/escalation, audit review and retention/access controls approved.
12. Deployment Stages 1–5 exit criteria met with recorded evidence, rollback/incident procedures approved, operator and release-manager sign-off recorded; Agent remains disabled and optional hosted integrations off throughout.

**D. Evidence and integrity**
13. Every outstanding condition has an assigned named owner; every checklist row has explicit evidence reference/timestamp; no fabrication, suppression, downgrade or hidden finding; historical reports preserved; final decision record states exact authorized scope and conditions.

### 10.2 Decision logic and current status

| Condition | Resulting decision |
|---|---|
| All applicable criteria A–D met and signed for scope | **GO for the explicit authorized scope** (artifact publication and/or public deployment as separately authorized) |
| Technical criteria B verified, human acceptance/authorization or public-deployment prerequisites remain incomplete | **CONDITIONAL GO** — current state; no publication/deployment authorized |
| ACC-01 rejected, unmitigated critical/high or policy bypass required, secret exposure, security/tenant-isolation failure, or unauthorized action | **NO-GO** — block/public access closed until resolved and re-verified |

**Current transition status:** **NOT MET — CONDITIONAL GO remains in effect.** Planning is complete; human acceptance (ACC-01/ACC-02, REL-04–REL-10) is unsigned; external infrastructure (REL-01), DR (REL-02) and monitoring (REL-03) are not provisioned/verified; no tag/Release/image/public deployment exists. This document does **not** convert CONDITIONAL GO into GO.

---

## Document control

- **Change type:** Documentation-only planning report under `docs/reports/release-governance/`; no application code, security policy, exception file, scanner rule, ruleset, workflow or historical qualification report modified.
- **Preserved evidence:** Existing [`docs/reports/final-production-readiness/`](../final-production-readiness/FINAL-V0.1.0-RELEASE-RECOMMENDATION.md) and [`docs/reports/release-governance/`](./RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md) reports remain intact; current baseline re-verified rather than assumed.
- **Explicit non-actions:** No acceptance/signature recorded; no `v0.1.0` tag; no GitHub Release; no container image published; no DNS/firewall/TLS change; no production credentials; no external infrastructure provisioned; no Agent or optional integration enabled; no public deployment.
- **Human handoff:** Project Owner / Release Manager should execute the signature records in §2, then coordinate operators through §4, then (only if separately authorized) §§5–6, and record evidence against §8–§10.
