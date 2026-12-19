# ResearchFlow v0.1.0 — External Production Infrastructure Readiness

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Condition addressed:** REL-01 (public exposure) plus infrastructure inputs to REL-02/REL-03
**Applies to:** Profile A — self-hosted, single-node, non-Agent (`AGENT_ENABLED=false`)
**Document status:** **SPECIFICATION ONLY — PUBLIC INFRASTRUCTURE NOT PROVISIONED OR VALIDATED**

> **No fabricated infrastructure:** no domain, DNS record, public IP, TLS certificate, firewall rule, cloud resource, credential or proxy configuration was created or invented by this milestone. Placeholders such as `<public-hostname>` are operator-supplied values. No external infrastructure change was made.

---

## 1. Status legend

- **VERIFIED** — evidenced on current main via CI, isolated rehearsal or static configuration inspection.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — feature/script exists in repo, but external production infrastructure is not set up.
- **PENDING HUMAN APPROVAL** — requires named human authorization/sign-off.
- **NOT VERIFIED** — no evidence on a real public host.
- **DEFERRED TO FUTURE RELEASE** — planned follow-up.

---

## 2. What is already verified vs what must be provisioned

| Control area | Repository / isolated evidence | Public-host status |
|---|---|---|
| Application binds loopback only in Compose | `docker-compose.prod.yml`: app publishes `127.0.0.1:3000:3000`; worker/DB/MinIO/Qdrant/embedding/SearXNG publish no host ports (static config verified; CI Compose smoke passes) — **VERIFIED (CI/static)** | Host firewall/proxy not provisioned — **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| TLS reverse-proxy behavior | Isolated Apache TLS 1.3 rehearsal with local CA verified HSTS/CSP/security headers, plain HTTP 400, XFF overwrite configured — **VERIFIED (local CA only)** | Public CA issuance, DNS, external TLS scan — **NOT VERIFIED** |
| App auth/tenant/private storage boundaries | Isolated rehearsal: session revocation, email verification, password reset, workspace isolation 404, private PDF auth, auth-failure structured logs — **VERIFIED** | Public reachability/exposure validation — **NOT VERIFIED** |
| Fail-closed config validation | Weak `AUTH_SECRET` refused startup; template-derived config valid after PR #56 — **VERIFIED** | Real production secret generation/rotation — **PENDING HUMAN/OPERATOR** |
| Container vulnerability policy | Current main scan artifact: policy PASS, 0 CRITICAL / 10 unchanged HIGH exceptions, 0 blocking — **VERIFIED** | Human ACC-01 acceptance — **PENDING HUMAN APPROVAL** |
| Email delivery | Local TLS STARTTLS+AUTH SMTP verified; `file` outbox is non-production only — **VERIFIED (local SMTP)** | Real external SMTP/Resend relay configuration & delivery test — **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Backup/restore tooling | Encrypted 6-artifact backup and isolated restore verified on loopback fixture — **VERIFIED (fixture)** | Off-host destination, timer installation, key custody — **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |
| Monitoring endpoints | `/api/health`, bearer `/api/metrics`, structured logs, audit spool, webhook `notify.py` scripts — **VERIFIED** | External uptime/resource/cert/SIEM/pager — **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** |

---

## 3. Public exposure specification (REL-01)

### 3.1 Authorization preconditions (PENDING HUMAN APPROVAL)

- [ ] Written authorization exists from the repository owner/release manager for the target host, public hostname/DNS changes, public CA certificate issuance, firewall changes and public exposure.
- [ ] Named operator + rollback/incident contact recorded.
- [ ] No production credentials committed to Git, placed in build args/layers/reports or shared in tickets.
- [ ] ACC-01/ACC-02 human acceptance signed in [`SECURITY-RISK-ACCEPTANCE-REGISTER.md`](./SECURITY-RISK-ACCEPTANCE-REGISTER.md).
- [ ] Every completion row in [`RELEASE-AUTHORIZATION-CHECKLIST.md`](./RELEASE-AUTHORIZATION-CHECKLIST.md) has an evidence reference/timestamp; unchecked/unproven items are failures.

### 3.2 Host prerequisites

