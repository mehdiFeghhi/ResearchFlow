# P3-T06/T07 — Git Change Audit and Safe Commit Plan

**Mode:** inspection and planning only. **No staging, commit, push, reset, stash, checkout or other mutating Git command was executed.**
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (`fix(security): bind LLM credentials to provider destination`)

---

## 1. Repository state (recorded)

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged changes | **0 files** (`git diff --cached` empty) |
| Modified tracked files | **78** |
| Deleted tracked files | **3** (`DEPLOYMENT.md`, `DEPLOYMENT.zh-CN.md`, `README.zh-CN.md`) |
| Untracked files | **114** |
| `git diff --check` | clean |
| Remotes (not contacted) | `origin` = `https://github.com/mehdiFeghhi/ResearchFlow.git`; `upstream` = `https://github.com/tshi92/paper-viewer.git` |

The working tree is a **large pre-existing backlog spanning P1, P2, P3-T01–T05, infra, and all documentation** — not only P3-T06/T07. HEAD contains none of that work. This is the central fact that determines what a safe commit can be.

---

## 2. Change ownership inventory

Classification is at file level; shared files are broken down per hunk in §4 and §5. "Mixed" means the file/hunk contains work from more than one task.

### 2.1 P3-T06 — Contribution API (wholly owned, untracked)

**Code/tests (5):**
`apps/web/lib/contributions.ts`, `apps/web/lib/contributions.test.ts`, `apps/web/app/api/w/[workspaceId]/contributions/route.ts`, `apps/web/app/api/w/[workspaceId]/contributions/route.test.ts`, `apps/web/app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts`

**Docs (4):** `docs/architecture/P3-T06-IMPLEMENTATION-REPORT.md`, `P3-T06-COMBINED-FILTER-FIX-REPORT.md`, `P3-T06-READINESS-REPORT.md`, `P3-T06-PRODUCT-DECISIONS-REVIEW.md`.

### 2.2 P3-T07 — Contribution UI (wholly owned, untracked)

**Code/tests (11):**
`apps/web/lib/contribution-ui.ts`, `apps/web/lib/contribution-ui.test.ts`,
`apps/web/components/visibility-badge.tsx`, `share-annotation-button.tsx`, `contribution-card.tsx`, `contribution-states.tsx`, `contribution-panel.tsx`, `contribution-ui.test.tsx`,
`apps/web/app/(dashboard)/contributions/page.tsx`,
`apps/web/tests/contributions.spec.ts`, `apps/web/tests/contributions-deep-link-spa.spec.ts`.

**Docs (4):** `docs/architecture/P3-T07-IMPLEMENTATION-REPORT.md`, `P3-T07-READINESS-REPORT.md`, `P3-T07-BLOCKER-RESOLUTION-REPORT.md`, `P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md`.

**Audit doc (1):** `docs/architecture/P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md`.

### 2.3 Shared tracked files (T07 mixed with earlier work)

| File | T07/T07-1 content | Earlier content also present |
|---|---|---|
| `apps/web/components/paper-workspace.tsx` | **All hunks** (entire diff is T07 + T07-1) | none |
| `apps/web/components/view-mode-toggle.tsx` | **All hunks** (lens copy) | none |
| `apps/web/components/annotation-sidebar.tsx` | imports, props, focus effect, `data-selected`, badge, share control, comment anchor props | **P3-T03** visibility-aware delete/modify hunks |
| `apps/web/components/comment-panel.tsx` | focus effect, comment anchor/badge props | **P3-T03** `PAPER_LEVEL_VISIBILITY` + visibility-aware modify |
| `apps/web/components/comment-row.tsx` | imports, props, DOM anchor, badge | **P3-T03** doc phrase |
| `apps/web/components/app-shell.tsx` | `nav.contributions` link | **P1** workspace switcher, **P2** topics link |
| `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` | searchParams/deep-link/notice/props | **P1-T10-B**, **P3-T02** visibility read |
| `apps/web/messages/en.json` / `zh.json` | `contributions.*`, `deepLink.*`, `share.*`, `visibility.*`, `viewMode.lensNote`, `nav.contributions` | **P1** onboarding/workspaceSwitcher, **P2** topics/library keys, `nav.topics` |

### 2.4 P3-T01–T05 (prerequisites for T06/T07; untracked + modified)

