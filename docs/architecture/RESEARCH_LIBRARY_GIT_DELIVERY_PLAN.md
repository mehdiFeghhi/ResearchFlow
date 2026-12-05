# Research Library — Git Delivery and Repository Stabilization Plan

**Status:** `AUDIT AND PLANNING ONLY — NOT EXECUTED`
**Date:** 2026-12-02
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/llm-api-key-encryption`
**HEAD:** `36815e151c3a442004412acfcfb5eb64dfa54458`
**Scope:** L1a-11R.2 repository audit, ownership classification, dependency graph and safe commit design. No staging, commit, push, reset, clean, stash, rebase, checkout, restore or application-code change was performed. L1b was not started.

> **HEAD correction:** the task context quoted a 39-character SHA (`...412acfb5eb...`). The actual repository HEAD is the 40-character SHA above (`...412acfcfb5eb...`). The working tree otherwise matches the historical closure state.

> **SUPERSEDED — HISTORICAL DELIVERY PLAN (2026-12-02)**
>
> This document describes a **pre-C1** delivery plan and was explicitly marked `NOT EXECUTED` in its original context. C1 subsequently delivered the Platform + Research Library L1a implementation as one integrated commit (`2007ca2b51293177af4e1d2105e8ffecb4be5a8e`, `feat(research): deliver integrated platform and Research Library L1a`), which was merged into `main` at `1dfce350c4eae884cf3bb899a74313f56d658657`.
>
> The current Git/documentation stabilization process supersedes this plan. This document is retained as **historical evidence** only. Its HEAD values, file counts, commit sequence, approval checklist and execution instructions describe the pre-C1 working tree and **must not be interpreted as the current repository state**. Do not execute the plan as written.

---

## 1. Repository snapshot

### 1.1 Current state (before adding this plan)

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `36815e151c3a442004412acfcfb5eb64dfa54458` (`docs: rewrite README for ResearchFlow platform`) |
| Upstream tracking branch | `origin/feat/llm-api-key-encryption` |
| Ahead / behind upstream | `0 / 0` |
| Modified tracked files | **88** |
| Deleted tracked files | **0** |
| Staged files | **0** |
| Untracked top-level entries | **155** |
| Untracked files (recursive) | **202** |
| Total status entries | **243** (`88 + 155`) |
| `git diff --check` | **PASS** (exit 0) |
| Merge/rebase/cherry-pick in progress | **No** |
| Stashes | **None** |

Snapshot hashes recorded before this report:

```text
status_porcelain_sha256       30acffe14c79f3352c4e79737b252a31ca28b49031bc1ab3d3eef6623a302918
diff_sha256                   3777c48cfd70ad144e792821204415196f7ab0a0c754378c01bd8194ebe2f40e
status_porcelain_uall_sha256  01609f808361f43afd3e2603af6e0035fbc392fe46196b718c116f34ae6099ac
```

`git status --porcelain -uall` now reports 290 changed paths (88 modified + 202 untracked files). The historical 88/155 counts match the L1a-11 closure report's final state.

### 1.2 Has the repository changed since L1a-11R.1?

**No material change detected.**

Evidence:

- HEAD is unchanged at `36815e1`.
- Counts are still 88 modified, 155 untracked top-level, 0 staged, 0 deleted (243 status entries).
- `git diff --check` is still clean.
- The closure report's C-01 implementation is present in `apps/web/lib/library-access.ts` unchanged.
- No new tracked or untracked application paths were found beyond the closure inventory.

This plan adds one new untracked documentation file, `docs/architecture/RESEARCH_LIBRARY_GIT_DELIVERY_PLAN.md`. That is the only filesystem change made by this audit.

### 1.3 Remotes and divergence

| Remote | Fetch URL | Push URL |
|---|---|---|
| `origin` | `https://github.com/mehdiFeghhi/ResearchFlow.git` | `https://github.com/mehdiFeghhi/ResearchFlow.git` |
| `upstream` | `https://github.com/tshi92/paper-viewer.git` | `https://github.com/tshi92/paper-viewer.git` |

Remote checks (read-only `git ls-remote`, no fetch):

- `origin/feat/llm-api-key-encryption` = `36815e151c3a442004412acfcfb5eb64dfa54458` (same as local HEAD).
- Local branch is 0 ahead / 0 behind its upstream.
- `origin/main` and `upstream/main` differ from each other, but neither is the tracked base for this branch.
- No remote divergence, no forced update and no potential conflict at audit time.

### 1.4 Existing history

The branch is 4 commits ahead of `origin/main`:

```text
36815e1 docs: rewrite README for ResearchFlow platform
8d209db feat(research): deliver complete ResearchFlow collaboration platform
81edda5 fix(security): bind LLM credentials to provider destination
970d190 feat(security): encrypt LLM API keys at rest
```

`origin/main` is at `f68223d` (`feat: pin PDFs on save and prune snapshots of papers nobody saved (#62)`).

### 1.5 Untracked directories

The 155 top-level untracked entries collapse 202 files. Untracked directories are:

```text
apps/web/app/(dashboard)/library/[resourceId]/
apps/web/app/(dashboard)/projects/
apps/web/app/(dashboard)/reports/
apps/web/app/(dashboard)/tasks/
apps/web/app/api/w/[workspaceId]/discussions/
apps/web/app/api/w/[workspaceId]/findings/
apps/web/app/api/w/[workspaceId]/library/
apps/web/app/api/w/[workspaceId]/papers/[paperId]/project/
apps/web/app/api/w/[workspaceId]/projects/
apps/web/app/api/w/[workspaceId]/reports/
apps/web/app/api/w/[workspaceId]/research-tasks/
apps/web/app/api/w/[workspaceId]/retrieval/
packages/db/prisma/migrations/20261129120000_p4t01_research_tasks/
packages/db/prisma/migrations/20261129130000_p4t02_task_assignments/
packages/db/prisma/migrations/20261129140000_p4t03_task_dependencies/
packages/db/prisma/migrations/20261129150000_p4t04_task_deliverables/
packages/db/prisma/migrations/20261129160000_p4t05_task_activity/
packages/db/prisma/migrations/20261129170000_p4t07_departure_attribution/
packages/db/prisma/migrations/20261129180000_p5t01_reading_outputs/
packages/db/prisma/migrations/20261129190000_p5t03_discussions/
packages/db/prisma/migrations/20261129200000_p5t04_permissions_audit/
packages/db/prisma/migrations/20261130120000_t2_2_projects/
packages/db/prisma/migrations/20261130130000_t3_1_document_tenancy/
packages/db/prisma/migrations/20261130140000_t3_1_document_version_paper_identity/
packages/db/prisma/migrations/20261130150000_l1a01_library_resource_catalog/
packages/db/prisma/migrations/20261201120000_l1a02_library_resource_archive_consistency/
packages/db/prisma/migrations/20261201160000_l1a06_library_management_audit/
packages/db/prisma/migrations/20261201170000_l1a07_library_lifecycle_audit/
packages/db/prisma/migrations/20261201180000_l1a08_library_reference_audit/
```

---

## 2. File ownership matrix

Legend:

- **A** — P4 human research tasks.
- **B** — P5 reading outputs, findings, discussions.
- **C** — T2 Projects.
- **D** — T3 document tenancy.
- **E** — L1a-01/02 catalog/archive consistency.
- **F** — L1a-03/04 access resolver/composition.
- **G** — L1a-05/06/07/08 catalog/management/lifecycle/references.
- **H** — L1a-09/10/11 security/validation/closure.
- **I** — Solidtime.
- **J** — shared platform infrastructure/architecture.
- **K** — other completed or deferred documentation/work.
- **L** — unknown (none found).

