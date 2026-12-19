# ResearchFlow v0.1.0 — Release Governance Executive Report

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` (`main`, clean)
**Release package added in this milestone:** `docs/reports/release-governance/` (merged via focused docs PR; exact final main commit recorded in the release handoff)
**Final decision for this milestone:** **CONDITIONAL GO** — technical/artifact conditions satisfied for the documented self-hosted Profile A release candidate; human risk acceptance and separate authorization remain required. **Public deployment is NOT AUTHORIZED and NOT VERIFIED.**

> **Authorization boundary:** this milestone did **not** create a `v0.1.0` tag, GitHub Release, container image publication, production credential, external infrastructure, DNS/firewall/TLS change, Agent enablement or public deployment. No security policy, exception or scanner rule was modified. No security risk was accepted on behalf of humans.

---

## 1. Phase 1 — Qualification baseline revalidation

| Check | Observation on `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` | Status |
|---|---|---|
| Local/remote main sync | `git fetch`; local `main` = `origin/main` = remote `main` = `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`; primary worktree clean; existing user stash preserved; no extra worktrees/branches initially (active milestone branch isolated separately) | **VERIFIED** |
| Required checks | All 9 ruleset contexts green: CI run `50514889652`, Deployment smoke run `50514889642`, CodeQL run `50514889702`; ruleset `main-protection` (`29466749`) active with 9 required checks, strict up-to-date, PR/deletion/non-fast-forward protection; unchanged | **VERIFIED** |
| Final qualification reports | All seven reports under [`docs/reports/final-production-readiness/`](../final-production-readiness/) read; claims rechecked where cheaply verifiable (commit, checks, scan artifact, alert APIs, audit, policy tests) and remain current; no expensive deployment/load/browser tests repeated because no application code changed since PR #56/#57 | **VERIFIED** |
| Security scan/status | Current main `image-scan` artifact (run `50514889642`): policy **PASS**, **0 CRITICAL / 10 HIGH**, 10 matching unchanged exceptions, **0 blocking**, image ID `sha256:d80c465e07d36e3a84289ec277915ec681ccff001ccc426b64602b191e82b9ae`; exceptions blob `b8b34f3456f9a635edb487fe5cef52e99ebc69c0`; policy tests 6/6 OK; `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning alerts; secret scanning + push protection + private vulnerability reporting enabled | **VERIFIED** |
| Tags/releases | Only documentation pre-release/tag `docs-walkthrough-2026-12` (pre-release, draft=false) exists; **no `v0.1.0` tag or software release**; no open PRs at start | **VERIFIED** |
| Artifact hygiene | Tracked env files = `.env.example` only; no production secrets in repo/logs; no external infrastructure changed | **VERIFIED** |

---

## 2. Phase 2 — Security risk acceptance (ACC-01 / ACC-02)

Detailed evidence register: [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md).

### 2.1 ACC-01 — 10 HIGH container findings independently reassessed

The 10 scanner findings represent **6 distinct CVEs** across Debian 12.15 base packages. Each was analyzed from the current Trivy descriptions/CWE/CVSS and runtime configuration rather than assuming prior exceptions were acceptable.