- Visibility schema/read/moderation/activity/share: `packages/core/src/visibility.ts` (+test), `packages/db/prisma/migrations/20261126120000_annotation_visibility/`, `20261127000000_p3t04_contribution_activity_types/`, `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/**` (3 files), `apps/web/lib/background/activities.*` (T04), `packages/db/tests/annotation-visibility*.test.ts`, `visibility-enforcement.db.test.ts`, `p3t04-activity-types.test.ts`.
- Modified shared: `packages/core/src/permissions.ts` (+test) — **mixed P2 topic auth + T03 visibility moderation**; `apps/web/lib/annotation-types.ts`, `annotation-view.ts` (T03); `apps/web/lib/view-mode.ts` (T02); `packages/db/prisma/schema.prisma` (**mixed P1/P2/T01/T04**); annotation/comment route handlers and their tests (T02/T03/T04).
- Docs: `P3-T01…T05`, `P3-DOMAIN-MODEL`, `P3-ARCHITECTURE-RECONCILIATION`, `P3-DECISION-RATIFICATION`, `P3-D11-FINAL-DECISION-REPORT`, `P3-PRODUCT-DECISIONS.md`, `P3-ROADMAP.md` (mixed T06/T07 status updates).

### 2.5 P2 — topics, graph, embedding, background tasks (prerequisite; untracked + modified)

`packages/core/src/topic-{tree,graph,backfill,classification}.ts` (+tests), `packages/db/src/{topic-graph,topic-backfill,paper-topics}.ts`, `packages/db/scripts/backfill-topics.ts`, topic migrations, `apps/web/lib/topic-*`, `apps/web/lib/background/**`, `apps/web/lib/embedding/**`, `apps/web/components/topics/**`, `apps/web/app/(dashboard)/topics/**`, `apps/web/app/api/w/[workspaceId]/topics/**`, `apps/web/app/api/w/[workspaceId]/topic-relations/**`, `apps/web/app/api/tasks/**`, `apps/web/app/api/activities/**`, `apps/web/app/api/settings/embedding/**`, `apps/web/scripts/task-worker.ts`, `apps/web/lib/topics.ts`, `apps/web/components/more-topics.tsx`, library topic UI/copy, docs `P2-*`, `BACKGROUND_TASKS.md`, `EMBEDDING_ARCHITECTURE.md`.

### 2.6 P1 — foundation, tenancy, security, storage, LLM (prerequisite; untracked + modified)

`apps/web/lib/{workspace-context,workspace-management,api-workspace,invitations,audit,private-storage,legacy-migration,migration-issue,safe-fetch-url,safe-fetch-integration,safe-fetch-testkit}.ts` (+tests), `workspace-context/workspace-management/invitations` tests, `apps/web/app/api/workspaces/**`, `apps/web/app/api/w/[workspaceId]/{members,invitations,files,audit,restore,ownership-transfer}/**`, `apps/web/app/api/w/[workspaceId]/route.ts`, `apps/web/app/api/health/**`, `apps/web/app/{onboarding,no-access}/`, `apps/web/components/{workspace-switcher,create-workspace-form,members-manager}.tsx`, migration directories `20261121…`–`20261124…`, `apps/web/scripts/migrate-legacy-files.ts`, plus modified `apps/web/lib/{auth,session,env,arxiv,feishu,daily-digest,llm*,conference-*,pdf-snapshot,researcher-run,paper-access,paper-text}`, `apps/web/app/api/{bootstrap,cron/**,papers/**,settings/llm/**,workspace/labels}`.

### 2.7 Infra / config / docs restructure

`.env.example` (placeholders only; no real secrets), `.gitignore`, `.dockerignore`, `Dockerfile`, `docker-compose.prod.yml`, `package.json`, `apps/web/package.json`, `packages/{core,db}/package.json`, `pnpm-lock.yaml`, `apps/web/vitest.config.ts`, deleted root `DEPLOYMENT.md` / `DEPLOYMENT.zh-CN.md` / `README.zh-CN.md` (superseded by `docs/` copies), `README.md`, and general docs (`ARCHITECTURE_AUDIT`, `DATA_MODEL`, `SECURITY_DESIGN`, `SYSTEM_ARCHITECTURE`, etc.).

> **Coverage note:** the tables above enumerate every modified/deleted tracked path and every untracked path; the untracked general/architecture docs and migration directories are grouped by their owning phase because they are prerequisites, not T06/T07.

---

## 3. P3-T06 ownership detail

All five code/test files and the four T06 reports are new and wholly attributable to T06. No tracked file was modified exclusively for T06. T06 **depends on untracked prerequisite modules**: `@paper-viewer/core/visibility` (T02), `@paper-viewer/db/topic-graph` (P2), `@/lib/api-workspace` (P1), `@/lib/topic-service` (P2).