Commit groups are defined in §4. Confidence is `High` for clearly named/owned paths and `Medium` for mixed files or broad architecture documents. No path was forced into L1a ownership.

| Path | Change | Owner | Mixed | Dependencies | Commit | Confidence |
|---|---|---|---|---|---|---|
| `apps/web/app/(dashboard)/conferences/catalog-list.tsx` | modified | F — L1a-04 read-scope composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/(dashboard)/conferences/page.tsx` | modified | F — L1a-04 read-scope composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/(dashboard)/library/loading.tsx` | modified | G — L1a library UI | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/page.tsx` | modified | C/G — L1a-05 catalog + T2 project filter (mixed) | Yes | L1a-05 + T2 project filter | C1 | Medium |
| `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` | modified | C/F/G — T2 + L1a access/archive (mixed) | Yes | T2 projects + L1a-03/07 | C1 | Medium |
| `apps/web/app/(dashboard)/researchers/page.tsx` | modified | F — L1a-04 read-scope composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/(dashboard)/today/page.tsx` | modified | F — L1a-04 read-scope composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/(dashboard)/topics/page.tsx` | modified | F — L1a-04 read-scope composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/activities/route.test.ts` | modified | A/B/F — P4/P5 activity + L1a scope (mixed) | Yes | P4/P5 activity + L1a-04 | C1 | Medium |
| `apps/web/app/api/activities/route.ts` | modified | A/B/F — P4/P5 activity + L1a scope (mixed) | Yes | P4/P5 activity + L1a-04 | C1 | Medium |
| `apps/web/app/api/papers/[paperId]/analyze/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/analyze/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/area-image/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/annotations/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/annotations/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/arxiv-pdf/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/chat/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/comments/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/comments/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/download/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/file/route.test.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/file/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/labels/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/reading-state/route.ts` | modified | F — L1a-04 paper access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/papers/[paperId]/remove/route.ts` | modified | G — L1a-07 archive route | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/papers/[paperId]/save/route.test.ts` | modified | E — L1a-01/02 creation/save path | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/app/api/papers/[paperId]/save/route.ts` | modified | E — L1a-01/02 creation/save path | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/app/api/papers/ingest/route.ts` | modified | E — L1a-01/02 creation/save path | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/app/api/papers/route.ts` | modified | E — L1a-01/02 creation/save path | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/app/api/tasks/[taskId]/route.test.ts` | modified | F — L1a-04 task redaction | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/tasks/[taskId]/route.ts` | modified | F — L1a-04 task redaction | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/tasks/route.test.ts` | modified | F — L1a-04 task redaction | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/tasks/route.ts` | modified | F — L1a-04 task redaction | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/files/[fileId]/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/files/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.test.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/topics/[topicId]/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/topics/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/topics/[topicId]/papers/route.ts` | modified | F — L1a-04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/app/messages.test.ts` | modified | A/B/E/G — mixed message test | Yes | P4/P5/L1a message tests | C1 | Medium |
| `apps/web/components/app-shell.tsx` | modified | A/B/C — P4/P5/T2 navigation (mixed) | Yes | P4/P5/T2 navigation | C1 | Medium |
| `apps/web/components/contribution-panel.tsx` | modified | K — P3-T07-2 fix | No | independent | C4 | Medium |
| `apps/web/components/more-topics.tsx` | modified | C/G — L1a-05 filter params + T2 project (mixed) | Yes | L1a-05 + T2 project param | C1 | Medium |
| `apps/web/components/paper-preview.tsx` | modified | G — L1a-07 archived preview | No | L1a-01..04 | C1 | High |
| `apps/web/components/paper-workspace.tsx` | modified | C/G — T2 + L1a mixed | Yes | T2 projects + L1a-07 | C1 | Medium |
| `apps/web/components/remove-paper-button.tsx` | modified | G — L1a-07 archive UI | No | L1a-01..04 | C1 | High |
| `apps/web/lib/background/activities.test.ts` | modified | A/B — P4/P5 activity | Yes | P4/P5 activity | C1 | Medium |
| `apps/web/lib/background/activities.ts` | modified | A/B — P4/P5 activity | Yes | P4/P5 activity | C1 | Medium |
| `apps/web/lib/background/serialize.ts` | modified | F — L1a-04 task redaction | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/background/workspace-guard.test.ts` | modified | H — L1a-09 background authorization | No | L1a-01..08, P4/P5 | C1 | High |
| `apps/web/lib/background/workspace-guard.ts` | modified | H — L1a-09 background authorization | No | L1a-01..08, P4/P5 | C1 | High |
| `apps/web/lib/contribution-ui.test.ts` | modified | K — P3-T07-2 fix | No | independent | C4 | Medium |
| `apps/web/lib/contribution-ui.ts` | modified | K — P3-T07-2 fix | No | independent | C4 | Medium |
| `apps/web/lib/contributions.test.ts` | modified | F — L1a-04 scope composition/test | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/contributions.ts` | modified | F — L1a-04 scope composition/test | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-dedup.ts` | modified | F — L1a-04 dedup scope | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/paper-access.ts` | modified | F — L1a-03/04 access composition | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/topic-api.test.ts` | modified | F — L1a-04 scope composition/test | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/workspace-management.test.ts` | modified | A — P4 departure/attribution | No | P4-T05 | C1 | High |
| `apps/web/lib/workspace-management.ts` | modified | A — P4 departure/attribution | No | P4-T05 | C1 | High |
| `apps/web/messages/en.json` | modified | A/B/C/E/F/G — mixed message catalogs | Yes | P4/P5/T2/L1a message keys | C1 | Medium |
| `apps/web/messages/zh.json` | modified | A/B/C/E/F/G — mixed message catalogs | Yes | P4/P5/T2/L1a message keys | C1 | Medium |
| `apps/web/package.json` | modified | J — shared package/test config | No | shared test scripts | C1 | Medium |
| `apps/web/vitest.config.ts` | modified | J — shared package/test config | No | all web tests | C1 | Medium |
| `docs/ARCHITECTURE_AUDIT.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/EMBEDDING_ARCHITECTURE.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/AI_RAG_ARCHITECTURE.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/ARCHITECTURAL_DECISIONS.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/DATA_MODEL.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/DEVELOPMENT_ROADMAP.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/DOCUMENT_INTELLIGENCE.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/IMPLEMENTATION_PLAN.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/P0-product-decisions.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/P3-PRODUCT-DECISIONS.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/SECURITY_DESIGN.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/SYSTEM_ARCHITECTURE.md` | modified | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `packages/core/package.json` | modified | J — shared package exports | No | platform base | C1 | Medium |
| `packages/core/src/permissions.ts` | modified | C — T2 + P4 permissions (mixed) | Yes | Workspace foundation | C1 | High |
| `packages/core/src/visibility.ts` | modified | B — P5 visibility | No | P4 tasks; visibility | C1 | High |
| `packages/core/tests/permissions.test.ts` | modified | C — T2 + P4 permissions (mixed) | Yes | Workspace foundation | C1 | High |
| `packages/db/package.json` | modified | J — shared package config | No | shared exports/scripts | C1 | Medium |
| `packages/db/prisma/schema.prisma` | modified | A/B/C/D/E/F/G/H — mixed schema | Yes | P4/P5/T2/T3 + L1a migration chain | C1 | Medium |
| `apps/web/app/(dashboard)/library/[resourceId]/manage/page.test.tsx` | untracked | G — L1a library UI test | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/[resourceId]/manage/page.tsx` | untracked | G — L1a library UI | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/[resourceId]/page.test.tsx` | untracked | G — L1a library UI test | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/[resourceId]/page.tsx` | untracked | G — L1a library UI | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/error.test.tsx` | untracked | G — L1a library UI | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/error.tsx` | untracked | G — L1a library UI | No | L1a-01..04 | C1 | High |
| `apps/web/app/(dashboard)/library/page.test.tsx` | untracked | C/G — L1a-05 catalog + T2 project mock (mixed) | Yes | L1a-05 + T2 project mock | C1 | Medium |
| `apps/web/app/(dashboard)/projects/page.tsx` | untracked | C — T2 UI | No | Workspace foundation | C1 | High |
| `apps/web/app/(dashboard)/reports/page.tsx` | untracked | B — P5 UI | No | L1a-03 resolver | C1 | High |
| `apps/web/app/(dashboard)/tasks/page.tsx` | untracked | A — P4 UI | No | L1a-03 resolver | C1 | High |
| `apps/web/app/api/papers/[paperId]/remove/route.test.ts` | untracked | G — L1a-07 archive route | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/papers/ingest/route.test.ts` | untracked | E — L1a-01/02 creation/save path | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/app/api/w/[workspaceId]/discussions/[discussionId]/route.test.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/discussions/[discussionId]/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/discussions/route.test.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/discussions/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/[findingId]/archive/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/[findingId]/publish/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/[findingId]/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/[findingId]/share/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/route.test.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/findings/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/projects/[projectId]/route.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/projects/route.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/route.test.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/route.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/tasks/[taskId]/route.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/tasks/route.ts` | untracked | G — L1a-08 references API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts` | untracked | G — L1a-05/06 library API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.ts` | untracked | G — L1a-05/06 library API | No | L1a-01..04 | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/project/route.test.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/project/route.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/projects/[projectId]/route.test.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/projects/[projectId]/route.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/projects/route.test.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/projects/route.ts` | untracked | C — T2 projects API | No | Workspace foundation | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/[reportId]/archive/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/[reportId]/publish/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/[reportId]/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/[reportId]/share/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/route.test.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/reports/route.ts` | untracked | B — P5 outputs/discussions API | No | P4 tasks; visibility | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/archive/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/assignment/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/[dependencyId]/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/dependencies/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/transition/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/progress/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/progress/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/route.test.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/research-tasks/route.ts` | untracked | A — P4 tasks API | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts` | untracked | J — T4-1 retrieval API | No | platform base | C1 | Medium |
| `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` | untracked | J — T4-1 retrieval API | No | platform base | C1 | Medium |
| `apps/web/components/discussion-thread.test.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/discussion-thread.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/library-reference-manager.tsx` | untracked | G — L1a-06/08 UI | No | L1a-01..04 | C1 | High |
| `apps/web/components/library-reference-overview.tsx` | untracked | G — L1a-06/08 UI | No | L1a-01..04 | C1 | High |
| `apps/web/components/library-resource-settings.tsx` | untracked | G — L1a-06/08 UI | No | L1a-01..04 | C1 | High |
| `apps/web/components/markdown-editor.test.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/markdown-editor.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/project-manager.tsx` | untracked | C — T2 UI | No | Workspace foundation | C1 | High |
| `apps/web/components/project-picker.tsx` | untracked | C — T2 UI | No | Workspace foundation | C1 | High |
| `apps/web/components/research-outputs-panel.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/research-outputs-ui.test.tsx` | untracked | B — P5 UI | No | P4 tasks; visibility | C1 | High |
| `apps/web/components/research-task-activity.tsx` | untracked | A — P4 UI | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/components/research-task-deliverable-form.tsx` | untracked | A — P4 UI | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/components/research-task-panel.tsx` | untracked | A — P4 UI | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/components/research-task-ui.test.tsx` | untracked | A — P4 UI | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/discussion-ui.test.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/discussion-ui.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/discussions.db.test.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/discussions.ts` | untracked | B — P5 service/test | No | L1a-03 resolver | C1 | High |
| `apps/web/lib/library-access-composition.db.test.ts` | untracked | F — L1a-03 resolver/composition tests | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-access-composition.test.ts` | untracked | F — L1a-03 resolver/composition tests | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-access.db.test.ts` | untracked | F — L1a-03 resolver/composition tests | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-access.test.ts` | untracked | F — L1a-03 resolver/composition tests | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-access.ts` | untracked | F — L1a-03 resolver/composition tests | No | L1a-01/02/03 | C1 | High |
| `apps/web/lib/library-catalog-detail.test.ts` | untracked | C/G — L1a-05 catalog + T2 project facets (mixed) | Yes | L1a-05 + T2 project facets | C1 | Medium |
| `apps/web/lib/library-catalog.db.test.ts` | untracked | C/G — L1a-05 catalog + T2 project facets (mixed) | Yes | L1a-05 + T2 project facets | C1 | Medium |
| `apps/web/lib/library-catalog.test.ts` | untracked | C/G — L1a-05 catalog + T2 project facets (mixed) | Yes | L1a-05 + T2 project facets | C1 | Medium |
| `apps/web/lib/library-catalog.ts` | untracked | C/G — L1a-05 catalog + T2 project facets (mixed) | Yes | L1a-05 + T2 project facets | C1 | Medium |
| `apps/web/lib/library-references.db.test.ts` | untracked | G — L1a-05/06/07/08 service/test | No | L1a-01..04 | C1 | High |
| `apps/web/lib/library-references.ts` | untracked | G — L1a-05/06/07/08 service/test | No | L1a-01..04 | C1 | High |
| `apps/web/lib/library-resource-creation-paths.test.ts` | untracked | E — L1a-01/02 creation-path test | No | P4-T01, T2-2, schema | C1 | High |
| `apps/web/lib/library-resource-lifecycle.db.test.ts` | untracked | G — L1a-05/06/07/08 service/test | No | L1a-01..04 | C1 | High |
| `apps/web/lib/library-resource-management.db.test.ts` | untracked | G — L1a-05/06/07/08 service/test | No | L1a-01..04 | C1 | High |
| `apps/web/lib/library-resource-management.ts` | untracked | G — L1a-05/06/07/08 service/test | No | L1a-01..04 | C1 | High |
| `apps/web/lib/library-security.db.test.ts` | untracked | H — L1a-09 security test | No | L1a-01..08, P4/P5 | C1 | High |
| `apps/web/lib/project-api.ts` | untracked | C — T2 service/test | No | Workspace foundation | C1 | High |
| `apps/web/lib/projects.db.test.ts` | untracked | C — T2 service/test | No | L1a-01/02 schema | C1 | High |
| `apps/web/lib/projects.ts` | untracked | C — T2 service/test | No | L1a-03 resolver | C1 | High |
| `apps/web/lib/research-output-ui.test.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/research-output-ui.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/research-outputs-permissions.db.test.ts` | untracked | B — P5 service/test | No | P4 tasks; visibility | C1 | High |
| `apps/web/lib/research-outputs.db.test.ts` | untracked | B — P5 service/test | No | L1a-01/02 schema | C1 | High |
| `apps/web/lib/research-outputs.ts` | untracked | B — P5 service/test | No | L1a-03 resolver | C1 | High |
| `apps/web/lib/research-task-activity.db.test.ts` | untracked | A — P4 service/test | No | L1a-01/02 schema | C1 | High |
| `apps/web/lib/research-task-activity.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-task-activity.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-task-deliverables.db.test.ts` | untracked | A — P4 service/test | No | L1a-01/02 schema | C1 | High |
| `apps/web/lib/research-task-departure.db.test.ts` | untracked | A — P4 service/test | No | L1a-01/02 schema | C1 | High |
| `apps/web/lib/research-task-dependencies.db.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-task-progress.db.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-task-ui.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-task-ui.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-tasks.db.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-tasks.test.ts` | untracked | A — P4 service/test | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/lib/research-tasks.ts` | untracked | A — P4 service/test | No | L1a-03 resolver | C1 | High |
| `apps/web/lib/retrieval.db.test.ts` | untracked | J — T4-1 retrieval service/test | No | platform base | C1 | Medium |
| `apps/web/lib/retrieval.test.ts` | untracked | J — T4-1 retrieval service/test | No | platform base | C1 | Medium |
| `apps/web/lib/retrieval.ts` | untracked | J — T4-1 retrieval service/test | No | L1a-03 resolver | C1 | Medium |
| `apps/web/tests/library-l1a05.spec.ts` | untracked | G — L1a browser spec | No | L1a-01..04 | C1 | High |
| `apps/web/tests/library-lifecycle.spec.ts` | untracked | G — L1a browser spec | No | L1a-01..04 | C1 | High |
| `apps/web/tests/library-management.spec.ts` | untracked | G — L1a browser spec | No | L1a-01..04 | C1 | High |
| `apps/web/tests/library-references.spec.ts` | untracked | G — L1a browser spec | No | L1a-01..04 | C1 | High |
| `apps/web/tests/library-security.spec.ts` | untracked | H — L1a-09 browser spec | No | L1a-01..08, P4/P5 | C1 | High |
| `apps/web/tests/project-filing.spec.ts` | untracked | C — T2 browser spec | No | L1a-05 library page + T2 API | C1 | High |
| `apps/web/tests/research-outputs.spec.ts` | untracked | B — P5 browser spec | No | P4 tasks; visibility | C1 | High |
| `apps/web/tests/research-task-board.spec.ts` | untracked | A — P4 browser spec | No | P1/P3 base; P4 chain | C1 | High |
| `apps/web/tests/research-tasks.spec.ts` | untracked | A — P4 browser spec | No | P1/P3 base; P4 chain | C1 | High |
| `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md` | untracked | K — future/shared design doc | No | independent | C5 | Medium |
| `docs/architecture/FUTURE-RESEARCH-LINEAGE.md` | untracked | K — future/shared design doc | No | independent | C5 | Medium |
| `docs/architecture/P3-T07-2-FIX-REPORT.md` | untracked | K — P3-T07-2 report | No | independent | C4 | Medium |
| `docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-CLOSURE-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-IMPLEMENTATION-PLAN.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T01-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T02-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T03-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T04-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T05-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T07-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T08-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P4-T4-1-IMPLEMENTATION-REPORT.md` | untracked | A — P4 report | No | C1 | C3 | High |
| `docs/architecture/P5-CLOSURE-REPORT.md` | untracked | B — P5 report | No | C1 | C3 | High |
| `docs/architecture/P5-T01-IMPLEMENTATION-REPORT.md` | untracked | B — P5 report | No | C1 | C3 | High |
| `docs/architecture/P5-T02-IMPLEMENTATION-REPORT.md` | untracked | B — P5 report | No | C1 | C3 | High |
| `docs/architecture/P5-T03-IMPLEMENTATION-REPORT.md` | untracked | B — P5 report | No | C1 | C3 | High |
| `docs/architecture/P5-T04-IMPLEMENTATION-REPORT.md` | untracked | B — P5 report | No | C1 | C3 | High |
| `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` | untracked | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/PHASE-2-CLOSURE-AUDIT.md` | untracked | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` | untracked | J — platform/phase architecture doc | No | C1 | C3 | Medium |
| `docs/architecture/QDRANT_ALIGNMENT.md` | untracked | K — future/shared design doc | No | independent | C5 | Medium |
| `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` | untracked | H — L1a security/closure/architecture doc | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md` | untracked | H — L1a security/closure/architecture doc | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md` | untracked | E — L1a-01/02 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_02_IMPLEMENTATION_REPORT.md` | untracked | E — L1a-01/02 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_03_IMPLEMENTATION_REPORT.md` | untracked | F — L1a-03/04 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_04_IMPLEMENTATION_REPORT.md` | untracked | F — L1a-03/04 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md` | untracked | G — L1a-05..08 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_06_IMPLEMENTATION_REPORT.md` | untracked | G — L1a-05..08 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_07_IMPLEMENTATION_REPORT.md` | untracked | G — L1a-05..08 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_08_IMPLEMENTATION_REPORT.md` | untracked | G — L1a-05..08 report | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md` | untracked | H — L1a security/closure/architecture doc | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md` | untracked | H — L1a security/closure/architecture doc | No | C1 | C2 | High |
| `docs/architecture/RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` | untracked | H — L1a security/closure/architecture doc | No | C1 | C2 | High |
| `docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` | untracked | I — Solidtime assessment | No | independent | C5 | High |
| `docs/architecture/T2-2-IMPLEMENTATION-REPORT.md` | untracked | C — T2 report | No | C1 | C3 | High |
| `docs/architecture/T3-1-IMPLEMENTATION-REPORT.md` | untracked | D — T3 report | No | C1 | C3 | High |
| `docs/architecture/UX_UI_AUDIT.md` | untracked | K — future/shared design doc | No | independent | C5 | Medium |
| `packages/core/src/discussions.ts` | untracked | B — P5 core | No | P4 tasks; visibility | C1 | High |
| `packages/core/src/research-outputs.ts` | untracked | B — P5 core | No | P4 tasks; visibility | C1 | High |
| `packages/core/src/research-tasks.ts` | untracked | A — P4 core | No | P1/P3 base; P4 chain | C1 | High |
| `packages/core/tests/discussions.test.ts` | untracked | B — P5 core | No | P4 tasks; visibility | C1 | High |
| `packages/core/tests/research-outputs.test.ts` | untracked | B — P5 visibility | No | P4 tasks; visibility | C1 | High |
| `packages/core/tests/research-tasks.test.ts` | untracked | A — P4 core | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129120000_p4t01_research_tasks/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129130000_p4t02_task_assignments/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129140000_p4t03_task_dependencies/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129150000_p4t04_task_deliverables/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129160000_p4t05_task_activity/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129170000_p4t07_departure_attribution/migration.sql` | untracked | A — P4 migration | No | P1/P3 base; P4 chain | C1 | High |
| `packages/db/prisma/migrations/20261129180000_p5t01_reading_outputs/migration.sql` | untracked | B — P5 migration | No | P4 tasks; visibility | C1 | High |
| `packages/db/prisma/migrations/20261129190000_p5t03_discussions/migration.sql` | untracked | B — P5 migration | No | P4 tasks; visibility | C1 | High |
| `packages/db/prisma/migrations/20261129200000_p5t04_permissions_audit/migration.sql` | untracked | B — P5 migration | No | P4 tasks; visibility | C1 | High |
| `packages/db/prisma/migrations/20261130120000_t2_2_projects/migration.sql` | untracked | C — T2 migration | No | Workspace foundation | C1 | High |
| `packages/db/prisma/migrations/20261130130000_t3_1_document_tenancy/migration.sql` | untracked | D — T3 migration | No | Workspace/PaperFile | C1 | High |
| `packages/db/prisma/migrations/20261130140000_t3_1_document_version_paper_identity/migration.sql` | untracked | D — T3 migration | No | Workspace/PaperFile | C1 | High |
| `packages/db/prisma/migrations/20261130150000_l1a01_library_resource_catalog/migration.sql` | untracked | E — L1a migration | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/prisma/migrations/20261201120000_l1a02_library_resource_archive_consistency/migration.sql` | untracked | E — L1a migration | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/prisma/migrations/20261201160000_l1a06_library_management_audit/migration.sql` | untracked | G — L1a audit enum migration | No | L1a-01..04 | C1 | High |
| `packages/db/prisma/migrations/20261201170000_l1a07_library_lifecycle_audit/migration.sql` | untracked | G — L1a audit enum migration | No | L1a-01..04 | C1 | High |
| `packages/db/prisma/migrations/20261201180000_l1a08_library_reference_audit/migration.sql` | untracked | G — L1a audit enum migration | No | L1a-01..04 | C1 | High |
| `packages/db/scripts/backfill-library-resources.ts` | untracked | E — L1a-01/02 DB service/backfill | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/src/library-resources.ts` | untracked | E — L1a-01/02 DB service/backfill | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/tests/document-tenancy-migration.test.ts` | untracked | D — T3 DB tests | No | Workspace/PaperFile | C1 | High |
| `packages/db/tests/document-tenancy.db.test.ts` | untracked | D — T3 DB tests | No | Workspace/PaperFile | C1 | High |
| `packages/db/tests/library-resource-backfill-migration.test.ts` | untracked | E — L1a-01/02 DB tests | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/tests/library-resource-backfill.db.test.ts` | untracked | E — L1a-01/02 DB tests | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/tests/library-resource-migration.test.ts` | untracked | E — L1a-01/02 DB tests | No | P4-T01, T2-2, schema | C1 | High |
| `packages/db/tests/library-resource.db.test.ts` | untracked | E — L1a-01/02 DB tests | No | P4-T01, T2-2, schema | C1 | High |
| `docs/architecture/RESEARCH_LIBRARY_GIT_DELIVERY_PLAN.md` | new (this audit) | H — delivery plan | No | C1 | C2 | High |

---

## 3. Dependency graph

### 3.1 Database and migration chain

The working tree contains **54 migrations**; 17 are new relative to HEAD:

| Feature | Migrations | Depends on |
|---|---|---|
| P4 tasks | `20261129120000`–`20261129170000` (T01, T02, T03, T04, T05, T07) | P1 workspace/activity foundation |
| P5 outputs | `20261129180000`–`20261129200000` (T01, T03, T04) | P4-T01 (Discussion task anchor); WorkspacePaper; User |
| T2 Projects | `20261130120000_t2_2_projects` | P1 workspace; `WorkspacePaper` |
| T3 document tenancy | `20261130130000`, `20261130140000` | P1 `PaperFile`/`WorkspacePaper`; Postgres |
| L1a catalog | `20261130150000_l1a01_library_resource_catalog` | P4-T01 `ResearchTask`; T2 `Project`; `WorkspacePaper` |
| L1a archive consistency | `20261201120000_l1a02_*` | L1a-01 `LibraryResource` |
| L1a audit enums | `20261201160000`, `20261201170000`, `20261201180000` | L1a-01; existing `AuditAction` enum |

Critical edges:

```text
P4-T01 ResearchTask ─┐
T2-2 Project ────────┼──> L1a-01 LibraryResourceTask / LibraryResourceProject
WorkspacePaper ──────┘

