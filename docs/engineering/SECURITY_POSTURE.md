# Security Posture

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

This document records the repository's security controls, the findings from the
2026-12-13 audit, and the settings that must be enabled by a repository
administrator. It does not replace a penetration test or a professional security
audit.

**Audit limitations**

- GitHub settings were read through the unauthenticated REST API. Endpoints
  that require administration returned `401`; absence of a setting could not
  always be distinguished from lack of permission.
- No `gitleaks`, `trufflehog`, container scanner, or Python dependency scanner
  was installed. A manual high-signal scan of every reachable Git object was
  performed instead.
- Docker was not installed, so images could not be scanned or run.

---

## 1. Security-relevant controls already present

| Control | Evidence | Assessment |
|---|---|---|
| Secrets excluded from Git | `.gitignore`; no `.env`, key, dump, or credential tracked | Effective |
| Private PDF storage verification | `apps/web/lib/private-storage.ts`; private-object digest and ACL checks | Strong; covered by tests |
| SSRF-safe outbound fetch | Centralised `safeFetchUrl` policy used by external fetch and Docling/OCR paths | Strong; covered by policy docs and tests |
| Agent security contract | `docs/architecture/AGENT-SECURITY-CONTRACT.md`, `docs/architecture/M10-EXTERNAL-CONTENT-TRUST-BOUNDARY.md` | Strong design; live runtime validation has documented gaps |
| Approval-gated agent actions | M9-D/M10-C approval and audit design | Strong design; tests exist |
| Append-only audit trail | `ActivitySessionEvent` append-only trigger; audit spool | Strong; the trigger itself is implicated in a failing test (see §3) |
| LLM key encryption | AES-256-GCM envelope with versioned KEK, `docs/DEPLOYMENT.md` | Strong; KEK loss is an operational risk |
| Non-root container runtime | `Dockerfile` (`USER nextjs`), `services/hermes/Dockerfile` (`USER hermes`), SearXNG UID 977 | Good |
| Least-privilege CI token | `permissions: contents: read`; `digest-trigger` uses `permissions: {}` | Good |
| Action pinning | Corrected in this milestone to commit SHAs | Improved |
| Dependency lockfile | `pnpm-lock.yaml`, `--frozen-lockfile` in CI and Docker | Good for npm tree |

The product already contains serious security engineering. The findings below
are about **governance and release readiness**, not a claim that the product is
insecure by design.

## 2. Secret scanning

### Method

Every reachable blob in the repository (`git rev-list --objects --all`) was
scanned for:

- AWS access key IDs (`AKIA…`);
- GitHub tokens (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`);
- OpenAI-style keys (`sk-…`);
- PEM private-key headers;
- Slack tokens (`xox…`).

Tracked files were also checked for generic `SECRET`, `PASSWORD`, `API_KEY`, and
`TOKEN` assignments with high-entropy values.

### Result

| Finding | Location | Assessment |
|---|---|---|
| AWS-key-shaped fixture | `apps/web/lib/agent/memory-policy.test.ts` | Deliberate test fixture for the secret-redaction policy; not a live credential |
| Private-key header fixture | `apps/web/lib/agent/memory-policy.test.ts` | Deliberate test fixture |
| `.env` | Local primary worktree only; ignored by `.gitignore:2` | Not tracked; no value was read or transmitted |
| Credentials in history | None found | No `history rewrite` required |

No live secret was found. The fixture values are not usable credentials, but
they will continue to trigger naive scanners; that is acceptable and should be
documented in any future allowlist rather than "fixed" by deleting the tests.

### Limitations

- Pattern scanning cannot prove the absence of a secret. A dedicated scanner
  (`gitleaks`/`trufflehog`) with entropy and provider rules should run in CI.
- The scan covered Git objects reachable from local refs. It did not cover
  GitHub Issues, PR comments, Actions logs, or release assets. Those require an
  authenticated audit.
- If a real credential is ever found: rotate it first, then remove it, then
  assess exposure. Do not rewrite published history without explicit owner
  authorisation.

## 3. GitHub security settings

Observed on 2026-12-13:

| Setting | Observed | Evidence | Required |
|---|---|---|---|
| `main` protected | `false` | `GET /repos/.../branches` | **Protect** |
| Rulesets | 0 | `GET /rulesets` | Add repository ruleset |
| Required reviews | Not enforced | — | 1 approval |
| Required status checks | Not enforced | — | CI `static`, `database`, `build` |
| Force-push restriction | Not enforced | — | Block on `main` |
| Branch-deletion restriction | Not enforced | — | Block on `main` |
| Private vulnerability reporting | **Disabled** | `GET /private-vulnerability-reporting` → `{"enabled":false}` | Enable |
| Secret scanning | Unverifiable | `401` | Enable + push protection |
| Dependabot alerts | Unverifiable | `401` | Enable |
| Dependabot security updates | Unverifiable | `401` | Enable |
| Code scanning | Unverifiable | `401` | Enable CodeQL (JS/TS) |
| Actions permissions | Unverifiable | `401` | Read-only default token |
| Environments | 0 | `GET /environments` → `total_count: 0` | Create protected `release` |
| CODEOWNERS | Absent | `GET /contents/.github/CODEOWNERS` → `404` | Add when >1 maintainer |
| SECURITY.md | Present | Added in M11 with a private-reporting route | Keep it aligned with the enabled GitHub setting |

### Plan availability

ResearchFlow is a **public** repository. GitHub documents secret scanning, push
protection, Dependabot, and CodeQL as available for public repositories, but
entitlement depends on the account plan and organisation policy. The audit could
not confirm entitlement. Do not assume a feature is active because it is
recommended; verify it in **Settings → Code security and analysis** and record
the result.

## 4. Findings

| ID | Severity | Finding | Impact | Recommendation |
|---|---|---|---|---|
| SEC-01 | High | No branch protection or ruleset on `main` | Any collaborator or compromised token can push directly, force-push, or delete the default branch | Enable the ruleset in §5 with required checks and no force-push |
| SEC-02 | ~~High~~ **Mostly resolved in M11** | Production dependency findings: M11 upgraded `next`, `sharp`, `undici`-via-`@vercel/blob`, and the `tar`/`canvas` install chain. `zod < 4.6.6` remains high, plus two `prisma` CLI-only findings. | Remaining `zod` advisory is a bounded-input memory-exhaustion class; no critical advisory remains. | Migrate to Zod 4 in a dedicated change; upgrade Prisma when its config dependencies are patched. See [`DEPENDENCY_GOVERNANCE.md`](./DEPENDENCY_GOVERNANCE.md) §8 |
| SEC-03 | ~~High~~ **Resolved in PR #6** | Vercel production build ran `prisma migrate deploy` | A merge could have mutated the production database without a release gate | Migration removed from the build; use `pnpm db:migrate:deploy` explicitly |
| SEC-04 | Medium | Secret scanning / push protection unverified | A future credential could be pushed without blocking | Enable and verify push protection |
| SEC-05 | Medium | Private vulnerability reporting disabled | No private channel for reporters | Enable it and document it in `SECURITY.md` |
| SEC-06 | Medium | No code scanning | Regressions are found late | Enable CodeQL default setup for JavaScript/TypeScript |
| SEC-07 | Medium | No protected `release` environment | Release automation would have no human gate | Create `release` with required reviewers |
| SEC-08 | Medium | Most container images are not digest-pinned | A mutable tag can change the runtime without a code change | Pin digests for production images (SearXNG is the model) |
| SEC-09 | Medium | GitHub administration state is unverified | Settings may be weaker than assumed | Owner performs an authenticated settings audit monthly |
| SEC-10 | Low | Secret fixtures in tests | Naive scanners will alert | Add a documented allowlist; keep the tests |
| SEC-11 | Low | No `SECURITY.md` / `CODEOWNERS` | Reporters and reviewers lack a clear route | Add both |
| SEC-12 | Low | Local `.env` exists in the primary worktree | Accidental inclusion in a backup or archive | Keep it ignored; exclude `.env` from backups and screen shares |

No finding in this audit indicates a live credential leak or an active
compromise.

## 5. Recommended GitHub configuration

Apply in this order. Each item is reversible except history changes; no history
change is recommended.

1. **Enable a repository ruleset for `main`**
   - require a pull request before merging;
   - 1 approving review, dismiss stale approvals;
   - require conversation resolution;
   - require branches to be up to date;
   - required checks: `Static checks and standard tests`,
     `PostgreSQL migrations and DB-gated tests`, `Production build`;
   - block force pushes and branch deletion;
   - include administrators.
2. **Enable secret scanning and push protection** (public repository).
3. **Enable Dependabot alerts and security updates**, with the conservative
   configuration described in [`DEPENDENCY_GOVERNANCE.md`](./DEPENDENCY_GOVERNANCE.md).
4. **Enable CodeQL default setup** for JavaScript/TypeScript.
5. **Enable private vulnerability reporting** and add `SECURITY.md` with the
   reporting route.
6. **Restrict Actions**: default `GITHUB_TOKEN` read-only; allow only
   GitHub-owned and verified Marketplace actions; require approval for fork PR
   workflows; do not expose secrets to fork PRs.
7. **Create a protected `release` environment** with required reviewers and
   restrict deployment branches to tags matching `v*.*.*`.
8. **Add `CODEOWNERS`** for `.github/`, `Dockerfile`, `docker-compose*.yml`,
   `deploy/`, `packages/db/prisma/`, and security-sensitive application paths.
9. **Review collaborators and deploy keys**; remove stale access; require 2FA
   for the owner account (account-level, not verifiable here).
10. **Disable unused features** (Wiki, Projects) only if the owner confirms they
    are unused. Do not change visibility.

## 6. CI security checks to add

The current CI does not run:

- secret scanning;
- dependency audit;
- CodeQL or another SAST tool;
- container build/scan;
- license check;
- SBOM generation.

Recommended additions, in order:

1. secret scan on every push/PR (gitleaks or GitHub secret scanning);
2. `pnpm audit --prod` with an explicit allowlist for accepted advisories;
3. CodeQL for JS/TS;
4. container build + Trivy/Grype scan on release tags;
5. SBOM (Syft/SPDX) attached to releases.

A failing security check must block merge for `main`, but a scanner finding must
still be triaged; do not auto-close or auto-dismiss.

## 7. Incident response and credential rotation

1. **Contain:** revoke the credential or token; disable the affected
   integration.
2. **Rotate:** issue a new credential; update the runtime secret store, not the
   repository.
3. **Assess:** determine exposure window, access logs, and affected data.
4. **Remove:** if a secret is in the working tree, remove it in a new commit.
   Do not rewrite public history without owner approval.
5. **Notify:** follow the project's disclosure policy and any legal
   obligations.
6. **Learn:** add a regression check and update this document.

Rotations that must be rehearsed before a stable release:

- `AUTH_SECRET`;
- `INGEST_API_KEY`;
- `LLM_KEY_ENCRYPTION_SECRET` and its versioned predecessors (losing the KEK
  makes stored LLM keys unrecoverable);
- PostgreSQL and MinIO credentials;
- `CRON_SECRET`;
- `EXTERNAL_SEARCH_INTERNAL_TOKEN` and `SEARXNG_SECRET`;
- provider API keys stored in the database.

## 8. Verification commands

```bash
# Secret-shaped strings in tracked files (high signal; not exhaustive)
git grep -InE 'AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----'

# Confirm local env files are ignored and untracked
git check-ignore -v .env
git ls-files | grep -E '(^|/)\.env'

# Repository settings (authenticated)
gh api repos/mehdiFeghhi/ResearchFlow/branches/main/protection
gh api repos/mehdiFeghhi/ResearchFlow/rulesets
gh api repos/mehdiFeghhi/ResearchFlow/private-vulnerability-reporting
gh api repos/mehdiFeghhi/ResearchFlow/dependabot/alerts
gh api repos/mehdiFeghhi/ResearchFlow/code-scanning/alerts
```

## 9. Disclosure policy recommendation

Until a formal policy exists:

- do not disclose a suspected vulnerability in a public issue;
- use GitHub private vulnerability reporting once enabled;
- include affected version/commit, reproduction steps, impact, and a safe
  contact;
- acknowledge within 3 business days and provide a remediation timeline;
- credit reporters unless they request anonymity.

This is a recommendation, not a claim that a policy is currently published.