---

## 4. P3-T07 shared-file hunk map

Hunk numbers below are `git diff -U0` order within each file.

### `apps/web/components/paper-workspace.tsx` — 100% T07/T07-1
All 8 hunks are T07 (deep-link props/state/effect, share callback, notice, child props). **The full file diff is T07** and already contains the T07-1 corrected effect. Staging the whole file stages T07 + T07-1 together (see §5).

### `apps/web/components/view-mode-toggle.tsx` — 100% T07
2 hunks (lens wrapper + `lensNote`). Safe whole-file.

### `apps/web/components/annotation-sidebar.tsx`
| Hunk | Content | Task |
|---|---|---|
| 1 | `useEffect` import | T07 |
| 2–4 | `commentDomId`, `ShareAnnotationButton`, `VisibilityBadge` imports | T07 |
| 5–6 | share/focus props | T07 |
| 7 | comment focus/expand effect | T07 |
| **8** | `canDeleteAnnotation(..., annotation.visibility)` | **T03** |
| 9 | `data-selected` | T07 |
| 10 | visibility badge | T07 |
| 11 | share control | T07 |
| 12 | `CommentRow` anchor/visibility props | T07 |
| **13** | `canModifyComment(..., annotation.visibility)` | **T03** |

### `apps/web/components/comment-panel.tsx`
| Hunk | Content | Task |
|---|---|---|
| 1–2 | `useEffect`, `commentDomId` imports | T07 |
| **3** | `PAPER_LEVEL_VISIBILITY` const | **T03** |
| 4–6 | focus prop + focus effect | T07 |
| 7 | root `CommentRow` anchor/badge | T07 |
| **8** | root `canModifyComment` visibility arg | **T03** |
| 9 | reply `CommentRow` anchor/badge | T07 |
| **10** | reply `canModifyComment` visibility arg | **T03** |

### `apps/web/components/comment-row.tsx`
T07: hunks 1–2 (imports), 4–7 (props, DOM anchor, badge). **T03: hunk 3** (doc phrase "WORKSPACE thread").

### `apps/web/components/app-shell.tsx`
| Hunk | Content | Task |
|---|---|---|
| 1–2 | `WorkspaceSwitcher` import + props | P1 |
| **3** | `nav.topics` **and** `nav.contributions` (two adjacent added lines) | **P2 + T07 in one hunk** |
| 4 | workspace switcher render | P1 |

Hunk 3 cannot be split by hunk selection; it needs `git add -p` **edit** mode to keep only the `contributions` line, or an intermediate file.

### `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`
| Hunk | Content | Task |
|---|---|---|
| **1** | `visibleCommentWhere` + `getTranslations` | **T02 + T07** |
| **2** | `requireCurrentUser`→`parseDeepLinkParams` + `getWorkspaceContext` | **P1/T02 + T07** |
| **3** | page signature, workspace context, `initialSelection`, `tDeepLink` | **T02 + T07** |
| 4 | `canRunDeferredWorkspaceWrite` | P1 |
| 5–6 | preview-branch notice + fragment | T07 |
| 7 | `visibleCommentWhere` in comment query | T02 |
| 8 | `initialSelection` + `workspaceId`/`workspaceActive` props | T07 |

Hunks 1–3 mix tasks within a single hunk; T07-only staging requires line-level editing, not hunk selection.

### `apps/web/messages/en.json` / `zh.json`
Hunks 1–3 add `nav.contributions` (T07), `library.*` (P2) and `nav.topics` (P2). Hunk 4 is a **single 218-line tail hunk** containing `topics.*` (P2), `viewMode.lensNote`/`visibility.*`/`share.*`/`contributions.*`/`deepLink.*` (T07), `workspaceSwitcher.*`/`onboarding.*` (P1). T07-only extraction requires manual line selection (or intermediate JSON), not hunk staging.

---

## 5. T07-1 separability (important)

`paper-workspace.tsx` and the repo currently have **no committed T07 baseline**: HEAD predates the whole T07 feature. Therefore the file diff shows only the *final, already-corrected* code. There is no pre-fix T07 blob in Git to stage for an intermediate commit.

Consequences:

1. **A separate T07-1 commit is not possible with ordinary `git add`.** The corrected effect and the new regression spec would either be part of the T07 commit or require reconstructing an intermediate pre-fix `paper-workspace.tsx` blob (e.g., `git hash-object` + `git update-index --cacheinfo` / `git apply -R` on a temporary patch) — advanced, error-prone, and **not recommended**.
2. **Recommended:** fold T07-1 into the T07 commit and reference `P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md` in the message/body. The audit trail still records the defect and the fix.

---

## 6. Documentation verification

| Deliverable | State | Evidence |
|---|---|---|
| P3-T06 | `COMPLETE WITH DOCUMENTED LIMITATIONS` | `P3-T06-IMPLEMENTATION-REPORT.md:3`, roadmap `:154`; 7 limitations retained |
| P3-T07 | `COMPLETE WITH DOCUMENTED LIMITATIONS` | `P3-T07-IMPLEMENTATION-REPORT.md:3`, roadmap `:172` |
| T07-1 (HIGH) | **Resolved — `PASS`** | `P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md:3,149`; 4/4 regression tests, independent re-audit |
| T06-1 (LOW doc) | **Unresolved** | not addressed by the scoped T07-1 fix (`P3-T07-1-…:143`) |
| T07-2 (MEDIUM dropdown) | **Unresolved** | same |
| T07-3 (LOW badge aria) | **Unresolved** | same |
| T07-4 (INFO test infra) | **Unresolved / environmental** | same; do not weaken `safeFetchUrl` |

**Documentation inconsistency to note (non-blocking):** `P3-T07-IMPLEMENTATION-REPORT.md` §13 still reports the pre-T07-1 counts (6/6 T07 Playwright) and does not reference T07-1; the roadmap status predates the fix but remains valid because T07-1 passed. Recommend a later doc cross-reference edit; **not** part of this planning task and not silently treated as done.

---

## 7. Buildability / dependency analysis

- `contributions.ts` imports **untracked** `@paper-viewer/core/visibility` and `@paper-viewer/db/topic-graph`.
- The T06 route imports **untracked** `@/lib/api-workspace` and `@/lib/topic-service`.
- `contribution-ui.ts` and `visibility-badge`/`comment-row`/`share-button` import **untracked** `@paper-viewer/core/visibility`.
- The contributions page imports **untracked** `@/lib/workspace-context`.
- The paper page imports **untracked** `@/lib/workspace-context` and uses T02 visibility.
- T07 components consume `AnnotationView.visibility`, added by **uncommitted T03** edits to tracked `annotation-types.ts`/`annotation-view.ts`.
- T06/T07 also rely on **uncommitted** `packages/db/prisma/schema.prisma` + `20261126120000_annotation_visibility` migration.

**Conclusion:** a T06/T07-only commit **would not build or test** on top of HEAD, because its prerequisites are uncommitted. Any safe history must include the prerequisite work first, or use a single consolidated commit.

---

## 8. Proposed commit structures

### Option A (recommended for safety) — one atomic delivery commit

Because task boundaries cross files and intra-hunk lines and because prerequisites are uncommitted, the only state known to be internally consistent and green is the **entire working tree**. A single commit avoids non-buildable intermediate states and accidental partial files.

- **Purpose:** deliver the P3 collaboration body of work (P1/P2 foundation + P3-T01–T07 + docs).
- **Files:** all current modifications, deletions and untracked files (explicit path list or `git add -A`; the three deletions must be staged).
- **Dependency:** none (supersedes HEAD).
- **Suggested message:**
  `feat(research): deliver P3 collaboration and contribution workspace (T01–T07)`
  Body: reference T01–T07 reports, T07-1 fix, and the independent audit docs.
- **Risk:** large, mixed-phase commit; reduced review granularity. But it is the only **safe** option from this tree.

### Option B (strict layering) — prerequisite baseline, then T06, then T07

Only viable if you accept reconstructing intermediate file versions for mixed files. Sequence:

1. **Commit B1 — Prerequisite platform (P1 + P2 + P3-T01–T05).**
   Files: all prerequisite-only files from §2.4–§2.7.
   Shared files must be staged **without T07 hunks**: `annotation-sidebar.tsx` (omit hunks 1–7,9–12), `comment-panel.tsx` (omit 1–2,4–7,9), `comment-row.tsx` (omit 1–2,4–7), `app-shell.tsx` (omit the `contributions` line; keep `topics`), `papers page` (omit T07 parts of hunks 1–3, 5–6, 8), `messages` (omit T07 keys), `paper-workspace.tsx` and `view-mode-toggle.tsx` (omit entirely). This requires `git add -p` edit mode and, for the mixed hunks, line-level patch editing or intermediate blobs.
   Message: `feat(research): P1/P2 foundation and P3 visibility/share substrate`