L1a-01 ──> L1a-02 archive/constraint replacement
L1a-01 ──> L1a-06/07/08 audit enum values
```

L1a cannot be migrated before P4-T01 and T2-2. The L1a migration chain cannot be split from `schema.prisma` without producing a schema/migration drift.

### 3.2 Code dependency graph

```text
HEAD platform base
  │
  ├── L1a-01/02 `packages/db/src/library-resources.ts` + creation paths
  │        └── schema/migrations
  │
  ├── L1a-03 `apps/web/lib/library-access.ts` (resolver)
  │        ├── L1a-04 `paper-access.ts`, `library-dedup.ts`, `contributions.ts`
  │        ├── P4 services `research-tasks.ts`
  │        ├── P5 services `research-outputs.ts`, `discussions.ts`
  │        ├── T2 service `projects.ts`
  │        └── T4-1 `retrieval.ts`
  │
  ├── L1a-05 `library-catalog.ts` + library page/detail
  │        └── T2 project filter/facets
  │
  ├── L1a-06/07 `library-resource-management.ts` + manage page
  │        └── L1a-08 `library-references.ts`
  │
  └── L1a-09 `background/workspace-guard.ts` + route composition
```

Hard cross-feature edges discovered:

1. **Platform code imports the L1a resolver.** `apps/web/lib/projects.ts`, `research-tasks.ts`, `research-outputs.ts`, `discussions.ts`, `retrieval.ts`, `app/(dashboard)/tasks/page.tsx` and `app/(dashboard)/reports/page.tsx` import `libraryResourceReadScopeWhere` from `library-access.ts`. A "platform-only" baseline commit would not typecheck without L1a-03.
2. **Platform DB tests create L1a rows.** P4/P5/T2 `.db.test.ts` suites create `LibraryResource` rows and call P4/P5 services through the L1a read filter. They require the L1a-01/02 schema and migration chain.
3. **T2 browser acceptance depends on L1a-05.** `apps/web/tests/project-filing.spec.ts` filters the library with `?project=...`; that filter is implemented in the L1a-05 library page.
4. **Platform navigation is mixed.** `app-shell.tsx` adds `/projects`, `/reports` and `/tasks` in one hunk.
5. **Paper page is mixed.** It adds T2 project filing, L1a read/archive authorization, and L1a-07 archived preview/manage links in the same file.
6. **Paper/content routes are mixed.** Existing P1/P3 handlers now call `canAccessPaperForUser`, `canMutatePaperForUser` or `libraryResourceReadScopeWhere`; the old handler body and new authorization are interleaved.
7. **Messages and package files are mixed.** The two catalogs add 330 keys across P4/P5/T2/L1a; package JSONs add scripts/exports for several features.
8. **Manage page combines L1a-06 and L1a-08.** `library/[resourceId]/manage/page.tsx` loads both management and reference data.
9. **Library page combines L1a-05 and T2.** It renders project filters/facets and L1a catalog rows/manage links.

### 3.3 Test dependency graph

```text
Prisma schema/migrations
  ├── DB migration static tests
  ├── L1a PostgreSQL suites (89 tests)
  ├── P4/P5/T2 PostgreSQL suites
  └── background/security suites
        │
        └── Web unit/API tests (1,032 passed per closure)
              │
              └── Playwright (L1a 41 + P4/P5/T2 specs)
