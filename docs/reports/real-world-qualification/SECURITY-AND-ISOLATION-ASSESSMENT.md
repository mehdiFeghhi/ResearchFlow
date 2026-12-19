# ResearchFlow — Security and Multi-Tenant Isolation Assessment

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase D
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Isolated loopback staging deployment (TLS proxy, PostgreSQL, MinIO, Qdrant, embedding, SMTP, vLLM/Agent isolation instance).
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — no new exploitable code-level vulnerability was identified in tested scope; 51/51 functional security/isolation checks, 51/51 adversarial OCI sandbox checks, and app-level abuse-rate-limit checks passed. Accepted container HIGH exceptions (10) remain unchanged and unexpired; local Docker inspection and hosted-provider/public-host security remain limitations.

---

## 1. Scope and method

Fresh tests were executed against the deployed staging stack, not only static or CI analysis:

- **Authentication:** signup, verification, login, logout, password reset, session expiry, revocation, concurrent sessions, rate-limit/abuse controls, constant-response checks.
- **Authorization/IDOR:** tenant boundaries, workspace roles, PlatformAdmin separation, document/file permissions, library scope gates, journey/task/report ownership, background ownership context, Agent gateway/tool authorization.
- **Infrastructure:** service bindings, MinIO/Qdrant/embedding/PostgreSQL auth and policies, proxy trust/XFF overwrite, TLS configuration, CSRF/cookie flags/CORS, request/file limits, secret handling, log/response leakage, audit trail, container hardening definitions and fresh CI image scan.
- **Safe non-destructive testing only:** synthetic users/documents in isolated disposable staging resources; no real researcher data, no production data, no destructive external probes.

---

## 2. Container vulnerability reassessment

Fresh scan evidence from required CI **Deployment smoke** on the verified baseline `main` `b82c541` (run `50398949947`, job `Build, SBOM and scan the application image` succeeded; image ID `sha256:8a6b769a953d1542fa0c5b8d5e2d82fcbcd35b050fae7491140b48396d0548a0`; Trivy `0.70.0`, scan timestamp `2026-12-18T22:15:21Z`):

| Metric | Result |
|---|---|
| Policy result | **PASS** |
| CRITICAL | **0** |
| HIGH | **10** (all matching the existing individually owned exceptions) |
| Accepted HIGH exceptions | **10** |
| Blocking findings | **0** |
| Exceptions modified/suppressed? | **No** — `deploy/security/image-scan-exceptions.json` unchanged |
| SBOM | SPDX retained in CI artifact `researchflow-app-sbom` |
| Exception policy unit tests | `python3 deploy/scripts/test_check_image_vulns.py` → **6 tests OK** |

The ten HIGH findings are the same Debian 12.15 base-image findings recorded in the prior security acceptance: `CVE-2026-91094` (`dpkg`), `CVE-2026-41992` (`gzip`), `CVE-2026-54369` (`libacl1`), `CVE-2025-69720` (`libncursesw6`, `libtinfo6`, `ncurses-base`, `ncurses-bin`), `CVE-2026-16742` (`libsystemd0`, `libudev1`), and `CVE-2026-9538` (`perl-base`). Owner `release-manager`, review-by `2027-03-31`. No fixed Debian bookworm package was available in the fresh scan for these entries; the exceptions were not widened or hidden. Runtime reachability remains bounded by non-root UID 1001, dropped capabilities, no-new-privileges, no package manager, and loopback-only app binding; residual risk remains and requires release-manager acknowledgment.

Dependency audit: `pnpm audit --prod --audit-level high` with Node 24.24.0/pnpm 10.30.3 returned **No known vulnerabilities found**. GitHub API reported **0 open code-scanning alerts** and **0 open Dependabot alerts** at audit time. `git ls-files` check found no tracked `.env`, `.pem`, or `.key` files (only `.env.example`).

---

## 3. Authentication validation

