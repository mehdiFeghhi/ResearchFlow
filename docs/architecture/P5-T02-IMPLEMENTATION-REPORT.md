# P5-T02 — Markdown Report and Finding Editor

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Authoritative source:** `IMPLEMENTATION_PLAN.md` Phase 5 order — `T5-1 … → T5-2 editor → T5-3 Discussion + publish`, plus `DEVELOPMENT_ROADMAP.md` Phase 5 (“Markdown editor”, “reuse `markdown-renderer.tsx`”).

Related: `P5-T01-IMPLEMENTATION-REPORT.md`, `DATA_MODEL.md` §11, `P4-CLOSURE-REPORT.md`.

---

## 1. Why this is the next task

The authoritative order is explicit:

1. T5-1 schema — completed as P5-T01.
2. **T5-2 editor — this task.**
3. T5-3 Discussion + publish.
4. T5-4 permissions/audit.

Discussion was **not** chosen arbitrarily. Citation attachment was also not invented: this repository has no Phase 4 RAG/chunk/`Citation` substrate and no approved Citation semantics. T5-2’s editor portion is independent of that missing substrate, so it was implemented; citation attachment remains deferred.

P5-T01 used plain textareas. T5-2 completes the roadmap’s “Markdown editor” requirement with a reusable Write/Preview component integrated into both create and edit flows.

---

## 2. Objective and acceptance criteria

**Objective:** provide a reusable, accessible Markdown editor for reports and findings, using the existing safe Markdown renderer, without changing persistence, authorization or visibility semantics.

| Criterion | Result |
|---|---|
| Reusable Markdown editor component | **PASS** — `MarkdownEditor` |
| Write and Preview modes | **PASS** — tablist/tab/tabpanel semantics + arrow-key switching |
| Safe Markdown rendering | **PASS** — reuses `MarkdownBody` (`react-markdown`, raw HTML disabled) |
| Integrated into report create/edit | **PASS** |
| Integrated into finding create/edit | **PASS** |
| Form submission preserves body while in Preview mode | **PASS** — textarea remains mounted and named; only visibility toggles |
| Character bounds/count | **PASS** — max length + localized count |
| Localization | **PASS** — en/zh `markdownEditor` keys |
| Existing P5-T01 behavior intact | **PASS** — CRUD/share/publish/archive E2E green |
| No schema/API/authorization change | **PASS** |
| No Citation guessing | **PASS** — deferred and documented |

---

## 3. Architectural decisions

- **No new schema, migration or API.** T5-2 is a frontend/editor task; Markdown is already stored as text and rendered by the existing sanitized renderer.
- **One component, two entities.** Both reports and findings use the same editor so limits, accessibility and preview behavior cannot drift.
- **Preview is not a second renderer.** `MarkdownBody` remains the single rendering path, preserving the no-raw-HTML XSS posture.
- **Preview does not remove the textarea from the form.** Both panels stay mounted; inactive panels are hidden. This avoids losing report/finding text if a user submits while on Preview.
- **No client persistence or optimistic state.** Editor value is owned by the existing panel; the server remains authoritative.
- **No citation UI.** A Citation model would require approved evidence-source semantics and the missing Phase 4 substrate.

---

## 4. Data model and migration

**None.** No Prisma model, enum, index, constraint or migration changed. The existing `ReadingReport.body` and `ResearchFinding.detail` Markdown strings are reused.

Migration status remains **44 migrations, database up to date**; `prisma migrate diff` reports **No difference detected**.

---

## 5. API changes

**None.** Existing endpoints remain:

```text
PATCH /api/w/[workspaceId]/reports/[reportId]
PATCH /api/w/[workspaceId]/findings/[findingId]
```

Their validation, Workspace resolution, visibility and attribution behavior is unchanged.

---

## 6. UI changes

New component:

`apps/web/components/markdown-editor.tsx`

Features:

- labelled textarea (max length, rows, placeholder, disabled);
- Write/Preview tablist with `aria-selected`, `aria-controls`, roving `tabIndex` and Left/Right arrow switching;
- live preview through `MarkdownBody`;
- empty-preview state;
- localized character count with and without a maximum;
- stable ids for label, tabs, textarea and preview.

Integrated in `research-outputs-panel.tsx`:

- report create body;
- report edit body (controlled draft state);
- finding create supporting detail;
- finding edit supporting detail.

Cancel now resets the shared edit draft. Saving a report updates any finding card that references the renamed report without a full reload.

Localization added under `markdownEditor` in `en.json` and `zh.json`:

- Write / Preview / tabs label;
- empty preview;
- character count with/without max.

---

## 7. Authorization, visibility and attribution

Unchanged from P5-T01:

- active Workspace membership required server-side;
- `PERSONAL` output remains author-only; OWNER/ADMIN receive no automatic access;
- share remains author-only and audited;
- D-11 snapshots and former-member display unchanged;
- no new route, no client-supplied Workspace authorization.

The editor is presentation-only and cannot widen visibility or mutate another author’s content.

---

## 8. Tenant-isolation guarantees

No data access was added. Existing composite Workspace anchors remain:

- `ReadingReport` → `WorkspacePaper` / Workspace;
- `ResearchFinding` → `ReadingReport` / `WorkspacePaper` / Workspace;
- `FindingRelation` composite endpoints.

P5-T01 DB isolation tests remain green.

---

## 9. Tests and exact results

### Targeted P5-T02 tests

| Suite | Result |
|---|---|
| `components/markdown-editor.test.tsx` (new) | **2 passed** — tabs/label/textarea/preview/count and empty state |
| `components/research-outputs-ui.test.tsx` | **2 passed** |
| `app/messages.test.ts` | **6 passed** — en/zh key and placeholder parity |
| `tests/research-outputs.spec.ts` | **3 passed** — includes Write→Preview→Write on create and edit |

### Full suite

Command used with P4/P5 DB suites pointed at `paper_viewer_p4t08_test`:

```bash
P4_T01_TEST_DATABASE_URL=… P4_T02_TEST_DATABASE_URL=… P4_T03_TEST_DATABASE_URL=… \
P4_T04_TEST_DATABASE_URL=… P4_T05_TEST_DATABASE_URL=… P4_T07_TEST_DATABASE_URL=… \
P4_T08_TEST_DATABASE_URL=… P5_T01_TEST_DATABASE_URL=… \
pnpm -r test
```

| Package | Result |
|---|---|
| `packages/core` | **13 files, 101 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **105 files, 970 passed; 3 files / 38 tests skipped** |
| **Full suite** | **1110 passed, 125 skipped, 0 failed** |

### Playwright

| Spec | Result |
|---|---|
| `tests/research-outputs.spec.ts` | **3 passed** |
| `tests/research-tasks.spec.ts` | **4 passed** |
| `tests/research-task-board.spec.ts` | **4 passed** |
| **Total** | **11 passed, 0 failed, 0 skipped** |

### Static / database checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **succeeded** |
| `prisma migrate status` | **44 migrations, database up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 10. Skipped tests and reasons

- **125 unit/integration tests skipped** because their P1/P3 database/environment gates were not enabled. They are not counted as passed.
- **Full Playwright suite not run**; only the three research-output/task specs ran.
- P4/P5 DB suites were not skipped in the full run above.

---

## 11. Known limitations and deferred work

1. **No citation attachment.** Requires the missing Phase 4 RAG/chunk/`Citation` substrate and approved evidence semantics. No speculative Citation table was added.
2. **No Discussion threads.** T5-3 remains next: anchors, threading, visibility, edit/delete and Activity integration must follow `DATA_MODEL.md` §5.4 / ADR-009.
3. **Editor is intentionally lightweight:** no toolbar, syntax highlighting, autosave, collaborative editing or image upload.
4. Preview is client-side; server persistence remains Markdown text.
5. No raw HTML rendering — this is deliberate security behavior.
6. P4-T06 reviewer workflow and P3 annotation/comment retention debt remain untouched.

---

## 12. Changed files (P5-T02 delta)

```text
apps/web/components/markdown-editor.tsx                    (new)
apps/web/components/markdown-editor.test.tsx               (new)
apps/web/components/research-outputs-panel.tsx
apps/web/messages/en.json
apps/web/messages/zh.json
apps/web/tests/research-outputs.spec.ts
docs/architecture/P5-T02-IMPLEMENTATION-REPORT.md
docs/architecture/DEVELOPMENT_ROADMAP.md
docs/architecture/IMPLEMENTATION_PLAN.md
```

No migration, Prisma or API file changed.

---

## 13. Git state

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` — unchanged
- Staged files: **none**
- All P3-T07-2, P4-T01–T09, P5-T01 and P5-T02 work remains in the working tree.
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

---

## 14. Recommended next task

**T5-3 — Discussion + publish** is next in the authoritative plan. Discussion can be implemented from the approved `DATA_MODEL.md` §5.4 / ADR-009 semantics. The AI-answer publish/citation portion remains blocked until the Phase 4 citation substrate exists; it must be split out rather than guessed.