| Requirement | Specification | Verification method | Status |
|---|---|---|---|
| OS/architecture | Linux x86_64, patched, Ubuntu-class or compatible; time-synchronized via NTP | `uname -a`, `timedatectl`/chrony status | **NOT VERIFIED** |
| Container runtime | Docker Engine 24+ with Compose v2 for the supported Compose profile (CI-verified); host-native systemd path only if operator selects documented alternative | `docker version`, `docker compose version` recorded | **NOT VERIFIED on public host** |
| Capacity planning | Core stack planning estimate 4 vCPU / 8 GB RAM / ~40 GB disk; CPU BGE-M3 embedding adds ~2–4 GB RAM + ~2.3 GB model files and benefits from >=6–8 cores or GPU/remote embedding; measured staging was 12 logical CPU / 30 GiB host for up to 12 concurrent synthetic users (20 s levels) | Capacity review recorded; monitoring configured | **NOT VERIFIED (planning estimate, not benchmark)** |
| Host hardening | Host firewall default-deny; only required inbound ports; patched kernel/systemd; no untrusted sibling workloads on same host; disk/inode capacity monitored; supervisor restart policy with startup timeout | Host audit record | **NOT VERIFIED** |
| Supervisor behavior | App/worker `restart: unless-stopped`; operator configures startup timeout/restart handling because an invalid-config Next.js process can linger until terminated (observed behavior) | Supervisor config + test restart | **IMPLEMENTED (Compose restart policy) — NOT EXTERNALLY PROVISIONED** |

### 3.3 Domain and DNS requirements (operator-supplied; none created here)

- [ ] Choose an operator-owned public hostname `<public-hostname>` (placeholder; not specified by this milestone). Prefer a dedicated origin/hostname not shared with untrusted sibling applications (CSRF `SameSite=Lax` residual, ACC-02.4).
- [ ] Publish A (IPv4) and/or AAAA (IPv6) DNS record(s) for `<public-hostname>` pointing to the authorized public ingress IP; no wildcard requirement; manage TTL for ACME/renewal.
- [ ] Verify resolution from an external network (`dig +short A <public-hostname>`, `dig +short AAAA <public-hostname>`) and match to the authorized host.
- [ ] Ensure DNS provider account is secured (MFA, least privilege); no DNS API credentials stored on the ResearchFlow host unless required by a reviewed ACME DNS-01 workflow.
- [ ] Configure CAA records only if the chosen CA requires them; do not claim CA authorization exists until issued.
- [ ] **DNS record not created; public DNS not verified.**

### 3.4 Public CA TLS requirements

- [ ] Issue a certificate from a publicly trusted CA (for example ACME HTTP-01/TLS-ALPN-01/DNS-01 via operator-chosen tooling) for `<public-hostname>`; a local/self-signed CA is **not** sufficient for public deployment.
- [ ] Configure automated renewal and reload; confirm renewal path works before enabling public traffic.
- [ ] Configure external certificate-expiry monitoring and alerting (recommended thresholds: 30/14/7 days remaining; failure of renewal; chain/hostname mismatch).
- [ ] TLS policy: TLS 1.2 and 1.3 only (prefer 1.3); strong cipher suites; disable SSLv3/TLS 1.0/1.1; HSTS `max-age=31536000; includeSubDomains` observed from the public HTTPS origin (consider preload only after reviewing operational commitment).
- [ ] Verify externally with `openssl s_client -connect <public-hostname>:443 -servername <public-hostname>` and an external TLS scanner; record chain, protocol, expiry, HSTS.
- [ ] Protect private keys (mode 0600 or secret store, not in Git/backup except encrypted config with separate key custody); define rotation procedure.
- [ ] **Not issued or verified.**

### 3.5 Reverse proxy requirements