| Check | Result | Evidence |
|---|---|---|
| Signup generic response / no enumeration | **PASS** | New and duplicate signup returned HTTP 202 `{"status":"accepted","verificationRequired":true}`; duplicate returned no session cookie. Known vs unknown forgot-password both returned 303 `state=sent`; unknown address created 0 mails. |
| Email verification | **PASS** | Verification email delivered over STARTTLS+AUTH TLS SMTP (4,151 bytes, `tls:true`, `authed:true`); token verified status `verified`; replay `already_verified`; invalid token HTTP 400 `invalid`; unverified user blocked from workspace creation (403 `EMAIL_UNVERIFIED`); verified user created workspace 201. |
| Login | **PASS** | Valid login 303 + cookie; invalid credentials redirect generic `error=invalid`; multiple concurrent sessions supported. |
| Logout | **PASS** | POST logout returned redirect and revoked only the current session: its cookie became 401 while independent session stayed 200. |
| Password reset | **PASS** | Reset email delivered over TLS SMTP (3,943 bytes, `tls:true`); reset succeeded 303 `reset=done`; token single-use (replay `error=invalid`); all previous sessions revoked (401/401); old password rejected; new password accepted. |
| Session expiration | **PASS** | Session row expiry set in the past (UTC) → request rejected 401; fresh login worked. Token envelope expiry is also enforced in code (tested via existing suites). |
| Session revocation | **PASS** | Platform admin revoke on target user returned 200 `revokedCount=4`; both target sessions became 401; target could re-login (303). |
| Concurrent sessions | **PASS** | Multiple sessions for the same account remained independently valid; logout/reset semantics verified. |
| Authentication abuse controls | **PASS WITH LIMITATION** | Signup limiter: 10 allowed then 11th → 429. Login account limiter: 10 failed attempts allowed then 11th/12th → 429, correct password while limited also 429. IP limiter with spoofed rotating `X-Forwarded-For`/`X-Real-IP`: 50 attempts processed, first 429 at attempt 51; valid login while IP-limited 429. Restarting the app cleared the in-process limiter (accepted single-node in-process design `ACC-02`). |

Cookie attributes observed on signup/login: `Secure; HttpOnly; SameSite=lax; Path=/; Max-Age=2592000` (30 days). No permissive CORS: `OPTIONS` preflight with `Origin: https://evil.example` returned 204 without `Access-Control-Allow-Origin`. CSRF remains based on `SameSite=Lax` plus same-origin form/JSON routes (accepted limitation `ACC-02`; no per-request CSRF token added).

---

## 4. Authorization and multi-tenant isolation validation

Functional suite result: **51/51 checks passed** (`security-report.json` evidence, no failures).

| Area | Result | Evidence |
|---|---|---|
| User / workspace isolation | **PASS** | Non-member access to `/api/w/:ws`, tasks, paper processing, private file, retrieval, journey snapshot, library resource, website detail all returned 404. Foreign paper processing/file responses were byte-identical to random-UUID missing-resource responses. Cross-workspace retrieval denied 404. |
| Workspace roles | **PASS** | Member: member list 403, workspace rename 403, workspace provider create 403, audit 403, edit another's task 403, edit another researcher's journey path 403. Admin: member list 200, workspace rename 403 (owner-only), edit other researcher's path 403. Owner: rename 200, audit 200, edit member task 200. |
| PlatformAdmin separation | **PASS** | Workspace owner calling `/api/admin/overview`, `/api/admin/users`, or admin session revoke received 403; platform admin session received 200 for overview/users/audit. Workspace owner role never implied platform admin. |
| Task ownership | **PASS** | Members create tasks; member editing owner-created task 403; owner editing member task 200; updated priority persisted (`HIGH`). |
| Journey ownership/shared semantics | **PASS** | Path visible in workspace snapshot and readable by other members; admin/other member mutation 403; path owner update 200; canonical PAPER node links to shared `/library/...`; outsider sees 404. |
| Document / private object access | **PASS** | Private PDF route authorizes through session + workspace membership/canonical library access before reading storage; workspace owner download 200 (1,323 bytes), outsider 404, non-member workspace 404; no storage URL returned to clients. |
| Library resource scope gate | **PASS** | Workspace resource readable by members (200), hidden from outsider (404); server-side `changeAccessScope` to `PRIVATE` rejected **409 `SCOPE_UNAVAILABLE`**; stored scope remained `WORKSPACE`. |
| Background worker context | **PASS** | `DocumentVersion.workspaceId`, `BackgroundTask.createdById` and Qdrant payloads matched the uploading workspace/member; retrieval validated citations against canonical PostgreSQL rows only. |
| Error non-leakage | **PASS** | Denied responses contained no secrets or stack traces; application/worker logs checked for 9 tested secret values → 0 leaked. Audit events for workspace mutations recorded and visible only to owner/platform admin through authorized endpoints. |
| Agent-specific isolation (isolated Agent instance) | **PASS** | 15/15 cross-user/workspace checks: sandbox A/B tokens isolated (cross-token 401, forged/no-token 401, cross-run 404), user B cannot read/create A workspace agent/conversations/runs, B workspace has 0 A chunks. Tool Gateway/LLM Proxy: unauth/wrong token 401, unknown tool 404, missing session_id 400, cross-session denied. Adversarial OCI isolation: **51/51 PASS** (namespaces, Landlock ABI7, seccomp 2, caps 0, NoNewPrivs, read-only rootfs, blocked host/Ollama/Postgres/internet/NAT, port-prefix egress allowlist 403, resource limits, kill/re-provision, missing-rootfs fail-closed). |

---

## 5. Infrastructure security validation