2. **Commit B2 — P3-T06 API.**
   Whole files: the 5 T06 code/test files + 4 T06 docs. Dependency: B1.
   Message: `feat(research): add P3-T06 contribution read model and API`
3. **Commit B3 — P3-T07 UI (+ T07-1 folded in).**
   Whole files: the 11 T07 code/test files + T07 docs + `paper-workspace.tsx` + `view-mode-toggle.tsx`; plus the T07 hunks of `annotation-sidebar.tsx`, `comment-panel.tsx`, `comment-row.tsx`, `app-shell.tsx`, papers page, `messages/{en,zh}.json`. Dependency: B1, B2.
   Message: `feat(research): add P3-T07 contribution UI, badges, sharing and deep links` (body notes T07-1).
4. **Commit B4 — Audit documentation.**
   `P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md`, `P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md` (may be folded into B3).

**Risk:** B1 requires reverse-applying T07 hunks to produce buildable intermediate files; `annotation-sidebar`/`comment-panel`/`comment-row` hunk selection is feasible, but **app-shell hunk 3, papers-page hunks 1–3, and the messages tail hunk mix tasks on adjacent lines**. Doing this safely needs line-level edits or intermediate blobs, and a build/test run per commit. High effort, moderate risk.

### Option C (fix-only commit) — **not possible**

A commit containing only the T07-1 delta cannot be produced by ordinary staging: `paper-workspace.tsx` has no T07 baseline in HEAD, so its diff is the entire final T07 implementation. Isolating just the corrected effect would require synthesizing an intermediate pre-fix blob. **Not recommended.**

---

## 9. Patch-staging mechanics (for reference; NOT executed)

If Option B is authorized:

```bash
# Inspect and select hunks interactively (never commit from this step)
git add -p apps/web/components/annotation-sidebar.tsx

# For a mixed hunk, use edit mode and delete the T03 lines from the patch,
# or build a patch file and apply it to the index only:
git diff -- <file> > /tmp/file.patch
# edit /tmp/file.patch, then:
git apply --cached /tmp/file.patch
git diff --cached -- <file>     # verify only intended lines are staged
```

For the messages JSON, prefer editing the staged blob via a temporary intermediate file rather than hand-editing a 218-line patch.

Always verify after each stage:

```bash
git diff --cached --stat
git diff --cached --check
git status --short
```

---

## 10. Risks and ambiguities

1. **Non-buildable narrow commits** — T06/T07 depend on uncommitted prerequisites (§7).
2. **Mixed hunks** — papers page, app-shell, messages; hunk-only staging cannot separate tasks.
3. **T07-1 history** — cannot be a standalone commit without intermediate-blob synthesis.
4. **Deleted files** — `DEPLOYMENT.md`, `DEPLOYMENT.zh-CN.md`, `README.zh-CN.md` are deletions that belong to the docs restructure; they must be staged intentionally, not omitted.
5. **`.env.example`** — contains placeholders only (verified); no secret values.
6. **Branch naming** — branch is `feat/llm-api-key-encryption` but now carries P1–P3; a differently named feature branch may be preferable, but changing branches is out of scope and prohibited here.
7. **Doc drift** — roadmap/T07 report do not reference T07-1; non-blocking.
8. **Unresolved lower-severity findings** — T06-1, T07-2, T07-3, T07-4 remain open; they are documented and do not block a commit.

---

## 11. Git safety verification (post-audit)

| Check | Result |
|---|---|
| `git diff --cached --name-only` | empty (0 staged) |
| Commits created | **none** |
| Remote operations | **none** |
| `git status --short` | unchanged relative to start (same 78 M / 3 D / 114 ??) |
| `git diff --check` | clean |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Secret/generated artifacts | none beyond `.env.example` placeholders; `.env` is git-ignored and absent |

---

## 12. Authorization required

No Git staging or commit has been performed. Please choose:

- **A — Atomic delivery commit** (recommended): full working tree, one commit.
- **B — Strict layered commits**: requires hunk/line-level splitting and intermediate-blob handling for mixed files; higher effort/risk.
- **C — Defer**: keep changes uncommitted.

Also confirm: (a) whether the three root documentation deletions should be included, and (b) whether to fold T07-1 into the T07 commit (recommended) rather than synthesize a separate history.

I will not run `git add`, `git commit`, `git push`, or any destructive Git operation until you explicitly authorize the chosen option and file set.