| CVE | Packages (installed) | Summary | Practical exploitability in Profile A | Available fixed Debian bookworm package in current scan | Recommended disposition |
|---|---|---|---|---|---|
| `CVE-2026-91094` | `dpkg` 1.21.23 | Symlink traversal in quilt source unpacking (arbitrary file modify/delete) | Low — requires local dpkg use/code execution; app/worker never invokes dpkg/apt | No (`fix_deferred`) | Accept residual risk with conditions; human approval |
| `CVE-2026-41992` | `gzip` 1.12-1 | Global buffer overflow/OOB read in LZH decompression | Low — system gzip not invoked by app/worker/backup path | No (`fix_deferred`) | Accept residual risk with conditions; human approval |
| `CVE-2026-54369` | `libacl1` 2.3.1-3 | Symlink traversal in libacl pathname functions (local privesc via privileged caller) | Low — app unprivileged, no privileged libacl caller in product | No (`fix_deferred`) | Accept residual risk with conditions; human approval |
| `CVE-2025-69720` | `libncursesw6`, `libtinfo6`, `ncurses-base`, `ncurses-bin` 6.4-4 | Stack overflow in `infocmp` CLI | Very low — no TTY/interactive terminal, infocmp not invoked | No (`affected`) | Accept residual risk with conditions; human approval |
| `CVE-2026-16742` | `libsystemd0`, `libudev1` 252.39-1~deb12u2 | systemd-homed missing signature verification / group addition privesc | Very low in container — no systemd/homed/D-Bus in container; host systemd patching separate | No (`fix_deferred`) | Accept residual risk for container + require host patching; human approval |
| `CVE-2026-9538` | `perl-base` 5.36.0-7+deb12u4 | Perl Archive::Tar memory exhaustion/DoS via crafted tar header | Low — Perl/Archive::Tar not invoked by app/worker/upload path; container limits bound impact | No (`fix_deferred`) | Accept residual risk with conditions; human approval |

**Classification outcome:** 0 remediable via available fixed Debian package before v0.1.0; 0 false positives; **10/10 recommended accepted residual risks** (6 CVEs), low/very-low practical exploitability given non-root UID 1001, `cap_drop: ALL`, `no-new-privileges`, no package-manager/terminal/systemd runtime paths, loopback-only app port, memory/PID limits. Residual limitations recorded honestly: app/worker rootfs is writable; base OS binaries/libraries remain; host systemd must be patched separately. **No finding is automatically blocking under the unchanged policy, but publication is blocked until explicit human acceptance; if humans reject ACC-01, public release is NO-GO.** No suppression/downgrade/policy change occurred.

### 2.2 ACC-02 — operational/security risks

Seven items documented with evidence/recommendation and explicit decision boxes: `/bootstrap` claim-before-exposure (operator control mandatory), optional browser renderer `--no-sandbox` (off by default; keep off), single-node in-process rate limits + proxy XFF overwrite duty, CSRF `SameSite=Lax` design, legacy `/api/settings/*` session-default workspace semantics, backup/restore operator discipline/key custody, Agent host-native OCI prerequisites/capable model. All **PENDING HUMAN APPROVAL** in register §5.2. No automated acceptance exists.

---

## 3. Phase 3 — External infrastructure, DR and monitoring (REL-01 / REL-02 / REL-03)

- [`EXTERNAL-INFRASTRUCTURE-READINESS.md`](./EXTERNAL-INFRASTRUCTURE-READINESS.md): actionable public exposure specification covering host prerequisites, domain/DNS, public CA TLS (ACME issuance/renewal/expiry monitoring), reverse proxy behavior (TLS 1.2/1.3, HSTS/CSP headers, body limits, XFF overwrite, `TRUST_PROXY`, `APP_URL`), inbound/outbound firewall matrix (only public 443; optional 80 redirect/ACME; all internal DB/MinIO/Qdrant/embedding/SearXNG/metrics ports denied externally), edge + app rate limiting, admin/metrics/cron exposure rules, mandatory claim-before-exposure `/bootstrap`, and external connectivity validation procedure. No domain, credential, resource or provider was invented or provisioned. **REL-01: NOT VERIFIED — public host/DNS/public CA TLS/firewall/proxy not provisioned/validated.**
- [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](./DISASTER-RECOVERY-AND-MONITORING-PLAN.md): distinguishes verified tooling (encrypted 6-artifact backup, isolated restore with hash/count/point verification and guards, restored app smoke, local webhook alerts, health/metrics/logs/audit spool) from externally required provisioning (off-host encrypted destination, separated key custody, systemd timer installation, restore role permission, production-scale drills, external monitoring/pager/SIEM). Proposes (pending human approval) RPO ≤24 h, RTO ≤4 h for tested small/medium single-node scope, retention options, drill cadence before launch/after schema changes/quarterly, and alert thresholds/escalation P1–P4. **REL-02/REL-03: IMPLEMENTED TOOLING — NOT EXTERNALLY PROVISIONED / NOT VERIFIED IN PRODUCTION.**

