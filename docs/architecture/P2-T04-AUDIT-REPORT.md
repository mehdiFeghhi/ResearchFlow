# P2-T04 Independent Audit Report — Topic UI & Git Safety

**Audit date:** 2026-11-25
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Verdict:** **PASS WITH DOCUMENTED LOW-RISK LIMITATIONS**

No BLOCKER or HIGH findings remained. One confirmed MEDIUM accessibility defect was fixed and retested. P2-T05 may proceed.

---

## 1. Initial Git state

Recorded before audit edits:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged files | 0 |
| Tracked modified files | 62 |
| Tracked deleted files | 3 (65 paths in `git diff`) |
| Untracked entries in `git status --short` | 77 |
| Untracked files expanded | 163 |
| `git diff --check` | Clean (exit 0) |

This matched the P2-T04 report’s final-state claims. No reset, clean, stash, checkout, branch switch, stage, commit or push was performed.

## 2. Files inspected

P2-T04 files:

- `apps/web/app/(dashboard)/topics/page.tsx`
- `apps/web/app/(dashboard)/topics/graph/page.tsx`
- `apps/web/app/(dashboard)/topics/loading.tsx`
- `apps/web/components/topics/topic-subnav.tsx`
- `apps/web/components/topics/topic-tree.tsx`
- `apps/web/components/topics/topic-hierarchy-view.tsx`
- `apps/web/components/topics/topic-graph-view.tsx`
- `apps/web/components/topics/topic-graph-canvas.tsx`
- `apps/web/components/topics/topic-views.test.tsx`
- `apps/web/lib/topic-ui.ts`
- `apps/web/lib/topic-ui.test.ts`
- `apps/web/lib/topic-client.ts`
- `apps/web/tests/topics.spec.ts`

Modified integration files:

- `apps/web/components/app-shell.tsx`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `apps/web/vitest.config.ts`

Backend contracts/authorization inspected directly:

- `apps/web/app/api/w/[workspaceId]/topics/**`
- `apps/web/app/api/w/[workspaceId]/topic-relations/**`
- `apps/web/lib/api-workspace.ts`, `workspace-context.ts`, `topic-service.ts`, `topic-api.ts`
- `packages/core/src/permissions.ts`, `packages/core/src/topic-graph.ts`
- `packages/db/src/topic-graph.ts`
- `docs/architecture/P2-T04-REPORT.md`, `DATA_MODEL.md`, `P2-knowledge-hierarchy-plan.md`

## 3. Security and authorization findings

- Server pages resolve the workspace from the authenticated session via `getWorkspaceContext`; no workspace ID is accepted from the page query string. This cannot be overridden client-side.
- All mutations call `/api/w/[workspaceId]/…`, where `resolveApiWorkspace` re-checks live membership, workspace status and role. The client-provided `workspaceId` remains only a route identifier and cannot grant access.
- UI controls are role-aware, but authorization is not UI-only:
  - topic create and relation create: any active member;
  - edit/move/archive/restore: OWNER/ADMIN;
  - relation update/delete: creator or OWNER/ADMIN;
  - archived workspace writes: rejected by the writable resolver.
- Relation update/delete fetches the relation workspace-scoped before checking `createdById`; a cross-workspace relation ID returns the existing not-found path.
- No authorization rule was weakened or duplicated in a way that bypasses the backend.

**Finding:** none above LOW. Archived-workspace pages are normally unreachable through the session-default resolver because it selects only ACTIVE workspaces; the read-only banner is defensive and API enforcement remains authoritative. This is documented as a LOW limitation.

## 4. Workspace isolation findings

- Hierarchy reads use `workspaceId` from the authenticated context for topics, hierarchy details, relations and papers.
- Graph reads use the same workspace ID; an unknown or cross-workspace root ID is not found in the current workspace list and falls back to a local root. The API also returns `404` for foreign roots.
- Relation lists validate the selected topic belongs to the current workspace before returning rows.
- Paper associations are loaded by workspace and topic; foreign paper IDs cannot enter the list through the UI.
- IDs appear only in URLs/data attributes; user-facing labels are names/paths, not database identifiers.

