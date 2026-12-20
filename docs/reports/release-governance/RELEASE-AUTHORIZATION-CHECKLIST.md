# ResearchFlow v0.1.0 — Release Authorization Checklist

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Release source commit:** final `main` commit containing this package after PR merge — record exact SHA below before tagging
**Document status:** **AUTHORIZED — TAG `v0.1.0`, GITHUB RELEASE AND GHCR IMAGE PUBLICATION AUTHORIZED 2026-12-20; PUBLIC PRODUCTION DEPLOYMENT NOT PERFORMED**

> **Recorded authorization (2026-12-20 UTC):** Release owner identity `mehdiFeghhi` accepted ACC-01 (all 10 container findings) and ACC-02 (all seven operational/security risks) with conditions and authorized annotated tag `v0.1.0`, public GitHub Release, and GHCR image publication via `.github/workflows/release.yml` (`publish=true`) for the verified final commit. Public DNS/TLS/firewall changes, production credentials, Agent/hosted-integration enablement and public production deployment remain **NOT AUTHORIZED / NOT PERFORMED**. This supersedes the 2026-12-19 pending-status rows below; final evidence is in [`V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`](../reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md).

> **Governance rule:** a green CI run or a completed document is necessary but not sufficient. Each gate below requires named human sign-off or recorded evidence; unchecked/unproven items are failures. No tag (`v0.1.0`), GitHub Release, container image publication, DNS/firewall/TLS change, production credential, Agent enablement or public deployment was created by the 2026-12-19 preparation milestone; the 2026-12-20 release execution is recorded separately in the final report.

---

## 1. Status legend

- **VERIFIED** — evidence exists on current main/CI/dated rehearsal.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — repo tooling exists; external infra/credentials not set up.
- **PENDING HUMAN APPROVAL** — requires named human decision/signature.
- **NOT VERIFIED** — no evidence; cannot be checked as complete.
- **DEFERRED TO FUTURE RELEASE** — not in v0.1.0 scope.

---

## 2. Gate summary and explicit dispositions