---

## 4. Phase 4 — Optional integrations and Agent governance (REL-04 / REL-05)

Detailed audit: [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md).

- **Verified defaults:** `AGENT_ENABLED=false` in code/templates/Compose; Agent routes 404 `AGENT_DISABLED` in rehearsal; Compose non-Agent; embedding URL blank (`embedding` profile opt-in); `EXTERNAL_SEARCH_ENABLED=false` (profile opt-in); `WEBSITE_BROWSER_RENDERING=off`; Semantic Scholar disabled with license acknowledgement required; Docling URL/key blank/not bundled; hosted/paid providers have no bundled keys/configuration; email requires explicit SMTP TLS/STARTTLS or Resend (local `file` capture non-production only); public OpenAlex/Crossref/arXiv available optional.
- **Integration audit:** covers configuration requirements, auth boundaries, secret handling (AES-256-GCM+HKDF destination-bound provider keys/KEK rotation; env-only service/email tokens; redaction), network exposure (internal networks/no published ports for optional services; safe-fetch/SSRF controls; OCI isolation), resources (CPU BGE-M3 bottleneck, embedding limits gap; LLM/Agent GPU/host demands), failure isolation (Qdrant/embedding degrade to lexical; provider/email errors isolated; Agent 404 when disabled; core works without optional services), and documentation accuracy. Local real vLLM/Ollama/BGE-M3/TLS SMTP/OpenAlex were validated in dated work; hosted/paid LLM APIs, external embedding, Resend/external SMTP relay, live SearXNG, keyed scholarly providers, live Docling not live-validated → **keep disabled/unconfigured for v0.1.0** (REL-04 pending operator/human acceptance).
- **Agent decision:** **keep disabled and excluded from v0.1.0 release profile**; Compose remains non-Agent; prior host-native OCI evidence (capable local model live turns, isolation 51/51, cross-user 15/15, gateway/proxy 7/7) is dated and conditional; host limits documented. A separate future qualification plan (§6 of governance doc) defines entry gates, artifacts/pins, model/provider qualification, security/isolation/functional/operations tests, exit criteria and separate human authorization. **REL-05: DEFERRED / NOT AUTHORIZED for production enablement.**

---

## 5. Phase 5 — Accessibility and scalability scope (REL-06 / REL-07)

Detailed scope: [`ACCESSIBILITY-AND-SCALABILITY-SCOPE.md`](./ACCESSIBILITY-AND-SCALABILITY-SCOPE.md).

- **Accessibility/browser:** Verified dated production-build runs on Chromium 159 and Firefox 151 (0 axe violations across Login, Today, Library, PDF reader, Journey, Galaxy; 0 console errors; keyboard auth/focus/Enter, command dialog Escape, real PDF text layer, theme persistence, Persian RTL `lang/dir` and no overflow, mobile 390×844 emulation, touch emulation, reduced motion, Chromium forced-colors emulation). Existing CI Browser E2E (25 specs/115 tests) green on current main. **NOT VERIFIED:** WebKit/Safari, manual screen-reader (NVDA/JAWS/VoiceOver/Orca), physical touch devices, real OS forced-colors/high-contrast, manual contrast/zoom/reflow, exhaustive admin/error/locale/theme coverage. No universal accessibility/cross-browser certification claimed. Manual validation requirements and post-v0.1.0 roadmap documented.
- **Scalability/capacity:** Verified dated staged load: 4/8/12 concurrent synthetic users (3 workspaces, 20 s levels), 4,366 requests, 0 HTTP errors on 12-logical-CPU/30 GiB host; p95 API 383/458/723 ms, hybrid retrieval p95 up to 1.13 s, staged RSS max 5.12 GB, DB connections max 34, CPU BGE-M3 ~5.3 cores bottleneck. Single-node assumptions and limitations: no HA/failover, single Postgres/MinIO/Qdrant, local rate limits/metrics/audit spool, no pooler shipped, worker concurrency 2 tested, no multi-hour soak, large PDF/library, disk exhaustion, >12-user, production-scale backup/restore, multi-node or rolling-upgrade tests. Planning estimates documented as non-guarantees (core 4 vCPU/8 GB/40 GB; medium 12–16 vCPU/16–32 GB/100 GB). No scalability certification; post-v0.1.0 improvement plan covers capacity/soak, HA/DB pooling, horizontal scaling, embedding/worker scaling, accessibility manual/WebKit program.

