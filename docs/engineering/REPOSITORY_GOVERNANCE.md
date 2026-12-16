# Repository Governance

**Status:** Active policy
**Owner:** Repository maintainers
**Applies to:** `mehdiFeghhi/ResearchFlow`
**Last audited:** 2026-12-13
**Audit baseline:** `main` @ `00d39c73e59bbc5f93a179da8a04477cc28aa358` (M11)

This document defines how the ResearchFlow repository is owned, changed, and
protected. It is the entry point for the other engineering policies:

- [`BRANCH_POLICY.md`](./BRANCH_POLICY.md)
- [`VERSIONING_POLICY.md`](./VERSIONING_POLICY.md)
- [`RELEASE_PROCESS.md`](./RELEASE_PROCESS.md)
- [`DEPENDENCY_GOVERNANCE.md`](./DEPENDENCY_GOVERNANCE.md)
- [`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md)
- [`CONTAINER_GOVERNANCE.md`](./CONTAINER_GOVERNANCE.md)
- [`CI_CD_POLICY.md`](./CI_CD_POLICY.md)

The policies are deliberately conservative. ResearchFlow is a public,
AGPL-3.0 project with a production deployment path and a shared local
infrastructure boundary. A governance change must never silently alter the
product, a deployment, or unrelated local work.

---

## 1. Canonical repository

| Item | Value |
|---|---|
| Canonical remote (`origin`) | `https://github.com/mehdiFeghhi/ResearchFlow.git` |
| Reference upstream (`upstream`) | `https://github.com/tshi92/paper-viewer.git` |
| Default branch | `main` |
| Visibility | Public |
| License | AGPL-3.0 |
| Created | 2026-11-21 |
| Default-branch HEAD at audit | `00d39c7` (2026-12-13); M10-C.3 integration `af19d5b` |
| Remote HEAD | `refs/heads/main` |
| Tags | None |
| GitHub Releases | None |
| Open pull requests | 0 at M11 audit; PRs #1–#9 merged |
| Closed pull requests | 4 merged before M10-C.3 |

`upstream` is a read-only reference to the project this repository was derived
from. It is not a release target and must not receive ResearchFlow commits.
At audit time `main` was 141 commits ahead of and 1 commit behind
`upstream/main` (`ea36ae0`). Being behind upstream is intentional: upstream
changes are adopted only through an explicit, reviewed decision.

## 2. Repository state at audit

| Metric | Value |
|---|---|
| Tracked files on `main` | 1,410 at baseline; grows with governance and test-support files |
| Commits on `main` | 262 at baseline; M10-C.3 adds the integration commits |
| Object pack size | 3.66 MiB at baseline |
| Remote branches | 28 at audit; consolidated to `main` by M10-C.3 cleanup |
| Local branches | Reduced to `main` plus branches held by preserved worktrees |
| Open PRs | 0 at M11 audit; PRs #1–#9 integrated |
| Merged PRs | 4 before M10-C.3; +2 during M10-C.3 |
| Stashes | 0 |
| Tags / releases | 0 / 0 |
| GitHub rulesets | 0 |
| `main` protected | `false` (`GET /repos/.../branches` at audit) |
| CI status | **Green at `00d39c7`**; the three required jobs pass (see §10) |

No history was rewritten, no tag was created, and no branch was deleted before
its commits were verified as ancestors of `main`.

## 3. Ownership and access

The repository is owned by `mehdiFeghhi` and is public. Collaborator and team
data require an authenticated administrative token, which was not available for
this audit (`GET /collaborators` → `401`). The following are therefore
**unverified** and must be confirmed by the owner:

- collaborator list and permission levels;
- organisation/team access;
- deploy keys and GitHub App installations;
- Actions secrets and variables;
- package/registry permissions.

Governance rules that do not depend on access data:

1. A single accountable maintainer approves repository settings changes.
2. Access is granted at the lowest level that allows the work. Write access is
   not granted for read-only review work.
3. Repository visibility is not changed without a dedicated decision record.
   This milestone explicitly prohibits visibility changes.
4. `origin` is the only push target for ResearchFlow work. `upstream` is fetch
   only.

## 4. Repository layout

| Path | Ownership | Notes |
|---|---|---|
| `apps/web/` | ResearchFlow application | Next.js app, API routes, UI, tests |
| `packages/core/`, `packages/db/`, `packages/storage/` | ResearchFlow application | Workspace packages; `packages/db/prisma` owns the schema and current forward-only migrations (82 on the M1 candidate) |
| `services/hermes/`, `services/hermes-plugin/` | ResearchFlow-owned runtime integration | Hermes is an external dependency pinned by commit; this directory owns the image, plugin, and verification tooling |
| `services/embedding-service/` | ResearchFlow-owned service | BGE-M3 serving wrapper; model is an external pinned artifact |
| `deploy/` | Deployment configuration | systemd units, SearXNG config, environment templates, operational scripts |
| `docs/architecture/` | Architecture decisions and delivery reports | Source of truth for product/architecture decisions |
| `docs/engineering/` | Engineering policy | This directory |
| `docker-compose.yml`, `docker-compose.prod.yml`, `Dockerfile` | Deployment configuration | See [`CONTAINER_GOVERNANCE.md`](./CONTAINER_GOVERNANCE.md) |
| `.github/workflows/` | CI/CD | See [`CI_CD_POLICY.md`](./CI_CD_POLICY.md) |

Generated or local-only content is never committed: `node_modules/`, `.next/`,
coverage, Playwright output, logs, local environment files, Python bytecode,
and deployment-local secrets. See §7.

## 5. Change management model

1. **No direct product commits to `main`.** Changes are made on a named branch
   and merged through a pull request. `main` is currently unprotected, so this
   rule is enforced by convention until branch protection is enabled
   (see §9).
2. **One concern per branch/PR.** Governance, product features, dependency
   upgrades, and infrastructure changes are not mixed.
3. **Isolated worktrees.** Parallel milestones use
   `git worktree add` under `/home/mehd/Researcher_Lab/` so that the primary
   worktree and its uncommitted work are never disturbed.
4. **Never touch another worktree's uncommitted work.** The historical
   ResearchFlow worktree at `/home/mehd/Researcher_Lab/paper-viewer` contains
   user modifications and untracked content. It is not a staging area for
   repository-wide operations.
5. **Explicit staging only.** Stage named files. `git add .` and `git add -A`
   are prohibited because they can capture unrelated user work.
6. **No destructive Git operations.** `git reset --hard`, `git clean`,
   broad `git restore`, force-push, and published-history rewriting are
   prohibited. History is corrected only by a new commit, and only when the
   correction is material.
7. **Protected changes require review.** Changes to `.github/`, `Dockerfile`,
   Compose files, `deploy/`, Prisma migrations, authentication/authorization
   code, and environment schemas require an explicit reviewer.

## 6. Branch and worktree inventory summary

All 27 remote branches were merged into `main` at audit time and none contained
unique commits. No open PR depended on any of them. The full inventory,
classification, and deletion checklist are in
[`BRANCH_POLICY.md`](./BRANCH_POLICY.md).

The following worktrees existed at audit time (plus the isolated governance
worktree created for this milestone):

| Worktree | Branch |
|---|---|
| `/home/mehd/Researcher_Lab/paper-viewer` | `feat/m2-multilingual-lexical` (contains 14 unrelated local changes) |
| `/home/mehd/Researcher_Lab/paper-viewer-m10a` | `feat/m10a-perplexica-assessment` |
| `/home/mehd/Researcher_Lab/paper-viewer-m10b` | `feat/m10b-external-search-foundation` |
| `/home/mehd/Researcher_Lab/paper-viewer-m10c` | `feat/m10c-hermes-external-search` |
| `/home/mehd/Researcher_Lab/paper-viewer-m10c1` | `feat/m10c1-hermes-live-validation` |
| `/home/mehd/Researcher_Lab/paper-viewer-m4` | `main` |
| `/home/mehd/Researcher_Lab/paper-viewer-m5` | `feat/m5-embedding-service` |
| `/home/mehd/Researcher_Lab/paper-viewer-m6` | `feat/m6-e2e-workflow` |
| `/home/mehd/Researcher_Lab/paper-viewer-m7` | `feat/m7-private-pdf-storage` |
| `/home/mehd/Researcher_Lab/paper-viewer-m8` | `feat/m8-time-tracking` |
| `/home/mehd/Researcher_Lab/paper-viewer-m9d` | `feat/m9d-agentic-actions` |
| `/home/mehd/Researcher_Lab/paper-viewer-m10c2` | `feat/m10c2-repository-governance` (this milestone) |

## 7. Files and artifacts policy

### Tracked

- source code, tests, configuration, migrations;
- architecture and engineering documentation;
- small required runtime assets (for example
  `apps/web/public/pdf.worker.min.mjs`, 1.36 MiB);
- environment **templates** such as `.env.example` and
  `deploy/env/*.env.example`, containing placeholders only.

### Never tracked

- `.env` and `.env.*` files (except `.env.example`);
- credentials, tokens, API keys, private keys, provider secrets;
- `node_modules/`, `.next/`, build output, coverage, test reports;
- logs and audit spools;
- Python bytecode and caches;
- model weights, datasets, database dumps, local service state;
- deployment-local `deploy/env/*.env` and `deploy/**/secrets/`.

At audit time no `.env` file, credential, database dump, virtual environment,
`node_modules/`, build output, model weight, or runtime log was tracked. The
largest tracked blob was `apps/web/public/pdf.worker.min.mjs` (1.36 MiB); the
whole object pack was 3.66 MiB. See [`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md)
for the secret scan.

### `.gitignore` correction in this milestone

The baseline ignored `.env` but not other local environment variants, and it
ignored log directories but not standalone `*.log` files. The following minimal
correction was applied:

```gitignore
.env
.env.*
!.env.example
...
*.log
```

No tracked file changes status as a result of this correction. The change was
verified with `git status` before staging.

## 8. Secrets and sensitive data

- Local configuration lives in an untracked `.env` at the repository root; it
  is ignored by `.gitignore:2`.
- Templates are placeholders and explicitly instruct operators not to commit
  real values.
- Secret scanning across every reachable Git object found only deliberate test
  fixtures in `apps/web/lib/agent/memory-policy.test.ts`; no live credential was
  found. Details and limitations are in
  [`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md).
- A discovered credential must be rotated first and removed second. Published
  history is not rewritten without explicit owner authorization.

## 9. GitHub settings baseline

Evidence was collected with the unauthenticated GitHub REST API on 2026-12-13:

| Setting | Observed | Required baseline |
|---|---|---|
| Default branch | `main` | Keep |
| `main` protected | `false` | Protect |
| Rulesets | 0 | Add one repository ruleset |
| Required reviews | Not enforced | 1 approval, stale-review dismissal |
| Required status checks | Not enforced | CI `static`, `database`, `build` |
| Force pushes | Not restricted | Block on `main` |
| Branch deletion | Not restricted | Block on `main` |
| Secret scanning | Unverifiable (`401`) | Enable, with push protection |
| Dependabot alerts | Unverifiable (`401`) | Enable |
| Dependabot security updates | Unverifiable (`401`) | Enable |
| Code scanning | Unverifiable (`401`) | Enable CodeQL for JS/TS |
| Private vulnerability reporting | `enabled: false` | Enable |
| Actions permissions | Unverifiable (`401`) | Read-only default token; no fork secrets |
| Environments | 0 | Create `release` with required reviewers |
| CODEOWNERS | Absent (`404`) | Add if more than one maintainer |

These changes require repository administration. They were **not applied**
because this environment has no authenticated GitHub session. The recommended
configuration, including public-repository plan caveats, is in
[`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md).

## 10. CI status as a governance signal

`main` was red at the start of M10-C.2. GitHub Actions run `49047367553` at
`b085c72` failed:

- `Static checks and standard tests` failed at `Standard unit tests`.
- `PostgreSQL migrations and DB-gated tests` failed at `DB-gated packages/db tests`.
- `Production build` succeeded.

PR #6 resolved both failures and removed build-time production migrations. It
merged at `af19d5b5c4a78264c54c6925cfdd9f432ffdcc2b`; all three CI jobs then
passed on the same commit. The detailed root causes, the shared TRUNCATE-trigger
fixture helper, and the local verification counts are recorded in
[`CI_CD_POLICY.md`](./CI_CD_POLICY.md).

A green CI run does not make a release. Branch protection is still absent, and
the security and dependency findings in this document remain.

## 11. Audit cadence

- **Every release:** full governance checklist in
  [`RELEASE_PROCESS.md`](./RELEASE_PROCESS.md).
- **Monthly:** branch inventory, stale-branch review, dependency audit,
  security-setting review.
- **Quarterly:** access review, secret-scan review, retention review.
- **On incident:** security posture review and credential rotation.

Every audit produces evidence: commit SHAs, command output, and the date. An
audit that cannot verify a setting must say so, as §9 does.

## 12. Open governance findings

| ID | Finding | Severity | Owner action |
|---|---|---|---|
| RG-01 | ~~`main` CI failing on two tests~~ **Resolved in PR #6 (`af19d5b`)** | — | Keep required checks green |
| RG-02 | No branch protection or ruleset on `main` | High | Enable now that CI is green |
| RG-03 | No tags or releases; no version source of truth | Medium | Adopt [`VERSIONING_POLICY.md`](./VERSIONING_POLICY.md) |
| RG-04 | Merged feature branches remained remote at audit | Low | Consolidated by M10-C.3; only `main` remains |
| RG-05 | GitHub security features unverifiable without admin auth | Medium | Owner verifies and enables |
| RG-06 | ~~Production Vercel build ran `prisma migrate deploy`~~ **Resolved in PR #6** | — | Keep migrations explicit |
| RG-07 | No CODEOWNERS, no protected-path review rules | Medium | Add before expanding contributors |
| RG-08 | Repository settings changes were not applied | Documented limitation | Owner applies §9 baseline |

## 13. Evidence commands

```bash
git rev-parse --show-toplevel
git worktree list
git remote -v
git branch -a -vv
git status --short --branch
git stash list
git tag -l
git log -1 --format='%H %ad %s' --date=iso main
git ls-remote --symref origin HEAD
git count-objects -vH
git ls-tree -r -l main | sort -k4 -nr | head
git log --all --diff-filter=A --name-only --pretty=format: -- '.env'
curl -sS https://api.github.com/repos/mehdiFeghhi/ResearchFlow
curl -sS https://api.github.com/repos/mehdiFeghhi/ResearchFlow/branches
curl -sS https://api.github.com/repos/mehdiFeghhi/ResearchFlow/rulesets
```