No workspace-isolation defect was found.

## 5. Hierarchy integrity findings

- Parent options exclude the topic itself and all descendants; `invalidMoveReason` also blocks self/descendant moves before submit.
- The backend remains authoritative for self/ancestor cycles and returns `TOPIC_SELF_PARENT` / `TOPIC_CYCLE`; both map to readable UI errors.
- Archived topics are partitioned out of the active tree. The archived section is opt-in and links to a dedicated archived detail state.
- Archive/restore calls the existing PATCH endpoint, so P2-T03.1 batch identity semantics are preserved; the UI never fabricates a batch id or restores by timestamp.
- Breadcrumbs and direct children come from the workspace-scoped hierarchy service. Missing/invalid selection is handled without leaking another workspace.
- The only structural limitation is that reordering is a numeric `sortOrder` field, not drag-and-drop; the backend has no atomic reorder endpoint. LOW / documented.

## 6. Semantic graph findings

- The graph page passes `includeHierarchy: false`; hierarchy edges cannot be shown as semantic relations.
- The canvas renders `RELATED_TO` as a dashed line without a marker and `PREREQUISITE_OF` as a solid line with `marker-end`, plus legend and text descriptions. Direction is therefore not colour-only.
- `RELATED_TO → PREREQUISITE_OF` requires selecting one of two explicit directions. `buildRelationUpdateDraft` sends either the existing or reversed endpoint pair; the canonical stored order is never silently reused.
- Duplicate and cycle validation remain backend-authoritative and are invoked against the requested orientation; the UI maps `TOPIC_RELATION_EXISTS`, `TOPIC_RELATION_CYCLE`, `TOPIC_RELATION_DIRECTION_REQUIRED` and `TOPIC_RELATION_DIRECTION_MISMATCH`.
- Relation update/delete visibility matches the backend creator-or-moderator rule.
- Depth is clamped to `0…10` and node limit to `1…200`; the graph response communicates truncation, node-limit and depth-limit states. No unbounded graph request exists.
- Residual LOW limitation: edge `<title>` text sits inside an `aria-hidden` SVG group. Relationship descriptions are still available as accessible text in the relation list below the graph.

## 7. UI and accessibility findings

### Fixed MEDIUM — interactive SVG was exposed as an image

**Finding:** the graph SVG used `role="img"`. ARIA image semantics can treat descendants as presentational, undermining the focusable node buttons and their accessible labels.

**Fix:** changed the container to `role="group"` with its existing accessible label, and added a regression assertion that the graph is a group and not an image. No visual or behavioural change.

Other checks:

- Tree disclosure controls use native buttons with `aria-expanded`; topic links use `aria-current`.
- Forms have labels; destructive actions use the shared focus-managed `ConfirmDialog`; toasts and inline errors use live/alert semantics.
- Loading skeleton, empty hierarchy, empty graph, missing selection, invalid selection, load errors, permission hints and read-only workspace states exist.
- The graph canvas scrolls horizontally on small screens; layouts collapse from two columns to one.
- Mobile navigation receives the new Topics item through the existing `TopNav`/`MobileNav` mechanism.

Residual LOW limitations: graph navigation uses tab focus rather than a roving `aria-activedescendant` model; the hierarchy is a disclosure list rather than an ARIA tree widget. Both remain keyboard-operable.

## 8. Performance and scalability findings

- Hierarchy performs one workspace topic-list read per server render; expansion is client state and does not refetch branches.
- Detail loads one hierarchy query, one relation query and one paper-association query. No per-child N+1 loop was found in the P2-T04 layer.
- Graph reads reuse the bounded service traversals (`depth ≤ 10`, `nodes ≤ 200`); relation-list rendering is capped by the existing 500-row API limit.
- SVG layout is O(nodes + edges), recalculated only on render, with at most 200 nodes.
- Known LOW limitations: the full topic list is loaded and not virtualized; very large workspaces may benefit from incremental branch loading later.

## 9. Test execution results

### Non-browser

