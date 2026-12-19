# Security Posture

**Status:** Active baseline — v0.1.0 security acceptance **PENDING explicit release-manager sign-off**
**Owner:** Repository maintainers / security reviewer
**Last reviewed:** 2026-12-19
**Current evidence:** `docs/security/V0.1.0-SECURITY-REVIEW.md` (historical), `docs/security/M1-CONTAINER-SECURITY-REPORT.md`,
`docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`, `docs/reports/real-world-qualification/SECURITY-AND-ISOLATION-ASSESSMENT.md`,
`docs/reports/final-production-readiness/SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md`,
`docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md`,
`docs/release/V0.1.0-RELEASE-VALIDATION-REPORT.md`, `docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`.

## 1. Summary

ResearchFlow's security foundation includes server-side revocable sessions, workspace-authoritative authorization,
encrypted destination-bound provider/session credentials with KEK rotation, SSRF-safe outbound fetching, private
workspace-scoped object storage with authenticated range streaming, nonce CSP/HSTS/security headers, Tool Gateway/LLM
Proxy boundary checks, exact-payload approval execution, fail-closed OCI sandbox posture, append-only audit with durable
spool fallback, and protected metrics/cron endpoints. This is a code-level and automated-control baseline, **not** a claim
of completed penetration testing or manual screen-reader/WebKit certification.

## 2. GitHub and repository controls (verified 2026-12-19)

- Ruleset `main-protection` (`29466749`, active) protects `main`: deletion/non-fast-forward blocked, PR required,
  merge/squash allowed, strict up-to-date and 9 required checks (see `CI_CD_POLICY.md`). All 9 required contexts are
  green on current `main` `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` (CI `50514889652`, Deployment smoke `50514889642`,
  CodeQL `50514889702`). (The legacy branch-protection API returns 404; governance is enforced by this active ruleset.)
- Secret scanning and push protection enabled; Dependabot security updates enabled; private vulnerability reporting
  enabled; CodeQL workflow running for JS/TS + Python on push/PR/weekly schedule. GitHub API on 2026-12-19 reported
  **0 open** code-scanning, Dependabot and secret-scanning alerts. Historical inventory reviewed: 13 dismissed CodeQL
  alerts (11 high/2 medium; recorded reasons retained), 3 fixed + 1 dismissed Dependabot alert
  (`postcss-selector-parser`, build-tooling tolerable risk); `pnpm audit --prod --audit-level high` is clean after
  overrides. Dismissed/closed items are not new findings and were not altered by the release audit; details are listed
  in `docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md` §4.2.
- Optional hardening not enabled: secret scanning non-provider patterns, validity checks, and repository-
  committed `dependabot.yml` (server-side updates enabled).
- Current main image scan (required Deployment smoke run `50514889642` artifact): policy **PASS**, 0 CRITICAL / 10 HIGH
  matching the unchanged ten owned/unexpired exceptions, 0 blocking; image ID
  `sha256:d80c465e07d36e3a84289ec277915ec681ccff001ccc426b64602b191e82b9ae`; SPDX SBOM/Trivy JSON/summary/image ID
  retained; exceptions file unchanged (`b8b34f...c69c0`). No scanner suppression or widening. Independent ACC-01
  reassessment and human approval form: `docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md`.
- Actions pinned to immutable commit SHAs; checkouts set `persist-credentials: false`; top-level permissions read-only
  with minimal job grants. Required-check names must match job names; changes require ruleset update.

## 3. Application security controls

### Authentication and sessions
- HMAC-signed session cookie carries only a session id; DB `Session` row checked every request (revocation, expiry,
  disabled user, token hash). Logout/password change revoke sessions; reset tokens 32-byte random, hashed, single-use, 1h
  TTL, revoke sessions; verification tokens hashed/single-use. Login constant-cost bcrypt dummy comparison, IP/account
  rate limits, generic failure. Bcrypt cost 12/min length 8. Cookie `httpOnly`, `SameSite=Lax`, `Secure` default in
  production, path `/`, 30-day max age. `SESSION_COOKIE_SECURE=false` is explicit direct-HTTP preview only.

### Authorization and workspace isolation
- `getWorkspaceContext` verifies verified email, ACTIVE membership/workspace, route-workspace authority, no body/query
  workspace override/caching; failures 401/403/404 (non-members 404). Archived workspaces enforce `writable` on mutations
  (Galaxy sessions/search, website progress, activity presence; Agent cancel intentionally remains allowed as a safety stop).
  Legacy `/api/settings/*` resolves session-default workspace (low-risk same-user ambiguity, documented).
- Platform admin requires `platformRole` + verified + not disabled; `/api/admin` routes use `requirePlatformAdminApi`;
  last-admin/self-suspend/self-revoke guards exist. Invitation acceptance validates token hash/expiry/revocation/workspace
  status/email match.
