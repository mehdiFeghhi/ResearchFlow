# P2-T05 Report — Paper-Topic Dual-Write, Filtering & Canonical Classification

**Task:** P2-T05 (fifth implementation task of Phase P2)
**Date:** 2026-11-25
**Status:** **COMPLETE WITH DOCUMENTED LIMITATIONS**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

P2-T06 was not started. No schema or migration change was required.

---

## 1. Initial Git state

Recorded after the independent P2-T04 audit and before P2-T05 edits:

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

The P2-T04 audit fix (`topic-graph-canvas` role group + assertion) was already present and is documented in `P2-T04-AUDIT-REPORT.md`.

## 2. Scope

Implemented the authoritative P2-T05 scope:

1. Legacy/canonical dual-write on upload, ingest, save/revive and digest analysis.
2. `?topic=` subtree filtering in the library.
3. AI classification against canonical Topic ids/paths.
4. Library canonical Topic chips and breadcrumbs.
5. Archived-topic behavior and `?tag=` compatibility.

No legacy field was removed. No P2-T06 deprecation work was started.

## 3. Architecture decisions

### 3.1 Canonical candidates and model output

`getExistingTopics()` now returns:

```ts
{ id: string; name: string; path: string }[]
```

Only active topics are candidates. `assignTopics()` asks for:

```json
{ "topicIds": ["existing-id"], "newTopicNames": ["new root topic"] }
```

`packages/core/src/topic-classification.ts` is pure and deterministic:

- only candidate ids survive; unknown ids are discarded;
- `newTopicNames` use the P2-T02 normalization rules;
- a name whose normalized identity already matches a candidate reuses that id;
- duplicates, invalid names and non-strings are dropped;
- the result is capped at three total topics;
- the caller falls back to source keywords when the provider payload is unusable.

The model never receives or returns a parent id, so it cannot invent hierarchy.

### 3.2 Transactional dual-write

`packages/db/src/paper-topics.ts` owns one projection rule:

- resolve requested ids against active topics in the same workspace;
- resolve new names to an existing identity (including an archived root) or create one root Topic;
- take the same `pg_advisory_xact_lock(hashtext(workspaceId))` used by P2-T02/T03;
- insert `WorkspacePaperTopic` rows with `skipDuplicates`;
- update the legacy `WorkspacePaper.tags` array to canonical names, bounded to three.

Modes:

- `replace`: recompute the legacy tag projection from all canonical links.
- `fill`: add links but preserve non-empty curated tags.

The helper accepts an existing transaction; upload, ingest and save use one transaction for the paper row, links and tags. A test forces a caller exception after sync and verifies complete rollback.

### 3.3 Subtree filtering

`getTopicSubtreeIds()` uses a path-guarded recursive SQL query. Default mode returns an active root plus active descendants; archived descendants are excluded. Unknown, archived or cross-workspace roots produce no accessible selection (the page shows the unavailable state without revealing whether the id exists).

Library filtering uses canonical links:

```ts
topicLinks: { some: { topicId: { in: subtreeIds } } }
```

`?tag=` still filters the legacy array exactly as before.

### 3.4 Library integration

- Canonical topic row, ranked by visible-paper count, links to `/library?topic=<id>`.
- Selected topic breadcrumb links to ancestor filters plus `/topics?topic=<id>`.
- Paper rows show canonical Topic chips when links exist, falling back to legacy tag chips otherwise.
- Legacy tag row remains, labelled as legacy when canonical topics are present.
- Existing time/source/label/state/search/saved-by filters are preserved; `MoreTopics` now carries the topic filter too.

## 4. Files added and modified

### Added

- `packages/core/src/topic-classification.ts`
- `packages/core/tests/topic-classification.test.ts`
- `packages/db/src/paper-topics.ts`
- `packages/db/tests/paper-topics.db.test.ts`
- `apps/web/lib/paper-topics.ts`
- `apps/web/lib/topics.test.ts`
- `apps/web/tests/library-topics.spec.ts`
- `docs/architecture/P2-T05-REPORT.md`

### Modified

- `apps/web/lib/topics.ts` — canonical candidates and validated classifier.
- `apps/web/app/api/papers/route.ts` — upload dual-write transaction.
- `apps/web/app/api/papers/ingest/route.ts` — ingest dual-write transaction and keyword fallback.
- `apps/web/app/api/papers/[paperId]/save/route.ts` — new/revived save projection.
- `apps/web/lib/daily-digest.ts` — analysis tag writes project canonical links.
- `apps/web/app/(dashboard)/library/page.tsx` — `?topic=` filter, chips, breadcrumb and counts.
- `apps/web/components/more-topics.tsx` — preserves the topic filter.
- `packages/core/package.json`, `packages/db/package.json` — export/test script entries.
- `apps/web/lib/topic-service.ts` — exports `getTopicSubtreeIds`.
- `packages/db/src/topic-graph.ts` — subtree helper.
- `docs/architecture/DATA_MODEL.md`, `P2-knowledge-hierarchy-plan.md`.

## 5. Database changes

**None.** No migration was added or edited. The P2-T05 code uses the existing `Topic`, `WorkspacePaperTopic`, `WorkspacePaper.tags` and `ResearchPreferences` fields.

## 6. API and service changes

- No HTTP route URLs or authorization contracts changed.
- Existing topic/paper APIs retain their validation and role checks.
- Service additions: `getTopicSubtreeIds`, `syncPaperTopics`, `syncPaperTopicsInTransaction`.
- `getExistingTopics`/`assignTopics` are internal server functions; their signatures changed only for P2-T05 callers and tests.