```

Required order: schema/migrations → DB tests → web unit/API → production build → Playwright. Playwright must not run before a migrated database and built application exist.

---

## 4. Proposed commit sequence

### 4.1 Recommendation: one integrated code commit, then documentation

The previously proposed five-commit sequence is **not safe as written**. The platform services and tests depend on L1a-03/01/02; a platform-only baseline either fails to typecheck or fails its DB tests. A strict L1a-only split would require hunk-level reconstruction of platform files and would leave known-incomplete intermediate states.

The recommended sequence is therefore:

| # | Commit | Purpose | Files |
|---|---|---|---|
| **C1** | `feat(research): deliver P4/P5/T2/T3 platform and Research Library L1a` | Integrated, internally consistent code/schema/migration/test baseline | 235 |
| **C2** | `docs(library): record L1a implementation, security validation and closure` | L1a reports, L0 gate, assessment and this plan | 14 (13 existing + this plan) |
| **C3** | `docs(research): record P4/P5/T2/T3 closure and architecture updates` | Prerequisite platform reports and architecture documentation | 33 |
| **C4** | `fix(contributions): retain filter options across contribution pages` | P3-T07-2 fix, independent of L1a | 4 |
| **C5** | `docs(architecture): add deferred Agent, Qdrant, lineage, UX and Solidtime assessments` | Deferred/shared design documentation; optional | 5 |

C1 is intentionally labelled as an integrated platform + L1a commit. It is **not** an L1a-only commit. C2–C5 are documentation/independent work and do not change runtime behaviour.

### 4.2 C1 — integrated platform + L1a code

- **Commit number:** 1
- **Message:** `feat(research): deliver P4/P5/T2/T3 platform and Research Library L1a`
- **Body:**
  - P4 — human ResearchTask foundation, assignment, dependencies, deliverables, activity, departure attribution and board/rollups (T01–T05, T07–T08; T06 remains decision-gated).
  - P5 — reading reports, findings, discussions, permissions/audit and contribution activity (T01–T04; citation/AI publish remain deferred).
  - T2-2 — Projects and `WorkspacePaper.projectId` filing/retrieval.
  - T3-1 — Workspace-owned `Document`/`DocumentVersion` tenancy.
  - T4-1 — partial retrieval recovery and project scope.
  - L1a-01–L1a-09 — WORKSPACE-only Library catalog, archive consistency, access resolver/composition, catalog UI, management/lifecycle, references and security hardening.
  - Schema and 17 new migrations (54 total).
- **Included files:** 235 paths: 73 modified code/config paths + 162 untracked code/test/migration/schema paths. The exact list is the set of matrix rows with commit group `C1` in §2; do not use `git add -A`.
- **Key included groups:**
  - `packages/db/prisma/schema.prisma` and all 17 new migrations.
  - `packages/db/src/library-resources.ts`, backfill script/tests, DB migration/static tests.
  - `packages/core/src/{research-tasks,research-outputs,discussions,visibility,permissions}.ts` and tests.
  - P4/P5/T2/T3 services, API routes, pages, components and tests.
  - L1a resolver, creation paths, access composition, catalog/management/references, UI and Playwright specs.
  - `apps/web/messages/{en,zh}.json`, `apps/web/package.json`, `packages/{core,db}/package.json`, `apps/web/vitest.config.ts`.
- **Explicitly excluded:** all `docs/**` changes, the three P3-T07-2 code/test files and the P3-T07-2 report.
- **Dependencies:** none beyond current HEAD for code order; internally all 54 migrations must be applied together.
- **Expected repository state afterward:** typechecks pass; all 54 migrations form one chain; the app is runnable with L1a WORKSPACE-only. Only documentation and the independent P3-T07-2 fix remain uncommitted.
- **Required tests:** full C1 verification in §6.
- **Rollback:** revert the commit before deployment; migrations are additive but Prisma has no automatic down migrations. If already deployed, restore from backup or use the documented L1a drop/rollback rehearsal; do not delete or rewrite existing work.

### 4.3 C2 — L1a documentation

- **Commit number:** 2
- **Message:** `docs(library): record L1a implementation, security validation and closure`
- **Included files:** 13 L1a documents plus this delivery plan:
  - `RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`
  - `RESEARCH_LIBRARY_L0_DECISION_GATE.md`
  - `RESEARCH_LIBRARY_L1A_01_IMPLEMENTATION_REPORT.md` … `L1A_11_CLOSURE_REPORT.md`
  - `RESEARCH_LIBRARY_GIT_DELIVERY_PLAN.md` (this plan)
- **Dependencies:** C1.
- **Expected state:** documentation only; no runtime/schema/API change.
- **Required tests:** markdown link/status consistency review; no code tests required. The final combined code state is still covered by C1 tests.
- **Rollback:** revert the documentation commit.

### 4.4 C3 — platform and architecture documentation

- **Commit number:** 3
- **Message:** `docs(research): record P4/P5/T2/T3 closure and architecture updates`
- **Included files:** 33 documentation paths: 12 modified architecture documents plus P4/P5/T2/T3 reports, Phase 2/3 audits and the T4-1 report.
- **Dependencies:** C1 (implementation evidence).
- **Expected state:** documentation only; no runtime/schema/API change.
- **Required tests:** documentation consistency review. Note that several modified architecture files also contain Phase 3H/Qdrant/Agent status notes; they are mixed at file level. If the Product Owner wants those separated, defer C3 and split by hunk in a later documentation-only change.
- **Rollback:** revert the documentation commit.

### 4.5 C4 — P3-T07-2 contribution filter fix

- **Commit number:** 4
- **Message:** `fix(contributions): retain filter options across contribution pages`
- **Included files:** `apps/web/lib/contribution-ui.ts`, `apps/web/lib/contribution-ui.test.ts`, `apps/web/components/contribution-panel.tsx`, `docs/architecture/P3-T07-2-FIX-REPORT.md`.
- **Dependencies:** current HEAD P3 contribution code; independent of C1.
- **Expected state:** P3 filter options no longer collapse during reset/empty results. No L1a behaviour changes.
- **Required tests:** `contribution-ui.test.ts`, full web Vitest, contribution Playwright/regression if available.
- **Rollback:** revert the commit; this restores the pre-fix dropdown behaviour, not a security guarantee.

### 4.6 C5 — deferred/shared design documents (optional)

- **Commit number:** 5 (optional; may remain uncommitted)
- **Message:** `docs(architecture): add deferred Agent, Qdrant, lineage, UX and Solidtime assessments`
- **Included files:** `AGENT_RUNTIME_ARCHITECTURE.md`, `FUTURE-RESEARCH-LINEAGE.md`, `QDRANT_ALIGNMENT.md`, `UX_UI_AUDIT.md`, `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`.
- **Dependencies:** independent.
- **Expected state:** no runtime change.
- **Required tests:** none.
- **Rollback:** revert or leave untracked. These documents are not required for L1a delivery and should not be mixed into C1.

### 4.7 Re-evaluation of the original five-commit direction

| Original step | Verdict | Reason |
|---|---|---|
| 1. P4/P5/T2/T3 platform baseline | **Not independently buildable** | Platform services import L1a-03; platform DB tests create L1a rows; schema/migrations are shared. |
| 2. L1a-01/02 | **Cannot precede platform** | L1a schema FKs require P4-T01 and T2-2; creation paths require the platform schema. |
| 3. L1a-03/04 | **Required by platform** | P4/P5/T2/T4 services import the L1a resolver, so it belongs in the integrated baseline. |
| 4. L1a-05/06/07/08 | **Separable only after C1** | Manage page combines 06/08; library page mixes 05 with T2; paper page mixes T2/L1a-07. Splitting needs hunk reconstruction. |
| 5. L1a-09/10/11 | **Code in C1; docs in C2** | Security hardening is interleaved in existing routes; closure/acceptance reports are documentation. |

**Conclusion:** the original sequence would create a knowingly non-buildable or non-testable HEAD after step 1. The integrated C1 commit is the smallest state known to be internally consistent.

### 4.8 Strict-layering alternative (not recommended)

If the Product Owner requires more granular commits, the only safe approach is:

1. Reconstruct intermediate versions of mixed files in the index (patch staging / intermediate blobs), not by editing the working tree.
2. Start with a commit containing P4/P5/T2/T3 + L1a-01/02/03 foundation.
3. Add L1a-05 catalog, then L1a-06/07 management/lifecycle, then L1a-08 references, then L1a-09 security, each with a full test run.
4. Keep the working tree untouched throughout.

This is high-effort and moderate-risk because `schema.prisma`, messages, paper page, paper/content routes, library page and platform services mix features on adjacent lines. It is not recommended for this delivery.

---

## 5. Mixed-file handling strategy

These files are **not** cleanly separable at whole-file level. C1 includes them in full and is labelled as an integrated commit.

| File | Why inseparable | Handling |
|---|---|---|
| `packages/db/prisma/schema.prisma` | Contains P4/P5/T2/T3 and L1a models; L1a FKs reference `ResearchTask`/`Project`; full migration chain must match. | Whole file in C1; never split schema from its migrations. |
| `packages/db/package.json`, `packages/core/package.json`, `apps/web/package.json` | Shared exports/scripts for topics, tasks, projects, Library and tests. | Whole file in C1. |
| `apps/web/messages/en.json`, `zh.json`, `apps/web/app/messages.test.ts` | 330 new keys and tests span P4/P5/T2/L1a. | Whole file in C1. |
| `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` | T2 project filing + L1a read/archive authorization + L1a-07 archived preview. | Whole file in C1. |
| `apps/web/components/paper-workspace.tsx` | T2 project picker + L1a archive permission. | Whole file in C1. |
| `apps/web/components/app-shell.tsx` | P4 `/tasks`, P5 `/reports` and T2 `/projects` navigation in one hunk. | Whole file in C1. |
| `apps/web/app/api/activities/route.ts` + test, `lib/background/activities.ts` + test | P4/P5 activity types + L1a read-scope filtering. | Whole files in C1. |
| `apps/web/lib/{projects,research-tasks,research-outputs,discussions,retrieval}.ts` | Platform services import the L1a-03 resolver. | Whole files in C1. |
| `apps/web/app/(dashboard)/{tasks,reports}/page.tsx` | Platform pages import the L1a-03 resolver. | Whole files in C1. |
| Paper/content routes (annotations, comments, files, topics, save, ingest, remove, analyze, chat, labels, reading-state, download, proxy/arXiv) | Existing handlers are interleaved with L1a authorization and creation/sync calls. | Whole files in C1. |
| `apps/web/app/(dashboard)/library/page.tsx`, `library/page.test.tsx`, `lib/library-catalog*.ts` | L1a-05 catalog + T2 project filter/facets. | Whole files in C1. |
| `apps/web/app/(dashboard)/library/[resourceId]/manage/page.tsx` | L1a-06 management + L1a-08 references. | Whole file in C1. |
| `apps/web/tests/project-filing.spec.ts` | T2 browser test depends on the L1a-05 library page filter. | Whole file in C1. |

No hunk-level staging was performed. If C1 is not approved as an integrated commit, stop and return to planning; do not partially stage these files.

---

## 6. Test and commit verification plan

### 6.1 C1 — required verification

Run in this order from the repository root unless noted:

1. **Prisma schema validation** — with valid `DATABASE_URL`/`DIRECT_URL`:
   `pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma`
2. **Fresh migration chain** — create a disposable empty PostgreSQL database and run `prisma migrate deploy`; expect **54 migrations** to apply.
3. **Migration status/diff**:
   - `prisma migrate status`
   - `prisma migrate diff --from-url <test-db> --to-schema-datamodel prisma/schema.prisma --exit-code` → no difference.
4. **Static migration tests**:
   `pnpm --filter @paper-viewer/db exec vitest run tests/document-tenancy-migration.test.ts tests/library-resource-migration.test.ts tests/library-resource-backfill-migration.test.ts`
5. **Package builds/typechecks**:
   - `pnpm --filter @paper-viewer/core build`
   - `pnpm --filter @paper-viewer/db build`
   - `pnpm --filter @paper-viewer/web lint`
6. **Full web Vitest** — `pnpm --filter @paper-viewer/web test`; closure baseline **1,032 passed, 193 skipped, 0 failed**.
7. **Full DB package Vitest** — `pnpm --filter @paper-viewer/db test` with PostgreSQL; closure baseline **61 passed, 119 skipped, 0 failed**.
8. **L1a PostgreSQL suites** — L1a-01…L1a-09 DB/security tests; closure baseline **89/89 passed**.
9. **Platform DB suites** — P4/P5/T2 PostgreSQL suites, including `projects.db.test.ts`, `research-*.db.test.ts`, `discussions.db.test.ts`; required because they create `LibraryResource` rows.
10. **Playwright** — L1a-05…L1a-09 specs (**41/41** per closure) plus P4/P5/T2 specs (`research-task*`, `research-outputs`, `project-filing`).
11. **Production build** — `pnpm --filter @paper-viewer/web build`.
12. **Git hygiene** — `git diff --check` on the staged slice; `git diff --cached --name-only` must equal the approved C1 list exactly; no `docs/`, no P3-T07-2 files.
13. **Security scan** — re-run the secret/artifact scan in §7.

Do not skip a failing suite to make the commit pass. If a test fails, stop and fix forward in the working tree only after approval; do not stage a workaround.

### 6.2 C2/C3/C5 — documentation verification

- Verify internal links and cross-references resolve to files in the repository.
- Verify status statements are consistent with the closure report (L1a PASS; C-01/C-02 recorded; L1b not started).
- No code/schema/test build required.

### 6.3 C4 — P3-T07-2 verification

- `pnpm --filter @paper-viewer/web exec vitest run lib/contribution-ui.test.ts`
- Full web Vitest
- Contribution Playwright/regression if the existing suite covers it
- `git diff --check`

### 6.4 Final combined state

After the approved commits, rerun the C1 suite once from a clean checkout of the new HEAD. Confirm:

- 54 migrations apply from empty.
- L1a WORKSPACE-only gates remain: `ENABLED_LIBRARY_SCOPES = ["WORKSPACE"]`, `scopeTransitionEnabled = false`.
- L1a-09 security suite and Playwright security spec pass.
- C-01 resolver rule is unchanged:
  `changeAccessScope = canWrite && (workspaceScope ? isOwner || (unownedWorkspace && isWorkspaceAdmin) : privateOwner)`.
- No L1b table/API/UI/scope activation is present.

### 6.5 Verification already executed by this audit (non-mutating)

| Check | Result |
|---|---|
| `git diff --check` | PASS |
| `prisma validate` (dummy env URLs) | PASS — schema valid |
| `pnpm --filter @paper-viewer/core build` | PASS |
| `pnpm --filter @paper-viewer/db build` | PASS |
| `pnpm --filter @paper-viewer/web lint` | PASS |
| DB migration static tests | 24/24 PASS |
| Targeted web unit tests (`library-access`, `library-catalog`, `library-resource-creation-paths`) | 23/23 PASS |

Full DB/Playwright/production-build verification is deliberately deferred to the approved commit run.

---

## 7. Security and secret scan

### 7.1 Results

| Check | Result |
|---|---|
| Secrets/private keys in changed files | **None found**. Only test fixture strings and documented local test values. |
| `.env` | Ignored and untracked; not staged. Only `.env.example` is tracked. |
| API keys | `apps/web/app/api/tasks/route.test.ts` uses the deliberate non-secret fixture `sk-must-not-persist`. No real key found. |
| Test passwords | Playwright specs use local test-only passwords (e.g. `p4t02-e2e-password`); not credentials for any service. |
| Documentation examples | L1a-05 report shows local test `AUTH_SECRET`/`INGEST_API_KEY` values; clearly labelled local verification, not real secrets. |
| Generated artifacts | None among untracked files. `.next/`, `test-results/` and `tsconfig.tsbuildinfo` are ignored. |
| Large/binary files | None. Largest untracked source file is well under the 200 KB scan threshold; no images, PDFs, archives, logs, dumps or databases. |
| Temporary/debug files | None. `console.log` exists only in the backfill CLI for expected operator output. |
| Duplicate/obsolete migrations | None. 54 unique timestamps; no duplicate migration names. |
| Destructive migrations | No `DROP TABLE`, `DROP TYPE`, `DROP COLUMN`, `TRUNCATE` or `DELETE FROM` in the 17 new migrations. |
| Unrelated changes | Separated into C3/C4/C5; not included in C1. |
| Ignored files inspected | `.env`, `.next/`, `apps/web/test-results/`, `apps/web/tsconfig.tsbuildinfo` — none should be staged. |

### 7.2 Residual security notes

- L1a-10 validation used a synthetic 5,000-`WorkspacePaper` dataset, not production data. This limitation is documented in the closure report and must not be overstated.
- Do not reuse the test-only secrets from documentation examples in any environment.
- The integrated C1 commit preserves the L1a-09 fail-closed rules; re-run the security suite before push.

---

## 8. Remote status and push safety

| Item | Value |
|---|---|
| Local branch | `feat/llm-api-key-encryption` |
| Upstream | `origin/feat/llm-api-key-encryption` |
| Local HEAD | `36815e151c3a442004412acfcfb5eb64dfa54458` |
| Remote branch (read-only check) | `36815e151c3a442004412acfcfb5eb64dfa54458` |
| Ahead / behind | `0 / 0` |
| Divergence | None |
| Force push | **Never** |
| Pull/merge/rebase | **Not performed; do not run automatically** |

A normal fast-forward push is safe at audit time. Before pushing, re-check:

```text
git fetch origin --dry-run        # or read-only ls-remote; no merge
git rev-list --left-right --count origin/feat/llm-api-key-encryption...HEAD
```

If the remote has moved, stop and return for approval. Do not force-push and do not rebase to hide divergence.

---

## 9. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| C1 is large (235 files) and mixes prerequisite platform work with L1a | High review burden | Accurate integrated commit message; full test run; explicit file list; no `git add -A`. |
| Hunk-splitting mixed files could produce a broken intermediate HEAD | High | Do not split; use C1 integrated or defer to a separately planned strict-layering effort. |
| Migration chain is additive but has no automatic down migration | Medium | Rehearse on disposable DB; back up before deploy; use L1a rollback rehearsal; never rewrite applied migrations. |
| Platform tests depend on L1a schema/resolver | Medium | C1 includes both; run P4/P5/T2 DB suites, not only L1a suites. |
| Remote may move between audit and push | Medium | Re-check immediately before push; stop on divergence. |
| C3 contains mixed future architecture notes | Low | Documentation-only; split later if required. |
| C4/P3 fix and C5 docs left uncommitted | Low | Working tree remains intentionally non-clean; they are not part of L1a delivery. |
| Plan document itself changes the snapshot | Low | Add it to C2; record the pre-plan snapshot in §1. |
| Accidental staging of docs, `.env`, artifacts or unrelated files | High | Stage from explicit C1 list; verify `git diff --cached --name-only`; never `git add -A`. |
| L1b accidentally started | High | Execution boundary: no L1b schema/API/UI/scope changes in this delivery. |

---

## 10. Explicit approval checklist

Nothing below has been executed. The Product Owner must approve each item before any staging, commit or push.

- [ ] **A1 — Approve C1 scope.** 235 files: P4/P5/T2/T3 platform + L1a-01–09 code/schema/migrations/tests, excluding all docs and P3-T07-2.
- [ ] **A2 — Approve C1 message** `feat(research): deliver P4/P5/T2/T3 platform and Research Library L1a`, including the integrated-commit labelling.
- [ ] **A3 — Approve C2 scope.** 13 L1a documents + this delivery plan.
- [ ] **A4 — Approve C3.** Include the 33 platform/architecture documentation paths, or defer C3.
- [ ] **A5 — Approve C4.** Commit the P3-T07-2 fix separately, or leave it uncommitted.
- [ ] **A6 — Approve C5.** Commit the 5 deferred design documents, or leave them untracked.
- [ ] **A7 — Approve staging method.** Explicit path list only; no `git add -A`; verify cached file list and `git diff --cached --check`.
- [ ] **A8 — Approve test execution.** Disposable PostgreSQL databases, full Vitest/DB/Playwright/production build; no test weakening.
- [ ] **A9 — Approve commit order.** C1 → C2 → C3/C4/C5 as approved.
- [ ] **A10 — Approve push.** Normal fast-forward `git push origin feat/llm-api-key-encryption` only; no force.
- [ ] **A11 — Confirm no L1b work** is started or included.
- [ ] **A12 — Confirm working-tree preservation.** Existing uncommitted work must not be discarded, overwritten, reset, cleaned or stashed.

**Stop point:** this audit ends here. No `git add`, `git commit`, `git push`, `git reset`, `git clean`, `git stash`, `git rebase`, destructive checkout/restore or application-code edit was performed.

---

## Appendix A — Audit command log (non-mutating)

Representative commands run:

```text
git rev-parse --show-toplevel
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1
git status --porcelain=v1 -uall
git status -sb
git rev-list --left-right --count origin/feat/llm-api-key-encryption...HEAD
git log --oneline --decorate -n 30
git stash list
git remote -v
git ls-remote origin 'refs/heads/feat/llm-api-key-encryption' 'refs/heads/main'
git diff --stat
git diff --numstat
git diff --check
git diff --cached --name-only
git status --porcelain=v1 --ignored
pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma
pnpm --filter @paper-viewer/core build
pnpm --filter @paper-viewer/db build
pnpm --filter @paper-viewer/web lint
pnpm --filter @paper-viewer/db exec vitest run <migration tests>
pnpm --filter @paper-viewer/web exec vitest run <targeted tests>
```

No command in this log staged, committed, pushed, reset, cleaned, stashed, rebased or checked out files.

## Appendix B — Approval boundaries

Approved language for the next execution phase should be explicit, for example:

> “Approve C1 and C2 only, with the listed tests; do not commit C3/C4/C5; do not push.”

or:

> “Approve C1–C4 and push to origin/feat/llm-api-key-encryption after green tests; leave C5 untracked.”

No implicit approval should be inferred from this plan.