- Provider draft test (`/api/providers/test`) requires non-disabled user + verified email + active OWNER/ADMIN membership
  in active workspace before any loopback model discovery. Galaxy workspace rows cannot override operator environment
  provider master-disable (incl. Semantic Scholar licensing controls).

### Secrets and cryptography
- AES-256-GCM + HKDF envelopes with AAD metadata, versioned KEK id/keyring rotation, fail-closed decrypt; provider keys
  destination-bound and re-entry required on destination change; website session headers origin-bound/encrypted; secrets
  never logged/returned to browser/sandbox. Startup production validation rejects placeholder/short required secrets,
  validates configured `CRON_SECRET`, and validates optional tokens only when their integration is enabled. Logging
  redaction + Agent bounded/redacted previews; Svix webhook HMAC verify; constant-time cron secret with 404 when unset.

### SSRF and outbound fetch
- `safeFetchUrl` blocks non-global IPv4/IPv6 (metadata/private/mapped/NAT64), rejects any blocked DNS answer, pins
  TCP/TLS to validated IP preserving SNI/Host, strips sensitive headers cross-origin and revalidates redirects, rejects
  redirects for credentialed LLM calls, enforces time/byte/port limits; test overrides throw in production. Applied to LLM,
  embedding, scholarly providers, email/Feishu, websites, external search, Docling/snapshots. External search service
  requires bearer token ≥32 chars constant-time, rate/concurrency limits, bound body/content type, no secret logging.
  Semantic Scholar disabled by default, persistent cache opt-in only, workspace cannot bypass env-off.

### Files and browser headers
- Upload validates extension/MIME/size/`%PDF-` signature; edge/route caps; private workspace/paper scoped object keys;
  rejects public/wrong-workspace references; post-write SHA-256/length integrity + privacy verification fail closed;
  downloads authorize before Range parsing and stream authenticated ranges; no persisted signed URLs.
- Per-request nonce CSP with `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`, no production `unsafe-eval`;
  `nosniff`, frame deny, referrer/permissions policy, production HSTS; no permissive CORS. `style-src 'unsafe-inline'` and
  CSP nonce request header are documented design limits.

### Agent and tool boundary
- **Conditionally qualified — host-native OCI only with a capable tool-calling model and provider-specific validation; not universally production-qualified.** Disabled by default (`AGENT_ENABLED=false`); routes 404 disabled. Production requires explicit `AGENT_INTERNAL_SECRET`, defaults sandbox driver to `oci`; process driver refused in production; external driver explicit operator-trust only.
- Sandbox token HMAC-SHA256 over sandbox id, constant-time verify; Tool Gateway authenticates sandbox, resolves active run
  bound to same agent/user, rechecks ACTIVE membership, rejects model identity fields, enforces strict schemas/allowlist/
  policy/role/budgets/approval staging/idempotency/audit. LLM Proxy rejects provider/base_url/key overrides, revalidates
  run/workspace/membership, decrypts keys server-side only, uses safe fetch with redirect rejection; accepts
  `WAITING_APPROVAL` so approval-staged runs can continue. Approvals hash-bound exact payload, atomic `EXECUTING` claim, TTL,
  owner/run checks, idempotent execution. Final-answer invariant rejects empty/Hermes fallback outputs as `FAILED`.
- OCI driver fails closed on missing runtime/rootfs/seccomp/image digest/egress allowlist; enforces loopback:3000 proxy
  origin for egress relay; user/pid/ipc/uts/mount/network namespaces, read-only root, no-new-privs, seccomp, masked/
  readonly paths, rlimits, Landlock/caps/posture verification via runtime-facts + host `/proc`; egress path-prefix relay;
  sandbox env excludes DB/session/API secrets. See `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`.

### Operations
- `/api/health` checks env + DB only (optional dependencies never required for health); `/api/metrics` bearer constant-time
  compare, 404 when token unset/short, no secrets. Structured logs with redaction; audit events append-only with fsynced
  spool fallback, idempotent/locked drain by worker/CLI. Backup/restore scripts enforce encryption/live-target guards;
  isolated restore drill verified. Bootstrap claim-before-public-exposure operator responsibility (no setup secret gate).

## 4. Findings disposition summary