| Gate / condition | Disposition / current status | Evidence / reference | Required human action | Blocks public release? |
|---|---|---|---|---|
| Repository baseline (main sync, clean tree, no open PRs, 9 required checks) | **VERIFIED** | `bf882f92...` local=origin=remote; clean; CI `50514889652`, Deployment smoke `50514889642`, CodeQL `50514889702` all success on baseline; 0 open PRs; only docs pre-release tag `docs-walkthrough-2026-12` exists; no `v0.1.0` tag/release | Re-verify on exact final release commit after this package merges | **Yes until final commit checks green** |
| Container scan/policy gate | **VERIFIED** | Run `50514889642` artifact: policy PASS, 0 CRITICAL / 10 HIGH matching unchanged owned exceptions, 0 blocking; image ID `sha256:d80c465e07d36e3a84289ec277915ec681ccff001ccc426b64602b191e82b9ae`; exceptions blob `b8b34f...`; policy tests 6/6 | Re-verify artifact on exact release commit; no policy weakening | **Yes if policy fails or exception changes unreviewed** |
| Dependency audit / GitHub alerts / secret hygiene | **VERIFIED** | `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning alerts; secret scanning/push protection/private vulnerability reporting enabled; tracked env files only templates; no secrets in rehearsal logs/evidence | Recheck before publication; human confirms historical dismissed/fixed inventory seen | **Yes if new unaccepted high/critical or secret exposure** |
| ACC-01 — 10 HIGH container findings / 6 CVEs | **RECOMMENDED ACCEPT WITH CONDITIONS — PENDING HUMAN APPROVAL** | [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md) §3; no fixed Debian bookworm package available; low/very-low practical exploitability under non-root/cap-drop/loopback/minimal runtime; no false positives | Release manager signs global + per-finding acceptance/rejection in register §5.1 | **Yes — until explicit human acceptance** |
| ACC-02 — operational/security risk acknowledgments (7 items) | **PENDING HUMAN APPROVAL** | Register §4: bootstrap claim-before-exposure; renderer off/`--no-sandbox`; rate limits/XFF overwrite; CSRF SameSite; legacy settings; backup/DR operator duty; Agent disabled/prereqs | Release manager + operator sign §5.2; keep risky modes off | **Yes — until explicit acknowledgment; some items block public exposure independently** |
| REL-01 — public host/DNS/public CA TLS/firewall/proxy/bootstrap/external validation | **IMPLEMENTED SPEC ONLY — NOT VERIFIED / NOT PROVISIONED** | [`EXTERNAL-INFRASTRUCTURE-READINESS.md`](./EXTERNAL-INFRASTRUCTURE-READINESS.md) §3; prior loopback local-CA rehearsal only; no domain/credentials/resources invented | Operator executes checklist on authorized host and signs completion; release manager authorizes DNS/TLS/firewall changes separately | **Yes for public deployment/exposure**; not a code blocker for release artifact prep |
| REL-02 — off-host backup/DR, key custody, timers, drills, RPO/RTO | **IMPLEMENTED TOOLING — NOT EXTERNALLY PROVISIONED / PENDING HUMAN APPROVAL** | [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](./DISASTER-RECOVERY-AND-MONITORING-PLAN.md) §3; backup/restore verified on tiny fixture; off-host/schedule/key custody/drills/retention/RPO/RTO not operational | Operator provisions/verifies and signs §3.5; release manager approves retention/RPO/RTO | **Yes before relying on production DR**; not a blocker for artifact-only release if accepted operator prerequisite |
| REL-03 — external monitoring/alerting/uptime/resources/TLS/backup/security alerts/SIEM/pager | **IMPLEMENTED APP-SIDE — NOT EXTERNALLY PROVISIONED / PENDING HUMAN APPROVAL** | DR/monitoring plan §4; health/metrics/webhook verified locally; external uptime/disk/TLS/CPU/memory/queue/auth/migration/SIEM/pager missing/unprovisioned | Operator provisions/tests alerts and signs §4.4; release manager approves thresholds/targets | **Yes for production assurance without external monitoring**; not a blocker for artifact-only release if accepted operator prerequisite |
| REL-04 — optional/hosted integrations | **VERIFIED DEFAULTS — KEEP DISABLED / NOT LIVE-VALIDATED** | [`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md); Agent off; renderer off; Semantic Scholar off; embedding/external-search opt-in off; hosted/paid LLM/embedding/SMTP-Resend/SearXNG/keyed scholarly/Docling not live-validated; local vLLM/Ollama/BGE-M3/SMTP/OpenAlex validated dated | Release manager approves default-off scope; per-integration live validation before any enablement | **No for core Profile A; Yes for enabling affected integration** |
| REL-05 — Agent governance/future qualification | **VERIFIED DEFAULT DISABLED — KEEP DISABLED; SEPARATE FUTURE QUALIFICATION REQUIRED** | Governance doc §3.8/§6; `AGENT_ENABLED=false` code/template/Compose; rehearsal 404 `AGENT_DISABLED`; host-native OCI evidence dated only; hosted/larger models unvalidated; host cgroup/AppArmor limits documented | Release manager approves keeping disabled in v0.1.0; any future enablement requires separate plan execution + authorization | **No for v0.1.0 default release; Yes for enabling Agent** |
| REL-06 — accessibility/browser scope | **VERIFIED TESTED SCOPE; LIMITATIONS PENDING HUMAN ACKNOWLEDGMENT** | [`ACCESSIBILITY-AND-SCALABILITY-SCOPE.md`](./ACCESSIBILITY-AND-SCALABILITY-SCOPE.md) §2; Chromium 159+Firefox 151 automated/emulated, axe 0 violations/0 console errors, keyboard/RTL/touch emulation/reduced motion/forced-colors emulation; WebKit/manual screen reader/physical touch/real forced colors/zoom not verified; no universal certification | Human accepts documented scope or requires manual/WebKit validation before release | **No for documented scope; Yes for universal accessibility/cross-browser claims** |
| REL-07 — capacity/scalability scope | **VERIFIED TESTED SCOPE; LIMITATIONS PENDING HUMAN ACKNOWLEDGMENT** | Accessibility/scalability doc §3; 12 concurrent synthetic users/3 workspaces/20 s levels, 0 HTTP errors on 12-CPU/30 GiB host; CPU BGE-M3 bottleneck; no >12/HA/soak/large-data tests; single-node limits | Human accepts documented scope or requires additional capacity validation before release | **No within tested scope; Yes for larger/HA SLAs** |
| REL-08 — local Docker parity / container hardening / startup supervision / reproducibility gaps | **PARTIAL — DOCUMENTED LIMITATIONS / OPTIONAL HARDENING** | Final qualification & container governance: no local Docker daemon (CI authoritative); image IDs vary with apt upgrade; some service bases tag-pinned; embedding profile lacks explicit memory/PID limits; app/worker writable rootfs; invalid-config process linger needing supervisor timeout/restart; OS build non-reproducibility; no checksum/provenance automation | Operator/release manager accepts documented limitation or requires Docker-host parity/startup supervision; keep CI gates required; hardening/reproducibility/attestation deferred | **No if accepted; operational supervisor restart policy required** |
| REL-09 — legacy hygiene / governance options | **DEFERRED TO FUTURE RELEASE / OPTIONAL** | Legacy non-gated `private-pdf-workflow.spec.ts` selector ambiguity; legacy paper-chat HTTPS-provider requirement; legacy `/api/settings/*`; secret-scanning non-provider patterns/validity checks & `dependabot.yml` disabled; release workflow attestation/checksum automation and third-party notices file absent | Acknowledge as deferred/optional; do not present legacy paths as fully qualified; third-party notices legal review before public distribution (PENDING HUMAN APPROVAL) | **No for core Profile A; third-party notices/license review pending human for public distribution** |
| REL-10 — release/publication/deployment authorization | **PENDING HUMAN AUTHORIZATION — NONE GRANTED** | Release process §5/§6; this checklist §4; manifest proposed | Release manager/owner signs explicit separate authorization options in §4 and §5 | **Yes — no tag/Release/image/public deployment without this** |
| DOC-01 — README historical line / dated reports | **ACCEPTED HISTORICAL; LOW** | Final readiness doc consistency report; active docs link-clean; new governance package updates active status where needed | Optional future README historical refresh; do not rewrite dated reports | **No** |
| Deliverable completion / documentation links | **VERIFIED AT AUTHORING (TO RE-VERIFY AFTER PR)** | 8 release-governance docs; link check and `git diff --check` executed before PR; required CI checks must pass on PR and merged main | Maintainer merges docs PR after required checks; final main checks re-verified | **Yes until PR merged and final main green** |