| Suite | Result |
|---|---|
| `apps/web` unit/API | **67 files / 691 tests passed** |
| `packages/core` | **9 files / 65 tests passed** |
| `packages/storage` | **2/2 passed** |
| `packages/db` unit | **21 passed**, 61 real-DB tests skipped without URLs |
| P2-T03 real PostgreSQL | **29/29 passed** |
| P2-T01 real PostgreSQL | **17/17 passed** |
| P2-T02 real PostgreSQL | **15/15 passed** |
| `pnpm -r lint` / typecheck | All four workspaces passed |
| `next build` | Passed; `/topics` and `/topics/graph` emitted |
| `git diff --check` | Clean (exit 0) |

Fresh audit database: `paper_viewer_p2t04_audit_test`, all 35 migrations applied.

### Browser

- **P2-T04 spec:** **3/3 passed** on a targeted rerun and also passed inside the full suite.
- **Full pre-existing Playwright suite:** **92 passed / 110 total; 18 failed.**

The full suite is practical in this environment only with a temporary system-Chromium launcher because the bundled Playwright browser download returns HTTP 403. The 18 failures are outside P2-T04:

- 15 PDF/annotation/zoom/area tests: `.page canvas` never renders under the system Chromium/PDF.js environment.
- 1 Markdown copy test: clipboard read returns the wrong content under this browser context.
- 1 password-reset test: `RESEND_API_KEY` is intentionally absent, so `/forgot-password` redirects to `state=unavailable`.
- 1 researchers new-tab test: popup/tab navigation timing under the system browser.

No test file was modified to mask these failures, and no Topic test failed. These are environment/tooling failures, not P2-T04 regressions.

## 10. Findings and severity

| Severity | Finding | Status |
|---|---|---|
| BLOCKER | None | — |
| HIGH | None | — |
| MEDIUM | Interactive graph SVG used `role="img"`, potentially hiding node buttons from AT | **Fixed** |
| LOW | Archived-workspace page banner is defensive because session-default resolver selects active workspaces | Documented |
| LOW | No drag-and-drop reorder; numeric `sortOrder` only | Documented |
| LOW | Full topic list loaded per hierarchy render; no virtualization | Documented |
| LOW | Graph edge titles are inside an `aria-hidden` group; relation list supplies accessible descriptions | Documented |
| LOW | Graph/hierarchy use native tab/button patterns rather than ARIA tree/graph widgets | Documented |
| INFO | Bundled Playwright browser unavailable; full suite has environment-only failures | Documented |

## 11. Fixes applied

1. `apps/web/components/topics/topic-graph-canvas.tsx`: `role="img"` → `role="group"`.
2. `apps/web/components/topics/topic-views.test.tsx`: assert group semantics and absence of image semantics.

After the fix: web tests, P2-T04 targeted Playwright, full-suite Topic flows, lint and build all passed. No unrelated files were modified.

## 12. Remaining limitations

- The full Playwright suite is not green in this environment for PDF/canvas, email and clipboard/popup reasons unrelated to P2-T04.
- Graph visualization remains a bounded radial SVG without pan/zoom/drag or a full accessibility graph widget.
- Hierarchy is fully loaded per render and has no drag reorder.
- No Visual/screenshot regression suite exists.

None of these are correctness, security or data-integrity blockers for P2-T04.

## 13. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged files | 0 |
| Tracked modified files | 62 (pre-existing + P2-T04 vitest config) |
| Tracked deleted files | 3 (pre-existing) |
| Untracked entries | 77 |
| Untracked files expanded | 163 |
| `git diff --check` | Clean (exit 0) |

Audit changes are limited to the two Topic files above; both were already inside the untracked `apps/web/components/topics/` path. All pre-existing user changes remain intact.

## 14. Final audit verdict

**PASS WITH DOCUMENTED LOW-RISK LIMITATIONS**

P2-T04's workspace isolation, authorization, hierarchy integrity, semantic-direction behavior, bounded graph access and primary UI flows are independently verified. The one confirmed MEDIUM accessibility defect was fixed and retested. Remaining issues are low-risk limitations or environment-only browser-suite failures unrelated to P2-T04.

P2-T05 may proceed.