| Finding | Status |
|---|---|
| S-01 archived-workspace mutations | Fixed (PR #30); Agent cancel safety exception documented |
| S-02 unverified-user provider-test loopback probing | Fixed (PR #30); verified active OWNER/ADMIN required |
| S-03 external sandbox driver implicit production default | Fixed default `oci` (PR #30); external explicit operator-trust; Agent production profile is host-native OCI only, validated and included conditionally (`AGENT_ENABLED=false` default, Compose non-Agent) |
| S-04 unauthenticated first-run bootstrap | **Accepted operator control:** claim before public exposure; documented in install/production guides; future setup-secret gate recommended |
| S-05 optional Chromium website rendering `--no-sandbox` | **Accepted limitation:** off by default; require host/container isolation if enabled; future sandboxed renderer |
| S-06 in-process rate limits / XFF trust / forgot-password/verify/proxy map limitations | **Accepted single-node v0.1.0 limitation:** proxy must overwrite `X-Forwarded-For`; multi-replica shared limiter future work |
| S-07 legacy `/api/settings/*` session-default workspace | **Accepted low-risk same-user ambiguity** for compatibility; route-workspace migration future |
| S-08 CSRF SameSite=Lax; dependency advisories | CSRF accepted design; Prisma tooling High advisories fixed via overrides (`pnpm audit --prod` clean); no unaccepted critical/high runtime advisory known |
| S-09 backup/restore blast radius, placeholder CRON_SECRET, host 0.0.0.0 bind | Fixed (PR #29/#31); restore guards/encryption/globals opt-in, CRON validation, loopback unit |
| RB-05/H-11 container scan / Prisma tooling | Fixed: multi-stage runtime, no npm/corepack/pnpm, OS refresh, purge vulnerable zlib, current-main scan 0 CRITICAL / 10 individually owned/expiring HIGH exceptions (reviewBy 2027-03-31), gating CI policy; overrides clean production audit (0 advisories) |
| RB-04/H-03 Hermes image/plugin mismatch and relay config | Fixed: manifest/lock/rebuilt `1.0.0-rf.4` plugin 1.4.0/36 tools, relay origin validation/config; real OCI validation report and final-candidate revalidation plus real-world qualification live turns with capable local vLLM model (isolation 51/51, cross-user 15/15, gateway/proxy 7/7, cleanup) passed; conditional qualification only (`AGENT_ENABLED=false` default; hosted/larger models unvalidated) |
| ACC-01 / ACC-02 acceptance | **PENDING — NOT ACCEPTED.** Ten unchanged HIGH exceptions and existing operational/security risks require explicit release-manager signature in `docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md` before public release authorization. |
| REL-01 public host and REL-02/REL-03 operations | **Pending operator/release-manager completion.** Public host/DNS/public-CA TLS/firewall/proxy/bootstrap/external validation, off-host backup/DR and external monitoring/alerting are not yet validated/operational; see `docs/release/V0.1.0-RELEASE-DECISION.md`. |

See `docs/release/M1-BLOCKER-RESOLUTION-REPORT.md` for final per-item evidence/PR references.

## 5. Operator security responsibilities

- Claim `/bootstrap` locally/behind access control before exposing; keep app on loopback behind TLS reverse proxy; overwrite
  `X-Forwarded-For` if `TRUST_PROXY=true`.
- Patch host/base images; review container scan/SBOM/exception expiry; do not disable policy gates or suppress findings.
- Back up `LLM_KEY_ENCRYPTION_SECRET`, backup passphrase, and data separately; run/verify restore drills; restrict backup
  artifact access (config archive contains KEK material).
- Keep Agent disabled unless host OCI prerequisites are met; use pinned manifest image/digest, tool-capable model with
  adequate context, never fall back to process driver in production; isolate optional website Chromium renderer.
- Review provider terms/licensing (especially Semantic Scholar disabled default), rotate credentials/KEK, report
  vulnerabilities privately per `SECURITY.md`.

## 6. Incident response and credential rotation

- Suspected secret leak: rotate affected credential/KEK/storage/SMTP/DB/Auth secret; `AUTH_SECRET` rotation invalidates
  sessions; KEK rotation uses versioned envelopes (`LLM_KEY_ENCRYPTION_VERSION`/historical secret slots); revoke sessions
  via logout/password change/admin; inspect audit events/metrics/logs; preserve evidence.
- Report vulnerabilities via private vulnerability reporting/`SECURITY.md`; do not open public issue for unfixed issue.
- Backup/restore and Agent/Provider security references: `docs/deployment/BACKUP-AND-RESTORE.md`,
  `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`, `docs/integrations/V0.1.0-PROVIDER-VALIDATION.md`.

## 7. Verification commands

```bash
# Secret-shaped values in tracked files (high-signal check; not a replacement for GitHub secret scanning)
git grep -nEI '(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{20,}|BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY)' -- . ':!docs/**' || true
# Local env files must be ignored/untracked
git status --short | grep -E '(^|/)\.env' || true
# GitHub governance/security state
gh api repos/mehdiFeghhi/ResearchFlow/rulesets/29466749 --jq '.rules[].type'
gh api repos/mehdiFeghhi/ResearchFlow --jq '.security_and_analysis'
gh api 'repos/mehdiFeghhi/ResearchFlow/code-scanning/alerts?state=open'
# Production dependency audit
pnpm audit --prod --audit-level high
# Image vulnerability policy (after CI/artifact or local trivy JSON)
python3 deploy/scripts/check_image_vulns.py --report trivy-image.json
```