---

## 6. Phase 6 — Release package and manifest inspection

Proposed manifest: [`V0.1.0-RELEASE-MANIFEST.md`](./V0.1.0-RELEASE-MANIFEST.md).

- **Target:** `v0.1.0`; qualification baseline exact commit `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`; release source commit is the final `main` commit containing this package after merge (exact SHA recorded before tag; no tag created). Proposed image tag `ghcr.io/mehdifeghhi/researchflow-app:0.1.0` + immutable `@sha256:<digest>` resolved only at authorized publication; current CI image ID `sha256:d80c465e...b9ae` is **not** a published digest. Local/Compose RC tag `researchflow-app:0.1.0-rc.1` remains pre-release-consistent; update/pin at final cut.
- **Versioning consistency:** tag vs image convention consistent (`v0.1.0` tag, `0.1.0` image tag+digest); root `package.json` intentionally versionless/private; internal `@paper-viewer/*`/`paper_viewer` names are legacy internal namespaces; release workflow version validation/tag check matches policy.
- **Release package inspection:** release notes and changelog updated to current status/baseline and CONDITIONAL GO package references; installation/production config/security/known-limitations sections checked; `.env.example`/`deploy/env/production.env.example` corrected in PR #56; `LICENSE` AGPL-3.0 present and matches OCI label; **no standalone third-party notices file exists** — README acknowledgements + SPDX SBOM retained; legal/third-party notice assembly is **PENDING HUMAN APPROVAL** before public distribution. `SECURITY.md` private-reporting wording updated (enabled).
- **Build reproducibility/provenance gaps documented:** Node base pinned by digest, Actions SHA-pinned, lockfile frozen, Qdrant asset SHA-256 pinned, Hermes deterministic image lock; but runtime `apt-get upgrade` refreshes Debian packages (image IDs/finding sets can vary across rebuilds), some service bases/requirements tag/range-pinned, no automated SHA-256 artifact checksum manifest and no cryptographic build provenance/attestation. Manifest defines minimum manual checksum/provenance requirements and marks attestation/automation **DEFERRED**. No fabricated checksums/digests.
- **Explicitly disabled capabilities:** Agent, optional embedding profile by default, external-search/SearXNG profile, hosted/paid LLM/embedding, Resend/external SMTP relay config, website Chromium renderer, Docling sidecar (not bundled), Semantic Scholar, Agent gateway/proxy/OCI runtime in release profile.
- **No tag/GitHub Release/registry/public deployment was created.**

---

## 7. Phase 7 — Release governance deliverables

All eight documents are in `docs/reports/release-governance/` and use the five status categories consistently:

1. [`RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md`](./RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md) — this report
2. [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) — ACC-01/ACC-02 reassessment and human approval record
3. [`EXTERNAL-INFRASTRUCTURE-READINESS.md`](./EXTERNAL-INFRASTRUCTURE-READINESS.md) — REL-01 public exposure specification
4. [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](./DISASTER-RECOVERY-AND-MONITORING-PLAN.md) — REL-02/REL-03 operational plan
5. [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md) — REL-04/REL-05 audit and future Agent qualification plan
6. [`ACCESSIBILITY-AND-SCALABILITY-SCOPE.md`](./ACCESSIBILITY-AND-SCALABILITY-SCOPE.md) — REL-06/REL-07 scope boundaries and post-v0.1.0 plan
7. [`V0.1.0-RELEASE-MANIFEST.md`](./V0.1.0-RELEASE-MANIFEST.md) — proposed release manifest, versioning/build/license/disclosure inspection
8. [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md) — formal gates, evidence checklist and human authorization sign-off