## 7. Legacy dual-write behavior

| Path | Behavior |
|---|---|
| Upload PDF | Paper + WorkspacePaper + canonical links + tags in one transaction; keywords fallback without LLM. |
| Ingest | WorkspacePaper upsert + links + tags + analysis in one transaction; keywords fallback without LLM; unknown model ids ignored. |
| Save | New saved paper projects analysis tags into links; revived paper projects curated tags with `fill`; empty tags stay empty. |
| Digest analysis | Empty tags are filled with analysis keywords and projected into links; non-empty tags are untouched. |

Idempotency: duplicate links are prevented by the composite primary key; re-running with the same names creates no new topics/links. Concurrent writers serialize under the workspace lock and produce one root/one link.

## 8. Filtering behavior

- `?topic=<id>` includes the selected topic and active descendants.
- Unknown, archived or cross-workspace ids show the unavailable/empty state and never leak another workspace.
- Canonical links are the filter source; legacy-only papers are not invented into canonical results.
- `?tag=` remains unchanged.
- Existing time, label, reading state, source, saver and search filters are preserved and compose with the topic filter.
- No pagination exists in the current library page; existing semantics were not changed.

## 9. AI classification integration

- Prompt carries `id | root / path` candidates.
- Unknown ids are discarded and counted in the pure parser rejection result.
- New names are normalized, deduplicated and matched case-insensitively to existing candidates.
- New roots are created only after server validation, inside the locked transaction; no parent is invented.
- Provider failures, non-JSON responses and empty valid results fall back to source keywords.
- Archived topics are excluded from candidates and are not resurrected.

## 10. Library integration

- Canonical topic counts/chips and selected-topic breadcrumb.
- Chips navigate to the same library with `?topic=`.
- Paper rows prefer canonical chips; legacy chips remain for unbackfilled rows.
- Responsive flex-wrap layout and existing design tokens reused.
- Empty topic/unknown-topic messages added in both locales.

## 11. Tests and actual results

### New/updated tests

| Suite | Result |
|---|---|
| `packages/core/tests/topic-classification.test.ts` | **5/5 passed** |
| `packages/db/tests/paper-topics.db.test.ts` | **8/8 passed** (real PostgreSQL) |
| `apps/web/lib/topics.test.ts` | **3/3 passed** |
| `apps/web/tests/library-topics.spec.ts` | **3/3 passed** |

P2-T05 DB coverage includes topic/link/tag creation, idempotency, explicit-id/unknown-id/cross-workspace handling, fill vs replace, forced transaction rollback, concurrent writers, archived-root reuse and active-subtree filtering.

### Regression results

| Suite | Result |
|---|---|
| `apps/web` unit/API | **68 files / 694 tests passed** |
| `packages/core` | **10 files / 70 tests passed** |
| `packages/storage` | **2/2 passed** |
| `packages/db` unit | **21 passed**, 69 real-DB tests skipped without URLs |
| P2-T01 real PostgreSQL | **17/17 passed** |
| P2-T02 real PostgreSQL | **15/15 passed** |
| P2-T03 real PostgreSQL | **29/29 passed** |
| P2-T05 real PostgreSQL | **8/8 passed** |
| P2-T04 + P2-T05 targeted Playwright | **6/6 passed** |
| Library regression Playwright slice (filters/archived/topics) | **17/17 passed** |
| `pnpm -r lint` / typecheck | All workspaces passed |
| Next production build | Passed |
| `git diff --check` | Exit 0 |

### Full Playwright suite

- **113 tests: 93 passed, 19 failed, 1 did not run.**
- The same environment-only failures documented by the P2-T04 audit remain: PDF canvas/annotation/zoom/area tests, the Markdown clipboard assertion, password-reset mail (`RESEND_API_KEY` absent), and a popup/new-tab timing test.
- One P2-T04 topic graph test timed out under full-suite load while waiting for a duplicate-relation error; it passed in the targeted 6/6 run immediately afterward. No P2-T05 test failed.
- No test was weakened or removed.

## 12. Known limitations

1. **Legacy arrays remain.** They are still written as a bounded projection; deprecation is P2-T06.
2. **Canonical links are additive.** The sync helper does not delete old/manual links, to avoid destroying curated associations. Tags reflect all current canonical links, capped at three.
3. **Legacy-only papers are not returned by `?topic=`.** They require the P2-T02 backfill or a later save/analysis projection.
4. **Archived links are hidden.** Classification does not attach new papers to archived ids, but an archived root can be reused by identity without unarchiving; its links stay hidden from active filters/chips.
5. **Prompt size grows with the active topic list.** No semantic retrieval is introduced in P2-T05; the full active vocabulary is sent, matching the scoped classification design.
6. **Full browser suite has environment-only failures** as documented above; targeted P2-T04/P2-T05 and library regression slices are green.

## 13. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged files | 0 |
| Tracked modified files | 64 |
| Tracked deleted files | 3 (67 paths in `git diff`) |
| Untracked entries | 84 |
| Untracked files expanded | 172 |
| `git diff --check` | Clean (exit 0) |

No reset, clean, stash, checkout, branch switch, stage, commit or push was performed. All pre-existing modifications and untracked files remain intact.

---

## Final status

**P2-T05 COMPLETE WITH DOCUMENTED LIMITATIONS**

Legacy tags and canonical `WorkspacePaperTopic` rows are dual-written transactionally; AI classification validates canonical ids/paths and falls back safely; library `?topic=` filters the active subtree with canonical chips/breadcrumbs; `?tag=` and all existing filters remain compatible. P2-T06 was not started.