The proxy is operator-selected (e.g. the operator's existing TLS reverse proxy); repository docs do not prescribe a single proxy product and no proxy infrastructure was provisioned. Required observable behaviors:

- [ ] Terminate public TLS and forward to `127.0.0.1:3000` with correct public `Host` and `X-Forwarded-Proto: https`; do not expose port 3000 directly.
- [ ] **Overwrite** any client-supplied `X-Forwarded-For`/`X-Real-IP` (do not trust or append untrusted values on the client-facing side); set `TRUST_PROXY=true` only behind this proxy and `false` otherwise. Test with rotating spoofed headers against rate limiting.
- [ ] Set `APP_URL=https://<public-hostname>`, production `RESEARCHFLOW_DEPLOYMENT_MODE=production`, keep `SESSION_COOKIE_SECURE=true` (default production); do not disable secure cookies.
- [ ] Request body limit compatible with `MAX_PDF_UPLOAD_MB` (default 50 MB); staging used 60 MB; reject oversized auth JSON. Do not allow request smuggling/ambiguous headers; preserve only reviewed forwarding headers.
- [ ] Timeouts accommodate long-lived SSE if ever enabled; default core profile has bounded requests. Set reasonable connect/read timeouts and header size limits for untrusted clients; no proxy caching of authenticated API responses.
- [ ] Do not add permissive CORS headers; preserve app CSP/security headers (`nonce` + `strict-dynamic`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, HSTS).
- [ ] Redirect HTTP (port 80 if opened for ACME/redirect) to HTTPS with 308/301; accept ACME challenge paths only if using HTTP-01.
- [ ] Restrict or protect operational endpoints at the proxy where appropriate: `/api/metrics` requires bearer `METRICS_TOKEN` (returns 404 otherwise; still restrict to monitoring network where possible); `/api/cron/*` requires `CRON_SECRET` (404 unset); `/api/admin/*` requires platform admin auth (not IP-restricted by app); `/api/health` may be exposed read-only for external uptime monitoring without secrets.
- [ ] Protect `/bootstrap` until claimed (see §3.7); do not expose the unclaimed instance publicly, even briefly.
- [ ] **Proxy not configured for public traffic; only isolated local-CA rehearsal evidence exists.**

### 3.6 Firewall and traffic matrix

| Direction | Source → destination | Protocol/port | Required? | Notes |
|---|---|---|---|---|
| Inbound | Internet/LAN → public ingress `<public-hostname>` | TCP 443 | Required for public access | Only public ingress is the reverse proxy; app remains on loopback. |
| Inbound | Internet → ingress | TCP 80 | Optional | Only if needed for ACME HTTP-01 and/or HTTP→HTTPS redirect; otherwise keep closed. |
| Inbound | Management network/VPN → host | TCP 22 (SSH) or host admin channel | Operator-defined | Restrict to trusted admin sources; do not expose broadly. |
| Inbound | Monitoring probe → public ingress | TCP 443 (HTTPS `/api/health` or public root) | Required for external uptime | May probe public HTTPS endpoint; metrics scraping should come from trusted monitoring network via authenticated path/SSH tunnel where possible. |
| Inbound | Any public source → host | TCP 3000, 5432, 9000/9001, 6333/6334/6335, 8001, 8080, 8090, 22525 or any internal service port | **DENY / MUST NOT BE EXPOSED** | Confirm with external port probes; Compose publishes only loopback app port. |
| Internal | app/worker ↔ postgres/minio/qdrant/search_api | Compose internal network | Required | Not publicly reachable. |
| Outbound | Host → OS/Docker/package repositories | HTTPS 443 (+ DNS 53) | Required for patching/image pulls | Restrict to approved repositories/mirrors where practical. |
| Outbound | Host/containers → external AI/embedding/scholarly/email providers when enabled | HTTPS 443 / SMTP 465 or 587 | Conditional | Core Profile A works without paid providers; OpenAlex/Crossref/arXiv public APIs need HTTPS 443; email requires configured SMTP/Resend route. Keep optional integrations disabled until validated. |
| Outbound | Host → off-host backup destination | Operator-selected encrypted transport/port (e.g. object store HTTPS 443 or SFTP/SSH 22 to separate backup host) | Required for DR | Prefer network/credential isolation and encrypted-at-rest artifacts; do not expose backup destination publicly. |
| Outbound | Reverse proxy / host → ACME CA | HTTPS 443 (+ inbound 80/443 challenge path if used) | Required for public CA renewal | Use operator-selected ACME client. |
| Outbound | Host → NTP | UDP 123 | Required | Time synchronization for sessions/TLS/webhooks. |
| Outbound | Host → monitoring/pager/SIEM | Operator-selected HTTPS | Required for production alerting | Use egress-allowlisted destination; credentials in secret store. |
| Outbound | Compose `search_egress` (only if external-search enabled) | HTTP/HTTPS 80/443 | Optional | Only SearXNG egress; internal services isolated; keep profile off by default. |
| Outbound | Agent sandboxes (only if separately enabled in future) | Egress relay allowlist only | **NOT APPLICABLE for v0.1.0 default** | Agent disabled; host-native OCI only; separate authorization. |

**Firewall verification procedure (external):** from an external network run port probes (`nc -vz <public-hostname> 443`, `nc -vz <public-hostname> 3000`, `nc -vz <public-hostname> 5432`, etc.) and record results/timestamps; all internal-service ports must be refused/filtered. Probe IPv4 and IPv6 if both published. No probes executed by this milestone.

### 3.7 Rate limiting, administrative exposure and bootstrap

- **Edge rate limiting (operator-provisioned):** configure per-source-IP and per-route limits at the reverse proxy/WAF for login, signup, password reset, verification resend, upload, search/retrieval and general requests; include connection/body-size limits. Suggested starting points (operator must tune and record): login/reset/signup ≤10 requests/minute/IP burst ≤20; upload ≤10/minute/IP; general API ≤300/minute/IP; global `/bootstrap` denied/closed after claim. These are recommendations, not measured production values.
- **Application rate limiting (implemented, single-node limitation):** in-process auth rate limits keyed by trusted client IP; resets on restart; not shared across replicas (ACC-02.3). Proxy must overwrite XFF; set `TRUST_PROXY=true` only behind it; test spoofed XFF against limit bucket.
- **Administrative endpoints:** `/api/admin/*` protected by platform-admin authentication (`platformRole`, verified email, not disabled); non-admin gets 403. Public exposure of admin routes requires no separate path; optionally restrict at proxy to trusted network if operator does not need public admin UI. Do not expose internal Agent endpoints; Agent disabled returns 404; Tool Gateway/LLM proxy not exposed publicly.
- **Metrics/cron:** `/api/metrics` requires `METRICS_TOKEN` bearer ≥16 chars (constant-time compare; 404 if unset/short). `/api/cron/*` requires `CRON_SECRET` bearer ≥16 chars non-placeholder (404 if unset). Proxy should restrict metrics/cron paths to trusted monitoring/scheduler sources when possible and never cache them.
- **Bootstrap claim-before-exposure (mandatory):** deploy with public DNS/firewall/proxy closed; verify local `/api/health`; claim `/bootstrap` locally or via SSH port-forward as intended owner; confirm second bootstrap is refused; verify sign-in/workspace/PDF; then open public path. If accidentally exposed unclaimed, close public access and treat owner as compromised (rebuild/rotate secrets). See [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md) §3.

### 3.8 External connectivity validation plan (NOT VERIFIED)

Run from an external network (not the host loopback/VPC) after claim-before-exposure and opening the path; record commands, output, timestamp and network location in the authorization checklist:

| Validation | Suggested command / method | Pass criterion | Status |
|---|---|---|---|
| DNS | `dig +short A <public-hostname>`; `dig +short AAAA <public-hostname>` | Matches authorized ingress; expected records only | **NOT VERIFIED** |
| HTTPS reachability | `curl -fsS -D - https://<public-hostname>/api/health` | HTTP 200, `status:"ok"`, no secrets; valid public chain | **NOT VERIFIED** |
| TLS chain/protocol | `openssl s_client -connect <public-hostname>:443 -servername <public-hostname>` and external TLS scan | TLS 1.2/1.3 only; valid chain/expiry; HSTS present | **NOT VERIFIED** |
| HTTP redirect | `curl -I http://<public-hostname>/` | Redirect to HTTPS (or HTTP closed if no redirect required) | **NOT VERIFIED** |
| Security headers | `curl -sI https://<public-hostname>/` | CSP nonce/strict-dynamic, frame-ancestors none, nosniff, referrer/permissions, HSTS, no permissive CORS | **NOT VERIFIED** |
| Port exposure | External `nc -vz`/nmap targeted scan of 3000/5432/9000/9001/6333/6334/6335/8001/8080/8090/22525 | Only intended public ports open; all internal refused/filtered | **NOT VERIFIED** |
| Metrics/auth boundaries | External unauthenticated `/api/metrics`, `/api/admin/health`, `/api/cron/...` and auth flows | 404/401/403 as designed; no secrets; login works; secure cookie attributes observed | **NOT VERIFIED** |
| Bootstrap closure | External check of `/bootstrap` and `/api/bootstrap` after claiming | No second owner creation; behavior recorded | **NOT VERIFIED** |
| XFF/rate-limit | Rotating spoofed `X-Forwarded-For` headers against auth rate-limit; verify proxy overwrites | Rate-limit bucket keyed by real client IP; spoofing has no effect | **NOT VERIFIED** |
| Public headers/console | Real browser over public HTTPS | No mixed content/console errors; login/PDF/upload/retrieval smoke passes | **NOT VERIFIED** |

---

## 4. Secrets and production configuration (operator-owned)

- [ ] Deploy from reviewed `main` commit (`bf882f92...` plus this release-governance package; exact release commit recorded in [`V0.1.0-RELEASE-MANIFEST.md`](./V0.1.0-RELEASE-MANIFEST.md)).
- [ ] Populate `.env` (mode 0600, service-account owned, not committed) or `deploy/env/production.env` from current templates; replace every placeholder with unique high-entropy secrets generated on the host.
- [ ] Required secrets/values include: `AUTH_SECRET`, `INGEST_API_KEY`, `POSTGRES_PASSWORD`, `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD`, bucket-scoped `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`, `QDRANT_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET` (KEK), `METRICS_TOKEN`, optional `CRON_SECRET`, `RESEARCHFLOW_ALERT_WEBHOOK_TOKEN` if used, and `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` for backups; optional SMTP/Resend/embedding/external-search tokens only when those integrations are enabled.
- [ ] Explicit environment: `NODE_ENV=production`, `RESEARCHFLOW_DEPLOYMENT_MODE=production`, `APP_URL=https://<public-hostname>`, `TRUST_PROXY=true` only behind overwriting proxy (else `false`), `SESSION_COOKIE_SECURE=true`, `AGENT_ENABLED=false`, `WEBSITE_BROWSER_RENDERING=off`, `EXTERNAL_SEARCH_ENABLED=false` unless separately validated/approved, `EMBEDDING_SERVICE_URL=` blank for lexical-only or configured with API key for optional embedding, `GALAXY_SEMANTIC_SCHOLAR_ENABLED=false` by default.
- [ ] Email delivery configured (`EMAIL_PROVIDER=smtp` with TLS/STARTTLS or `resend`) and verified; `file` outbox is non-production only; without it signup verification/password reset/invitations cannot deliver mail.
- [ ] Production email/alert/provider credentials stored only in environment/secret store; never in client bundle, logs, SBOM or reports.
- [ ] Keep `LLM_KEY_ENCRYPTION_SECRET` and backup passphrase separately backed up/custodied; losing KEK makes stored provider credentials unrecoverable; backup config archive contains encrypted KEK material (see DR plan).

---

## 5. Completion record (to be completed only on authorized host)

| Area | Evidence reference/command output | Performed by | Date (UTC) |
|---|---|---|---|
| Authorization record | | | |
| Host prerequisites / NTP / capacity | | | |
| DNS records | | | |
| Public CA TLS issuance + renewal | | | |
| Reverse proxy/TLS/headers | | | |
| Firewall & external port probes | | | |
| Reverse proxy XFF/rate-limit test | | | |
| Bootstrap claim-before-exposure | | | |
| Compose/migrations/health | | | |
| Auth/email/workspace/PDF smoke | | | |
| Optional integrations (if any) | | | |
| Backup/DR drill | | | |
| Monitoring/alerts | | | |
| External connectivity validation | | | |
| Final operator sign-off | | | |

**REL-01 status: NOT VERIFIED — no public host/DNS/public CA TLS/firewall/proxy validation exists. This document is an actionable specification, not evidence of public deployment readiness.**