Existing active release docs updated to point at this authoritative package/current baseline (release notes, changelog, acceptance record baseline note, release decision note, governance policies, public deployment checklist, README status, security reporting wording) without rewriting dated historical reports or marking any human acceptance as signed.

---

## 8. Phase 8 — Final decision

# CONDITIONAL GO

**Scope of decision:** ResearchFlow `v0.1.0` is qualified as a **release-candidate package for the documented self-hosted, single-node, non-Agent Profile A scope**, with no open code-level blocker, all 9 required checks green on the verified baseline, clean dependency audit/security alerts, unchanged container policy PASS (0 CRITICAL / 10 HIGH with independently reassessed residual risk), documentation/consistency clean, and actionable specifications for external infrastructure, DR/monitoring, integrations/Agent, accessibility/scalability and release manifest.

**Why CONDITIONAL GO rather than GO:** the decision options require either all required release conditions satisfied (GO) or remaining conditions explicitly accepted by authorized humans (CONDITIONAL GO). Required human approvals remain unsigned (`ACC-01` all 10 findings, `ACC-02` 7 operational risks), public infrastructure/DR/monitoring are not provisioned or externally validated (`REL-01/02/03`), and release/publication authorization (`REL-10`) has not been granted. A technical agent cannot approve security risk acceptance or authorize publication on behalf of the project owner.

**Why not NO-GO:** no unresolved code defect or unmitigated critical/high application vulnerability was found; all 10 HIGH container findings are valid base-OS advisories with no fixed Debian bookworm package, low/very-low practical exploitability under the verified runtime posture, and evidence-based accept-with-conditions recommendations. Remaining conditions are human acceptance, operator provisioning, documented coverage/capacity limits, and optional/Agent capabilities kept disabled.

### Decisions requiring explicit human authorization

1. **Release manager:** sign ACC-01 (all 10 findings; accept/reject/conditions) and ACC-02 (7 items) in [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) §5; acknowledge REL-06/REL-07 scope and REL-08/REL-09 documented limitations; approve keeping REL-04 optional integrations and REL-05 Agent disabled.
2. **Operator + release manager (if public deployment intended):** authorize and execute REL-01 public host/DNS/public CA TLS/firewall/reverse-proxy/XFF/bootstrap-claim/external-scan checklist; provision and evidence REL-02 off-host encrypted backup, key custody, schedule, restore drills, RPO/RTO/retention approval; provision/test REL-03 external monitoring/pager/SIEM and approve thresholds/escalation; sign DR/monitoring records.
3. **Release manager/owner (separate publication decision):** sign [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md) §4/§5 selecting separately: create `v0.1.0` tag; run release workflow `publish=true` for GHCR image digest + GitHub Release; change public DNS/firewall/TLS and deploy publicly. **Current state: NOT AUTHORIZED — remain pre-publication.** Public deployment stays NO-GO until REL-01/REL-02/REL-03 are completed/evidenced; tag/release/registry publication remains unauthorized until §4 is signed.
4. **Human/legal review:** third-party notices assembly/acceptance before public distribution (manifest gap); release notes finalization with actual date/commit/GHCR digest; release asset SHA-256 checksums and provenance record at publication.

---

## 9. Validation of this milestone

- Documentation-only changes; no application code, security policy, exception file, ruleset or workflow modified.
- All new/updated Markdown links verified (link check executed before PR); `git diff --check` clean; English-only artifacts.
- Required PR checks (all 9) must pass before merge; final `main` required checks re-verified after merge (see handoff).
- Expensive deployment/load/browser tests were not repeated because no application behavior changed since the verified qualification baseline; current scan artifact, policy tests, audit, alert APIs, CI runs and repository state were rechecked.

**Non-claims:** this report does not certify public deployment readiness, does not accept security risks, does not grant release/publication/deployment authorization, does not claim marketplace/universal accessibility/cross-browser conformance, does not claim scalability/HA beyond tested scope, and does not claim external infrastructure or monitoring/DR is provisioned.
