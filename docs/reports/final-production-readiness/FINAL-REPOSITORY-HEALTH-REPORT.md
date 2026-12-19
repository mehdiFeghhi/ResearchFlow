# ResearchFlow — Final Repository Health Report

**Date:** 2026-12-19
**Milestone:** Final Production Readiness & Release Rehearsal
**Canonical repository:** `/home/mehd/Researcher_Lab/ResearchFlow`
**Remote:** `https://github.com/mehdiFeghhi/ResearchFlow`
**Starting commit verified:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`, merge of PR #55)
**Application fixes produced during this milestone:** PR #56 (`fix/deployment-config-and-restore`, commit `3f9db53fd96c08a8f2d799be87a4d2d8fcc6e9d3`; see [`OUTSTANDING-ISSUES-REGISTER.md`](./OUTSTANDING-ISSUES-REGISTER.md))
**Final `main` after PR #56 merge:** `65591310825694befdf42d0865a6219f44429b44`

> **Authorization boundary:** no `v0.1.0` tag, GitHub Release, container image publication, DNS/firewall change or public deployment was created. This report is evidence only.

---

## 1. Phase 1 repository verification

| Check | Result | Evidence |
|---|---|---|
| Local `main` sync | **PASS** | `git fetch origin`; local `main` = `origin/main` = `git ls-remote origin refs/heads/main` = `ca01676f0d074afab2ffb75ce07c202e731d94c5` at start. |
| Working tree | **PASS (clean)** | `git status --short --branch` = `## main...origin/main`; only ignored local `.env` present. No tracked secrets; `git ls-files` contains only `*.env.example` templates. |
| Preserved user state | **PASS** | Existing `stash@{0}` (`On m2-multilingual-lexical: pre-consolidation WIP also preserved in worktrees/active/wip-m2`) left untouched. No user worktree/branch/artifact deleted. |
| Worktrees / branches | **PASS** | At start: only primary `main` worktree. Isolated worktrees used for this milestone under `/tmp/opencode/` (`rf-prq-worktree`, `rf-prq-fix`, `rf-prq-reports`). Local branches: `main`, `qualification/final-production-readiness`, `fix/deployment-config-and-restore`, `docs/final-production-readiness` (created for this milestone). Remote branches retained per repository convention (`origin/main`, `origin/release/v0.1.0-authorization-readiness`, merged fix branch). |
| Tags / releases | **PASS (expected pre-release state)** | Only existing documentation pre-release/tag `docs-walkthrough-2026-12`; **no `v0.1.0` tag or software release exists**. |
| Open PRs / issues | **None open at start** | No open PRs before PR #56; no public issues in repository query. |
| Branch protection | **PASS (ruleset active, not modified)** | Ruleset `main-protection` (`29466749`) active on default branch: deletion/non-fast-forward blocked, PR required, strict up-to-date, 9 required contexts: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python). Legacy branch-protection API returns 404 because governance is via rulesets. No protection/CI policy changed. |
| Required CI on `ca01676` | **PASS** | All 9 required check-runs `completed/success` on `ca01676`: CI run [`50502014035`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50502014035), Deployment smoke run [`50502014102`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50502014102), CodeQL run [`50502014034`](https://github.com/mehdiFeghhi/ResearchFlow/actions/runs/50502014034). |
| Recent merged PRs reviewed | **PASS** | PR #55 (release authorization package, `ca01676`), PR #54 (real-world qualification, `2a32176`), PR #53 (SMTP STARTTLS + Compose external-search fixes, `b82c541`), PR #52 (M2-4 publication), PR #51 (Next 16/Node 24/Browser E2E gate, `a38f9e2`). |
| CI on fix PR #56 | **PASS** | Required checks green on fix branch head `3f9db53`: CI run `50511867869`, CodeQL run `50511867709` (JS/TS + Python), Deployment smoke run `50511867704`; image-scan artifact re-inspected: policy PASS, 0 CRITICAL / 10 HIGH unchanged exceptions, image ID `sha256:0c2a1ca8d4f13beb3bbaabf679110b7d21d36901babed6556fe3eb202d08d8e6`. PR merged at `65591310825694befdf42d0865a6219f44429b44`. |
| Merged `main` required checks | **PASS** | All 9 required contexts green on `6559131`: CI run `50512895402`, Deployment smoke run `50512895365`, CodeQL run `50512895542`; merged-main image-scan artifact policy PASS, 0 CRITICAL / 10 HIGH unchanged exceptions, 0 blocking, image ID `sha256:ab8f75ea0b86328431f7c5bfd017fce3992d939f63ee49f02928dc037ace7245`. |
| Primary worktree preservation | **PASS** | All edits and builds occurred in isolated `/tmp/opencode/` worktrees. Accidental rehearsal artifacts created in primary during tool setup (empty `.qdrant-initialized`, `app/`, `backup/` from our own test commands, timestamp-verified) were removed; `git status` on primary remains clean and user `.env`/stash remain untouched. |

---

## 2. Documentation and implementation consistency summary

- **Active-doc link check:** 268 relative links across README, `.env.example`, deployment/operations/engineering/integration/security docs and release docs → **0 broken links**.
- **Stale legacy deployment documentation:** English and Chinese Vercel/Neon/Blob guides were already retired to redirect notices in PR #55; M9 host-native docs are marked profile-specific/historical. Remaining Vercel mentions are clearly labeled historical/compatibility notes.
- **Defects found and fixed by this milestone (PR #56):**
  1. `deploy/env/production.env.example` enabled `EMBEDDING_SERVICE_URL` with an empty API key (contradicting its own comment and failing production validation), omitted explicit email/trust-proxy/backup-identity settings; fixed and covered by an env-template regression test.
  2. `deploy/scripts/backup.sh` crashed when `AGENT_SANDBOX_ROOT` existed but had zero user homes (empty destination directory before writing `homes-manifest.json`); fixed and covered by a regression test.
  3. `deploy/scripts/restore-verify.sh` used libpq defaults instead of the `DATABASE_URL` host/port/user for psql/create/drop/restore/verification; fixed with explicit derived `POSTGRES_URL`/`TARGET_URL`, target identifier validation, restore-role/target-bucket documentation and safety/regression tests.
  4. `.env.example` stale `DEPLOYMENT.md` references, stale loopback-LLM wording and non-English comments corrected; production/operations docs updated for email configuration and auth-failure metrics.
- **Product/UI consistency** remains as validated in PR #55: ResearchFlow naming across six locales, provider-neutral generic settings default/copy, `AGENT_ENABLED=false` default, Compose non-Agent, six locale catalog parity and Persian/Arabic RTL behavior.
- **Historical documents** (M1/M2/qualification reports) are preserved as dated historical evidence; they are not treated as current operational instructions where superseded.

---

## 3. Health verdict

**Repository health: PASS for the release-candidate scope, with documented limitations.**
The starting `main` `ca01676` was clean, synchronized, governed by the active 9-check ruleset, and all required checks were green. Three real deployment defects found by the isolated rehearsal were fixed in focused PR #56 with regression tests and merged only after required checks passed. No unrelated refactoring, force-push, history rewrite, branch-protection change or public release action occurred.

**Still unverified / open by design:** public host/DNS/public-CA TLS/firewall and external scans, production off-host backup/alert destination, hosted/paid provider credentials, WebKit/manual assistive-technology sessions, and >12-user/HA/soak performance. See [`OUTSTANDING-ISSUES-REGISTER.md`](./OUTSTANDING-ISSUES-REGISTER.md).