**Every outstanding condition has an explicit disposition above.** No code-level blocker is open in the tested core Profile A scope. Remaining blockers to unconditional/public release are human acceptance/authorization (ACC-01/ACC-02/REL-10), public infrastructure/operations provisioning (REL-01/REL-02/REL-03), and keeping optional/Agent capabilities disabled (REL-04/REL-05). Under the release-decision options, the current recommendation is **CONDITIONAL GO** pending signed human acceptance; public deployment remains **NO-GO / NOT AUTHORIZED** until REL-01/REL-02/REL-03 are completed and evidenced.

---

## 3. Pre-tag / pre-publication evidence checklist

### 3.1 Repository and CI on final release commit (to be completed after PR merge)

- [ ] `git fetch origin --prune`; local `main` = `origin/main` = remote `main`; record exact release commit SHA here: `__________________________________`.
- [ ] Working tree clean; no untracked production secrets; existing user stash/state preserved.
- [ ] All 9 required contexts green on exact release commit: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python). Record CI/Deployment smoke/CodeQL run URLs.
- [ ] Ruleset `main-protection` active, 9 required contexts, strict up-to-date, PR/deletion/non-fast-forward protections; unchanged.
- [ ] `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning alerts; secret scanning/push protection/private vulnerability reporting enabled.
- [ ] Image-scan artifact on exact release commit: policy PASS, 0 CRITICAL, all HIGH exceptions owned/unexpired and human-accepted, 0 blocking; record image ID/SBOM/Trivy/summary paths.
- [ ] Exceptions file unchanged or reviewed/approved; policy tests 6/6; no suppression/downgrade.

### 3.2 Release package completeness

- [ ] Target version `v0.1.0`; exact final source commit recorded; no tag exists yet.
- [ ] `V0.1.0-RELEASE-NOTES.md` updated with publication date, exact commit, actual GHCR digest, verification references; draft notice replaced at publication.
- [ ] `CHANGELOG.md` `[0.1.0]` aligned with release notes; status/links current.
- [ ] Versioning consistency confirmed: Git tag `v0.1.0` ↔ image tag `0.1.0` + digest; Compose local RC tag decision recorded; no second version source introduced.
- [ ] Production config templates validated (`deploy/env/production.env.example`, `.env.example`); no secrets committed; startup fail-closed behavior documented.
- [ ] License `LICENSE` AGPL-3.0 present; OCI label matches.
- [ ] Third-party notices/legal review disposition recorded (assembly from SBOM/lockfile or explicit human acceptance); **PENDING HUMAN APPROVAL**.
- [ ] Release manifest exact commit/tag/digest/checksums completed in [`V0.1.0-RELEASE-MANIFEST.md`](./V0.1.0-RELEASE-MANIFEST.md) / authorization record; checksums SHA-256 computed for release assets; provenance run URL/commit/actor/timestamp recorded.
- [ ] Container reproducibility caveat acknowledged (runtime apt upgrade may change image ID/finding set on rebuild; re-scan every rebuild); no claim of byte-identical reproducibility.
- [ ] Disabled capabilities list verified in release notes/manifest: Agent, embedding profile default off, external-search/SearXNG off, hosted providers, renderer off, Docling optional/not bundled, Semantic Scholar off.

### 3.3 Security and operational acceptance

- [ ] ACC-01 explicit human acceptance/rejection signed in `SECURITY-RISK-ACCEPTANCE-REGISTER.md` §5.1 (all 10 findings).
- [ ] ACC-02 explicit human acknowledgments signed in register §5.2 (all 7 items); operator controls/proxy overwrite/claim-before-exposure documented.
- [ ] REL-04/REL-05 decisions signed: keep optional/Agent disabled in v0.1.0.
- [ ] REL-06/REL-07 scope limitations acknowledged by authorized human.
- [ ] REL-01 public deployment checklist executed on authorized host (if public deployment requested) with evidence/timestamp; **NO public deployment authorization implied by artifact release**.
- [ ] REL-02 DR plan items completed/verified or explicitly accepted as operator prerequisite; off-host restore drill recorded.
- [ ] REL-03 monitoring/alerts configured/tested or explicitly accepted as operator prerequisite; pager/SIEM destination validated.
- [ ] Support/incident contacts, escalation and rollback procedure recorded.

---

## 4. Explicit publication authorization (recorded 2026-12-20)

Select each authorization separately. No box is pre-checked. A signature grants only the checked action; public deployment remains separate from artifact publication.

- [x] **Authorized to create annotated Git tag `v0.1.0`** on exact verified release commit (recorded in [`V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`](../reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md)).
- [x] **Authorized to run `.github/workflows/release.yml` with `version=0.1.0`, `notes_file=docs/release/V0.1.0-RELEASE-NOTES.md`, `publish=true`** to publish `ghcr.io/mehdifeghhi/researchflow-app:0.1.0` + digest and create GitHub Release `v0.1.0` with SBOM/scan/summary/image ID/digest assets.
- [x] **Authorized to publish container image to GHCR/registry** (same action as workflow publish): `ghcr.io/mehdifeghhi/researchflow-app:0.1.0` + immutable digest.
- [ ] **Authorized to change public DNS/TLS/firewall and deploy publicly** on host/domain: ______________________ (requires REL-01/REL-02/REL-03 completed/evidenced and operator sign-off; separate from tag/release) — **NOT AUTHORIZED / NOT PERFORMED**.
- [ ] **Agent/hosted-integration enablement** — **NOT AUTHORIZED**.

**Conditions/restrictions on authorization:** ACC-01/ACC-02 accepted with the operator conditions recorded in `V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`; public production deployment and DNS/TLS/firewall changes excluded; Agent remains disabled.
**Release manager/owner:** `mehdiFeghhi` (release-owner identity) **Date (UTC):** 2026-12-20 **Reference:** explicit release-session authorization recorded in final report; no handwritten signature fabricated.

---

## 5. Sign-off record

| Role | Named person | Decision / conditions | Date (UTC) | Signature / reference |
|---|---|---|---|---|
| Release manager (required) | __________________ | `[ ]` Approve tag/Release/registry as checked in §4 / `[ ]` Reject / `[ ]` Defer | __________ | __________________ |
| Security reviewer (required for ACC-01/ACC-02) | __________________ | `[ ]` Concur with security register / `[ ]` Conditions: ____________ | __________ | __________________ |
| Engineering reviewer (required for technical gates) | __________________ | `[ ]` Technical gates verified / `[ ]` Conditions: ____________ | __________ | __________________ |
| Operator (required for public deployment & REL-01/02/03) | __________________ | `[ ]` Public checklist/DR/monitoring complete / `[ ]` Accepted operator prerequisites / `[ ]` N/A (no public deployment) | __________ | __________________ |
| Project owner (if separate from release manager) | __________________ | `[ ]` Authorized / `[ ]` Rejected | __________ | __________________ |

**Recorded outcome / final decision:** ____________________________________________________________

**Post-publication verification (to execute only if authorized):**

- [ ] Tag/GitHub Release point to exact release commit and intended assets; `image-digest.txt` digest resolves on GHCR; SBOM/scan/summary/image ID/digest attached.
- [ ] Clean environment can pull/start documented configuration; `/api/health` healthy; migrations idempotent; bootstrap claim-before-exposure verified; public TLS/headers/redirect/ports/header validation recorded; backup/restore still works; rollback to previous immutable digest where applicable.
- [ ] Public deployment remains a separate operator action; no automatic public deployment occurs from the release workflow.

---

## 6. Current state statement

- **Technical/artifact qualification:** complete for documented self-hosted Profile A; final candidate validated in the v0.1.0 release-readiness follow-up and exact-commit CI/scan evidence recorded in `V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`.
- **Public-deployment readiness:** **NOT VERIFIED / NOT PERFORMED** (REL-01/REL-02/REL-03 operator provisioning pending).
- **Human risk acceptance:** **ACCEPTED WITH CONDITIONS — 2026-12-20** (ACC-01/ACC-02 recorded).
- **Tag/GitHub Release/registry:** **AUTHORIZED 2026-12-20 and executed on the verified final commit** (see final report).
- **Public production deployment:** **NOT PERFORMED — INFRASTRUCTURE NOT PROVISIONED / NOT AUTHORIZED**.
