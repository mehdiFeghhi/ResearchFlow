# ResearchFlow — Security and Residual Risk Assessment

**Date:** 2026-12-19
**Milestone:** Final Production Readiness & Release Rehearsal
**Assessment baseline:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`); fix PR #56 does not change application security logic, only deployment scripts/templates/docs. **Merged `main`:** `65591310825694befdf42d0865a6219f44429b44`.

> **Scope limit:** this reassessment re-verifies current GitHub alert state, the current-main container scan artifact, unchanged policies/exceptions, dependency audit, and the isolated rehearsal security controls. It does not re-run the full adversarial OCI sandbox suite or the prior 12-user performance suite; those remain recorded as dated evidence in earlier qualification reports. No public deployment or external network scan was performed.

---

## 1. Current GitHub and dependency security state

| Check | Observation on current main timeline | Result |
|---|---|---|
| Code scanning alerts | 0 open; historical inventory: 13 dismissed, 0 new/alerts reopened | **PASS** |
| Dependabot alerts | 0 open; historical: 1 dismissed, 3 fixed | **PASS** |
| Secret scanning alerts | 0 open | **PASS** |
| `pnpm audit --prod --audit-level high` | Clean (no high/critical production dependency findings) | **PASS** |
| Repository secret hygiene | Tracked files contain only `*.env.example` templates (no real env files); rehearsal log/evidence scan for 20 generated secret values found 0 leaks; GitGuardian check passed on PR #56 | **PASS** |
| Branch protection / ruleset | Ruleset `main-protection` active with 9 required contexts, strict up-to-date, PR required, deletion/non-fast-forward blocked; unchanged | **PASS** |
| Policy tests | `deploy/scripts/test_check_image_vulns.py` 6/6 pass (clean report, critical never excepted, wrong package/version mismatch, expired/invalid exception rejected, unexcepted high blocks, valid exception accepted) | **PASS** |
| Exceptions file integrity | `deploy/security/image-scan-exceptions.json` blob `b8b34f3456f9a635edb487fe5cef52e99ebc69c0` unchanged; all 10 entries owner `release-manager`, reviewBy `2027-03-31` | **PASS (unchanged)** |

---

## 2. Current-main container scan evidence

Artifact downloaded from Deployment smoke run `50502014102` on `ca01676`:

- Policy result: **PASS**
- Findings: **0 CRITICAL / 10 HIGH** — all 10 matching unchanged exceptions; **0 blocking**
- Image ID: `sha256:297a1d0830eabdaa545ae2d3e9315ba9dc2f17c7fa0dfdce01ecf2e4680812ed`
- Artifacts retained: `trivy-image.json`, `researchflow-app.spdx.json`, `image-scan-summary.txt`, `image-id.txt`
- Trivy base OS: Debian 12.15; `Status` values `fix_deferred` (6 packages) or `affected` (4 ncurses packages); no fixed version published by Debian bookworm at scan time.
- **PR #56 head (`3f9db53`) re-scan:** Deployment smoke run `50511867704` completed `success` on the PR head; artifact re-inspected: policy **PASS**, **0 CRITICAL / 10 HIGH** matching the same unchanged exceptions, 0 blocking; rebuilt image ID `sha256:0c2a1ca8d4f13beb3bbaabf679110b7d21d36901babed6556fe3eb202d08d8e6` (new ID from image rebuild, identical finding set — matches the documented CI behavior).
- **Merged `main` (`6559131`) re-scan:** Deployment smoke run `50512895365` completed `success`; artifact re-inspected: policy **PASS**, **0 CRITICAL / 10 HIGH** matching the same unchanged exceptions, 0 blocking; rebuilt image ID `sha256:ab8f75ea0b86328431f7c5bfd017fce3992d939f63ee49f02928dc037ace7245`.

---

## 3. Reassessment of all 10 HIGH container exceptions

No exception was suppressed, downgraded, modified, removed or extended. Each row states status, component, exploitability, existing mitigation, residual risk and whether it blocks release under current policy.

| # | CVE | Component (installed version) | Scan status | Exploitability in ResearchFlow container | Mitigation present | Residual risk | Release-blocking? |
|---|---|---|---|---|---|---|---|
| 1 | CVE-2026-91094 | `dpkg@1.21.23` (base OS) | HIGH / `fix_deferred` | Low: package manager not invoked by app/worker runtime; requires local execution invoking dpkg with crafted input | Non-root UID 1001, `cap_drop: ALL`, no `apt`/`dpkg` in runtime path, read-only/minimized runtime posture; exception owned by `release-manager`, reviewBy 2027-03-31 | Low residual; accepted risk under unchanged exception | **No** under unchanged policy; requires explicit release-manager acceptance (`ACC-01`) for public release authorization |
| 2 | CVE-2026-41992 | `gzip@1.12-1` | HIGH / `fix_deferred` | Low: gzip binary (in `gzip` package) is not invoked by Node/Prisma app or worker path | Non-root, cap-drop, minimal runtime path; unchanged exception | Low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 3 | CVE-2026-54369 | `libacl1@2.3.1-3` | HIGH / `fix_deferred` | Low: Node/Prisma runtime does not call libacl APIs directly; would require local code execution through a consumer | Non-root, cap-drop, no untrusted local process; unchanged exception | Low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 4 | CVE-2025-69720 | `libncursesw6@6.4-4` | HIGH / `affected` | Very low: no interactive terminal UI; app runs as non-interactive server/worker; would require malicious terminfo/input in a terminal context | No TTY interaction in production container, non-root, cap-drop; unchanged exception | Very low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 5 | CVE-2025-69720 | `libtinfo6@6.4-4` | HIGH / `affected` | Very low: same ncurses terminal-input class; no TTY path in runtime | No TTY, non-root, cap-drop; unchanged exception | Very low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 6 | CVE-2025-69720 | `ncurses-base@6.4-4` | HIGH / `affected` | Very low: terminal capability data only; not loaded by Node/Prisma server path | No TTY, non-root, cap-drop; unchanged exception | Very low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 7 | CVE-2025-69720 | `ncurses-bin@6.4-4` | HIGH / `affected` | Very low: terminal tools not invoked by runtime | No TTY, non-root, cap-drop; unchanged exception | Very low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 8 | CVE-2026-16742 | `libsystemd0@252.39-1~deb12u2` | HIGH / `fix_deferred` | Very low in container: systemd-homed/AppArmor-style issue outside container runtime; container does not run systemd PID 1 | Non-systemd container, non-root, cap-drop, no privileged host namespaces; unchanged exception | Very low residual for container; host exposure managed by host operator; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 9 | CVE-2026-16742 | `libudev1@252.39-1~deb12u2` | HIGH / `fix_deferred` | Very low in container: udev/device management not exercised in non-privileged container without device mounts | Non-systemd, non-privileged, cap-drop, no device passthrough; unchanged exception | Very low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |
| 10 | CVE-2026-9538 | `perl-base@5.36.0-7+deb12u4` | HIGH / `fix_deferred` | Low: Perl Archive::Tar issue not reachable from Node/Prisma runtime path; Perl not invoked by app/worker | Non-root, cap-drop, minimal runtime path; unchanged exception | Low residual; accepted under unchanged exception | **No** under policy; explicit acceptance required |

**Summary:** 10/10 HIGH findings remain unchanged; 0 CRITICAL; 0 unexcepted; policy gate PASS; exceptions remain owned by `release-manager` with review-by `2027-03-31`. None is release-blocking under the unchanged policy/exception set, but **all ten still require explicit release-manager acceptance (`ACC-01`) before public release authorization** — a prior exception entry is not treated as acceptance.

---

## 4. Security controls re-verified in the production rehearsal

| Control | Evidence | Result |
|---|---|---|
| Fail-closed production configuration | Weak `AUTH_SECRET` refused startup with `CRITICAL APPLICATION_CONFIGURATION_INVALID` and HTTP 500 | **PASS** |
| Authentication and sessions | Login works; bootstrap single-owner; second owner cannot be created; logout revokes only current session; password reset revokes prior sessions; old password rejected; reset/verify tokens single-use | **PASS** |
| Email verification gate | Unverified member cannot create workspace (`403 EMAIL_UNVERIFIED`); verification requires single-use token delivered over TLS SMTP | **PASS** |
| Tenant isolation | Non-member workspace API 404; owner cannot read foreign workspace 404; unauth PDF 401; cross-tenant PDF 404 | **PASS** |
| Server-side object storage access | Private PDF downloaded through authorized app route with matching SHA-256; no public/presigned URLs; MinIO app identity bucket-scoped; forbidden bucket/admin access denied | **PASS** |
| Service auth | Qdrant requires API key (unauth 401); embedding service requires API key (unauth 401); backup S3 identity read-only; restore S3 identity bucket-scoped | **PASS** |
| Agent disabled by default | `AGENT_ENABLED=false` → conversation create 404 `AGENT_DISABLED`; Compose remains non-Agent | **PASS** |
| Metrics exposure | `/api/metrics` 404 without bearer; 404 with cookie-only; 200 only with `METRICS_TOKEN` bearer | **PASS** |
| Admin boundary | Platform owner admin health 200; non-platform member 403 | **PASS** |
| TLS and proxy | TLS 1.3 local CA, HSTS/CSP/security headers, plain HTTP 400, XFF overwrite configured | **PASS (local CA)** |
| Structured security/error logging | Auth denials and storage failures logged as structured JSON with category/outcome/error classification; no secrets in logs | **PASS** |
| Secret non-leakage in production template | PR #56 fixed template that enabled embedding URL with empty key; startup now passes with documented lexical-only mode; email/trust-proxy/backup vars explicit | **PASS after PR #56** |
| Restore safety | Refuses live DB/live bucket; rejects tampered ciphertext; restores only to explicit isolated target identifiers | **PASS after PR #56** |
| Request body limits / PDF limits | Prior qualification verified upload size cap (`MAX_PDF_UPLOAD_MB=50`) and validation; unchanged in this milestone | **PREVIOUSLY VERIFIED, not re-run** |

---

## 5. Residual risks and accepted operational hazards

These are not new findings; they were previously documented and remain relevant.

| Risk | Category | Residual severity | Current control | Blocks? |
|---|---|---|---|---|
| Ten HIGH base-OS exceptions | Supply chain | High (scanner) / Low practical exploitability | Non-root, cap-drop, minimal runtime path, unchanged owned exceptions | Not under unchanged policy; acceptance required (`ACC-01`) |
| Unauthenticated `/bootstrap` claim-before-exposure | Operational | High if exposed before claim | Claim immediately on first boot before public exposure; single-owner only after claim; fail-closed documented | **Yes for public exposure until claimed** (`ACC-02`/`REL-01`) |
| Single-node in-process rate limits | Architecture | Medium | Auth rate limiting keyed by trusted client IP; reverse proxy must overwrite `X-Forwarded-For`; `TRUST_PROXY` documented | Requires operator proxy configuration; documented limitation |
| CSRF posture relies on `SameSite=Lax` + origin/JSON checks | Web security | Medium | Cookie SameSite=Lax; mutating routes check origin/content type; no cross-site token flows | Documented limitation (`ACC-02`) |
| Optional browser renderer `--no-sandbox` | Agent/optional | Low by default | Off by default; documented host prerequisites; not enabled in Profile A | Not enabled; Agent production not authorized (`REL-05`) |
| Legacy `/api/settings/*` workspace semantics | Compatibility | Low | Session-default workspace; documented; new UI uses workspace-scoped APIs | Optional follow-up (`REL-09`) |
| Backup/restore operator discipline & key custody | Operational | Medium–High | Encrypted artifacts, isolated restore guards, docs updated; production off-host/key custody/schedule still operator-owned | **Yes before relying on production DR** (`REL-02`) |
| Public host/TLS/firewall/external scan | Infrastructure | High for public deployment | Local TLS/header/XFF validated; public checklist exists | **Yes for public deployment** (`REL-01`) |
| External monitoring/pager/SIEM | Detection | Medium | Structured logs, health, bearer metrics, webhook notify script | Operator prerequisite (`REL-03`) |
| Hosted/paid LLM/embedding/SMTP/SearXNG/keyed providers | Integration | Medium | Disabled unless configured; local validated alternatives documented | **Yes for enabling the specific integration** (`REL-04`) |
| Agent production enablement | Feature risk | Medium | Disabled by default; host-native OCI prior qualification with capable model only | **Yes for enabling Agent** (`REL-05`) |
| WebKit/manual accessibility, >12-user/HA/soak | Coverage | Low–Medium | Documented scope from prior qualification | Not for documented scope; yes for broader claims (`REL-06`/`REL-07`) |

---

## 6. Security verdict

**PASS WITH DOCUMENTED LIMITATIONS — CONDITIONAL ON EXPLICIT ACCEPTANCE.**

- No new blocking vulnerability, secret exposure, auth bypass, tenant-isolation defect or policy weakening was found. The three defects fixed in PR #56 were deployment-configuration/operational-script issues (all fail-closed or availability-impacting, not privilege-isolation defects), each fixed with regression tests.
- The 10 HIGH container findings remain exactly as accepted/challenged before: unchanged policy, unchanged exceptions, 0 CRITICAL, 0 unexcepted. They are **not** suppressed or downgraded.
- Public release authorization still requires explicit ACC-01/ACC-02 acceptance by the release manager/owner and completion of public-deployment prerequisites (REL-01) plus operational readiness (REL-02/03) if production use is intended.