| Area | Result | Evidence |
|---|---|---|
| Network segmentation / exposure | **PASS** | All staging services loopback-only (`127.0.0.1`, MinIO also `::1`); LAN probes to host interface ports 3300/18443/19000/16333/18001/15432 all connection-refused. Compose publishes only `127.0.0.1:3000`; internal services/search networks defined without published ports. No public deployment created. |
| MinIO authorization | **PASS** | Anonymous HTTP access to `/`, bucket root and bucket listing → 403 AccessDenied. App identity can read/write only configured bucket (`rf-rwq-pdfs`); ListBuckets returns only authorized bucket; PutObject to another bucket → 403. Backup identity GetObject allowed; PutObject/DeleteObject → 403. Root identity used only for provisioning, never passed to app. |
| Qdrant authorization | **PASS** | Unauthenticated `/collections` and wrong API key → 401; correct key 200; CORS disabled. |
| Embedding authorization | **PASS** | `/health` intentionally public readiness metadata; `/v1/embeddings` without/wrong key → 401, model mismatch 422, empty input 400; authorized request returned 1024-dim vector. |
| PostgreSQL authorization | **PASS** | Wrong password rejected `password authentication failed`; app connects with dedicated role/password; isolated cluster only loopback. |
| Reverse-proxy trust / header overwrite | **PASS WITH OPERATOR DUTY** | Staging Apache overwrote `X-Forwarded-For`; rotating spoofed headers could not bypass IP rate-limit bucket (429 at attempt 51). Production requires same overwrite; `TRUST_PROXY=true` only behind such proxy. |
| TLS / HSTS / CSP / security headers | **PASS (local CA)** | TLSv1.3, local CA verified, HSTS 1 year includeSubDomains, nonce+strict-dynamic CSP, frame-ancestors none, XFO DENY, nosniff, referrer/permissions policy. Public CA certificate issuance/expiry monitoring not available. |
| Request/upload limits | **PASS** | 20 KB auth JSON → 413; non-PDF/missing PDF → 400; Apache LimitRequestBody 60 MB; `MAX_PDF_UPLOAD_MB=50`; reverse-proxy body limit configuration is operator-owned. |
| Sensitive endpoint exposure | **PASS** | `/api/metrics` unauth/wrong bearer → 404, correct bearer 200 with bounded gauges/counters and no secret shapes; `/api/health` minimal (`status`, `checks` only, no dependency URLs); admin APIs require platform admin; workspace audit owner-only. |
| CSRF posture | **PASS WITH LIMITATION** | HttpOnly/Secure/SameSite=Lax cookies, same-origin routes, no permissive CORS, POST used for state changes; no per-request CSRF token (accepted `ACC-02`). |
| Secret handling | **PASS** | Generated staging secrets in mode-0600 files outside Git; only `.env.example` tracked; reports/logs/screenshots contain no secrets; KEK/passphrase separate; app startup rejected root MinIO identity and placeholder/weak secrets. |
| Container permissions | **PASS WITH LIMITATION (CI-verified)** | Dockerfile non-root UID 1001; Compose `cap_drop: ALL`, `no-new-privileges:true`, app loopback port, worker no ports, read-only rootfs for external-search; local Docker absent so not locally inspected with `docker inspect`; required CI image/Compose smoke passes. |
| Logging / audit | **PASS WITH LIMITATION** | Structured JSON logs with redaction, audit trail append-only and visible by role, audit spool pending metric; no live SIEM forwarder/log alerting configured. |

---

## 6. Vulnerability findings and accepted exceptions

### New findings in this milestone

No new exploitable application-level vulnerability was identified. Observations accepted/documented for release-manager awareness:

1. **10 Debian HIGH container exceptions** remain under `ACC-01` (owner `release-manager`, review-by 2027-03-31). Fresh scan found no new HIGH/CRITICAL and no fixed versions; they still require explicit release-manager acceptance before unconditional publication.
2. **Accepted operational/security risks `ACC-02`** remain: `/bootstrap` claim-before-exposure, optional website Chromium `--no-sandbox` off by default, single-node in-process rate limiting + proxy XFF-overwrite duty, CSRF via SameSite=Lax, legacy `/api/settings/*` session-default workspace, and Agent host-native OCI prerequisites.
3. **Single-node rate limiting** is resettable by restart and not shared across replicas; horizontal scaling requires edge/shared rate limiting.
4. **Startup invalid-config process lifetime observation:** invalid production configs were refused with explicit log errors, but the Next process stayed alive until externally terminated in the timeout test (no normal service). Supervisors should enforce startup timeouts.
5. **No public-host security validation** (public CA TLS scan, DNS, firewall, external reverse proxy) was possible because no authorized public deployment environment exists.

The ten accepted container exceptions were not silently converted into passes; they remain explicit conditions for publication.

---

## 7. Conclusion

Fresh end-to-end security testing against the isolated staging deployment found strong authentication, session isolation/revocation, tenant/role boundaries, private object authorization, gateway/Agent sandbox isolation, and fail-closed service auth. No new blocking code defect was found. Publication still requires release-manager acknowledgment of the ten unexpired container HIGH exceptions and accepted operational risks, plus operator/public-host configuration duties.
