# P2-T02 Report — Deterministic, Idempotent Legacy Knowledge Backfill

**Task:** P2-T02 (second implementation task of Phase P2)
**Date:** 2026-11-25
**Status:** **P2-T02 COMPLETE WITH DOCUMENTED LIMITATIONS**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

---

## 1. Initial Git state

Recorded before any P2-T02 edit:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged changes | 0 files |
| Tracked files modified | 61 |
| Tracked files deleted | 3 |
| Untracked files | 120 |
| `git diff --check` | Clean (exit 0) |

The worktree already contained substantial uncommitted P1/user work, including a modified `packages/db/prisma/schema.prisma` and the whole untracked `docs/` tree. All pre-existing modifications and untracked files were treated as user-owned. No `git reset`, `git clean`, `git stash`, `git checkout`, `git switch`, staging, commit or push was performed.

A pre-task snapshot of the status, diff and untracked list was taken outside the repository.

## 2. Existing architecture reviewed

Read before implementation:

- `docs/architecture/P2-knowledge-hierarchy-plan.md`
- `docs/architecture/P2-T01-REPORT.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/SECURITY_DESIGN.md`
- `packages/db/prisma/schema.prisma` and all 33 migrations
- `packages/core/src/topic-tree.ts`
- `packages/db/scripts/backfill-labels.ts`, `apps/web/scripts/migrate-legacy-files.ts`, `apps/web/lib/legacy-migration.ts`
- `apps/web/lib/topics.ts`, `apps/web/lib/daily-digest.ts`, `apps/web/app/api/papers/ingest/route.ts`, `apps/web/app/api/papers/[paperId]/save/route.ts`, `apps/web/app/api/settings/preferences/route.ts`, library filtering
- `Workspace`, `WorkspaceMembership`, `WorkspacePaper`, `ResearchPreferences`, `Topic`, `WorkspacePaperTopic`, existing composite-FK and audit conventions

## 3. Legacy structures discovered (verified semantics)

| Source | Actual representation | Production usage observed | Backfill treatment |
|---|---|---|---|
| `ResearchPreferences.topics` | `text[] NOT NULL DEFAULT '{}'` | Newline-separated settings input, trimmed and blank-filtered on write. No canonical identity. | Root `Topic` per normalized identity. |
| `ResearchPreferences.keywords` | `text[] NOT NULL DEFAULT '{}'` | Comma-separated settings input, trimmed and blank-filtered on write. Also used by `getExistingTopics()`. | Root `Topic` per identity; merged with topics only on exact normalized identity. |
| `WorkspacePaper.tags` | `text[] NOT NULL DEFAULT '{}'` | Curated library tags and AI analysis keywords (`MAX_TAGS = 3` in daily digest); ingest writes classifier topics. Filtered by Prisma `tags: { has: tag }`. | Root `Topic` + `WorkspacePaperTopic` per paper/topic pair. |

Important data-shape findings:

- `ResearchPreferences` has **no foreign key** to `Workspace`; only a unique `workspaceId`. Orphan preference rows are possible and must not be assigned an owner by guesswork.
- `WorkspacePaper` does have a workspace FK, and its composite `(workspaceId, paperId)` is the tenancy anchor. A paper-tag row cannot legitimately lack a workspace.
- PostgreSQL `text[]` columns can contain `NULL` elements even though Prisma declares `String[]`. The backfill reads legacy arrays with parameterized raw SQL so a single malformed element does not abort a workspace.
- Legacy arrays are written by multiple paths (`ingest`, `daily-digest`, manual save) and are not uniformly cased, trimmed or deduplicated.

## 4. Backfill design

### 4.1 Components

| File | Responsibility |
|---|---|
| `packages/core/src/topic-backfill.ts` | Pure normalization, identity, stable hash, slug, audit previews. |
| `packages/db/src/topic-backfill.ts` | Batched engine: workspace isolation, advisory locks, topic resolution, association upserts, dry-run planner, report. |
| `packages/db/scripts/backfill-topics.ts` | Operator CLI (`--dry-run`, `--apply`, `--workspace`, `--batch-size`, `--report`). |
| `apps/web/lib/topic-hierarchy.ts` | Stable application re-export for later P2 tasks. No HTTP surface. |
| `packages/core/tests/topic-backfill.test.ts` | 15 pure unit tests. |
| `packages/db/tests/topic-backfill.db.test.ts` | 15 real-PostgreSQL invariant tests. |

### 4.2 Processing flow

1. Enumerate workspaces in keyset order (`Workspace.id`), or one workspace when filtered.
2. Read that workspace's `ResearchPreferences` with raw SQL.
3. Process `topics`, then `keywords` in bounded batches. Each batch is one transaction holding `pg_advisory_xact_lock(hashtext(workspaceId))`.
4. Page `WorkspacePaper` rows by `WorkspacePaper.id` ascending. Each page is one locked transaction: resolve root topics, then insert links with `createMany({ skipDuplicates: true })`.
5. Accumulate per-workspace counts; continue to the next workspace after a failure; emit progress and a final report.
6. Never update or delete a legacy row/array.

The whole corpus is never loaded: workspaces and papers are keyset-paginated; preference entries and papers are batched. The dry-run planner retains one entry per distinct topic identity per workspace (vocabulary, not the paper corpus).

## 5. Normalization and collision policies

### 5.1 Normalization

Implemented in `normalizeTopicName()`:

1. Reject non-strings (`not_a_string`).
2. Unicode NFC; control/format/zero-width characters removed or converted to space; whitespace runs collapsed; trim.
3. Reject empty (`empty`).
4. Reject more than `MAX_TOPIC_NAME_LENGTH = 200` code points (`too_long`). No truncation, because truncation can merge different topics.
5. Reject unpaired UTF-16 surrogates (`invalid_unicode`).
6. Preserve the cleaned display casing.
7. Canonical identity = `lower(displayName)`.

### 5.2 Topics vs keywords collision policy

- Topics, keywords and tags share one canonical namespace per workspace: `lower(normalized name)`.
- Same identity → one root `Topic`. This is the only merge.
- Different normalized strings are never merged, even if synonyms. No AI/semantic merging in the migration.
- Display-name precedence is deterministic: `topics` → `keywords` → `tags` (papers in ascending `WorkspacePaper.id`, then legacy array order). First valid casing wins; later sources reuse without renaming.
- An existing root with the same identity is reused even when archived. The backfill never unarchives or renames it.
- No parent is inferred. Every created topic has `parentId = NULL`, `depth = 0`, `sortOrder = 0`.

### 5.3 Slug policy

`slug = <ASCII base>-<40-bit FNV-1a hash of identity>`

- ASCII base is NFKD-folded, lowercased, non-alphanumerics collapsed to dashes, bounded to 64 characters; non-Latin names fall back to `topic`.
- The hash suffix is always present, so identities sharing a readable base (`LLM Serving`, `llm-serving`, `LLM/Serving`) have distinct slugs independent of processing order or batch size.
- A genuine collision (hash collision or operator-created slug) falls through `<slug>`, `<slug>-2`, `<slug>-3`, … inside the lock. The same identity always produces the same candidate sequence.

## 6. Idempotency guarantees

| Logical row | Database invariant |
|---|---|
| Root topic identity | `Topic_root_name_ci_key` on `(workspaceId, lower(name)) WHERE parentId IS NULL` |
| Topic slug | `Topic_workspaceId_slug_key` on `(workspaceId, slug)` |
| Paper-topic link | `WorkspacePaperTopic_pkey` on `(workspaceId, paperId, topicId)` |

Write behavior:

- Topic insert: `INSERT … ON CONFLICT DO NOTHING RETURNING …`; on conflict it resolves the winner by canonical name, then slug, and retries the next deterministic slug candidate only when the slug belongs to a different identity.
- Association insert: `createMany({ skipDuplicates: true })`.
- Each batch runs in a transaction with a per-workspace advisory lock. Two concurrent runs serialise; the database constraints remain the final arbiter even for a direct writer that bypasses the lock.
- Re-running after success produces `topicsCreated = 0`, `paperTagAssociationsCreated = 0` and reports existing links as `associationsExisting`.
- A partial failure rolls back only the current batch. Committed batches remain; re-running safely resumes.

## 7. Workspace isolation guarantees

- Every created topic and link uses the workspace that owned the legacy row; no user, paper title, session or request input is used to infer ownership.
- `WorkspacePaperTopic` keeps both composite FKs from P2-T01, so a topic, paper and link cannot straddle workspaces at the database level.
- Orphan `ResearchPreferences` rows are counted/sampled in `orphanPreferences` and skipped; their arrays are untouched.
- `orphanWorkspacePapers` is counted as a corruption check; the FK should make it impossible.
- Identical names/tags in two workspaces produce two independent topics with the same name but different ids and identical deterministic slugs (slug uniqueness is per workspace).
- The engine never queries papers for a workspace other than the one currently being processed.

## 8. Migration execution instructions

The backfill is an operator script, not a SQL migration. No new migration was required; P2-T01's schema is sufficient.

```bash
# 0. Apply the existing migrations first.
pnpm --filter @paper-viewer/db exec prisma migrate deploy

# 1. Read-only dry run for all workspaces.
pnpm --filter @paper-viewer/db backfill:topics -- \
  --dry-run --report=/tmp/topic-backfill-dry.json

# 2. Optional: inspect one workspace.
pnpm --filter @paper-viewer/db backfill:topics -- \
  --dry-run --workspace=<workspaceId>

# 3. Apply for one workspace.
pnpm --filter @paper-viewer/db backfill:topics -- \
  --apply --workspace=<workspaceId> --report=/tmp/topic-backfill-ws.json

# 4. Apply for every workspace (low-traffic window).
pnpm --filter @paper-viewer/db backfill:topics -- \
  --apply --batch-size=100 --report=/tmp/topic-backfill-all.json
```

- Default is dry-run; `--apply` is required to write.
- `--batch-size` is clamped to `1…500`; default `100`.
- A failed workspace is reported and the run continues. Exit code is `1` if any workspace failed; fix the cause and re-run the same command.
- `--report` writes the full JSON audit report; stdout also contains the report.
- Legacy arrays are never removed, so rollback of the logical projection is a later P2-T06 decision, not part of this task.

## 9. Dry-run results (actual)

Executed against a disposable database seeded with a mixed-case/duplicate/blank fixture:

| Run | Topics created | Topics reused | Links created | Links existing | Rejected entries | Legacy rows changed |
|---|---:|---:|---:|---:|---:|---|
| Dry run (`--dry-run`, batch 1) | 4 | 4 | 4 | 0 | 2 | 0 |
| Apply (`--apply`, batch 1) | 4 | 4 | 4 | 0 | 2 | 0 |
| Re-run (`--apply`, batch 2) | 0 | 8 | 0 | 4 | 2 | 0 |

The fixture had `topics = ["LLM Serving","llm serving","   "]`, `keywords = ["KV Cache","Retrieval Augmented Generation"]`, and paper tags including a duplicate `KV Cache`, a blank, `RAG` and `retrieval augmented generation`. Resulting roots were `KV Cache`, `LLM Serving`, `RAG`, `Retrieval Augmented Generation`; legacy arrays were verified unchanged before/after.

## 10. Test evidence

### 10.1 Pure unit tests — `packages/core/tests/topic-backfill.test.ts` (15)

Covers trimming/whitespace collapse, casing identity, non-merging of different strings, empty/null/non-string, over-length, malformed Unicode, control/zero-width stripping, display preservation, stable slugs, same-base distinct slugs, order independence, non-Latin fallback, bounded base, collision candidates, hash determinism/bounds, and audit previews.

### 10.2 Real PostgreSQL tests — `packages/db/tests/topic-backfill.db.test.ts` (15)

| # | Required scenario | Test |
|---:|---|---|
| 1 | Normal topic migration | `migrates preference topics into distinct root topics` |
| 2 | Keyword migration | `migrates keywords and merges only exact case-insensitive identities` |
| 3 | Paper-tag migration | `migrates paper tags into workspace-scoped associations` |
| 4 | Duplicate entries | `deduplicates repeated values within and across sources` |
| 5 | Case-insensitive collisions | `resolves case-insensitive collisions without creating duplicates` |
| 6 | Slug collisions | `gives distinct identities with the same readable base distinct stable slugs` |
| 7 | Empty/malformed values | `rejects empty and NULL legacy entries while preserving them` |
| 8 | Missing workspace ownership | `skips preferences whose workspace does not exist without guessing ownership` |
| 9 | Cross-workspace isolation | `keeps identical names and tags isolated per workspace` + `can restrict a run to one workspace` |
| 10 | Duplicate association prevention | `is idempotent and never duplicates associations` |
| 11 | Repeated execution | `is idempotent and never duplicates associations` |
| 12 | Partial failure/recovery | `resumes safely after a partial failure` |
| 13 | Concurrent execution | `allows concurrent runs without duplicate logical topics or links` |
| 14 | Legacy preservation | `preserves every legacy row and array across runs` |

Additional coverage: dry-run writes nothing and matches the subsequent apply with a different batch size; the legacy `?tag=` filter query returns the same rows after backfill.

The test suite verifies database constraints with a real PostgreSQL 16 instance. It does not mock Prisma.

## 11. Validation commands and actual results

| Check | Command | Actual result |
|---|---|---|
| Prisma validation | `pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma` | `The schema at prisma/schema.prisma is valid 🚀` |
| Fresh migration | `dropdb/createdb paper_viewer_p2t02_test` + `pnpm --filter @paper-viewer/db exec prisma migrate deploy` | `33 migrations`, `All migrations have been successfully applied.` |
| Migration status | `prisma migrate status` | `33 migrations found`, `Database schema is up to date!` |
| Drift (migrations → schema) | `prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url …` | `No difference detected.` |
| Drift (live DB → schema) | `prisma migrate diff --from-url … --to-schema-datamodel prisma/schema.prisma --exit-code` | `No difference detected.` |
| Upgrade rehearsal | 32 pre-P2 migrations → seed legacy arrays → deploy `20261124150000_topic_hierarchy` → run CLI | Succeeded; `Topic=0`, links `0` immediately after migration; arrays unchanged; backfill then created 2 roots and 2 links; arrays still unchanged. |
| Backfill integration | `P2_T02_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:topic-backfill-db` | **15/15 passed** |
| Core unit | `pnpm --filter @paper-viewer/core test` | **8 files / 57 tests passed** |
| DB unit (normal CI) | `pnpm --filter @paper-viewer/db test` | 5 files / 15 tests passed; 2 DB files / 32 tests skipped by design (17 P2-T01 + 15 P2-T02) |
| Storage | `pnpm --filter @paper-viewer/storage test` | **2/2 passed** |
| Web | `pnpm -r test` (apps/web portion) | **64 files / 665 tests passed** |
| Repository lint | `pnpm -r lint` | core, storage, db, web all passed |
| CLI dry run | `backfill:topics -- --dry-run --report=/tmp/…` | No writes; report matched apply |
| CLI apply + re-run | `backfill:topics -- --apply` twice | First: 4 topics/4 links; second: 0/0, 4 existing links |
| Whitespace check | `git diff --check` | Exit 0 |

Not run: Playwright/E2E (no UI, route, HTTP surface or runtime read-path changed) and production deployment (out of scope).

## 12. Known limitations

1. **200-code-point display cap.** Longer legacy values are reported as `too_long` and skipped, never truncated. Their legacy arrays remain intact. This avoids silent merges and oversized B-tree index keys.
2. **Orphan preferences are not migrated.** `ResearchPreferences` has no workspace FK; rows without a workspace are counted/sampled and left untouched. Recovering them requires an operator decision, not a guessed owner.
3. **No automatic transaction retry loop.** A transient database failure aborts the current workspace; already committed batches remain and the operator re-runs the same command. This is safe but manual.
4. **Dry-run planner memory is per workspace.** It stores one entry per distinct canonical topic identity so cross-batch duplicates count as reuse. It does not store papers/tags in bulk.
5. **Real-database tests are opt-in.** Without `P2_T02_TEST_DATABASE_URL` the 15 invariant tests are skipped in the normal CI run; they were executed manually and passed. This mirrors the P2-T01 convention.
6. **Audit is a JSON report, not an `AuditEvent` row.** No P2 audit action/schema change was in scope. The report contains per-workspace counts, rejected samples and failures; no unrelated enum or table was added.
7. **Unicode identity authority is PostgreSQL.** Lookups use `lower(name) = lower(value)` so the database index is authoritative. The slug uses JavaScript lowercase and FNV-1a; a pathological Unicode/collation mismatch is still resolved by the unique constraints and the deterministic suffix loop, but the readable slug base may differ from an operator's expectation for exotic scripts.
8. **Archived and soft-deleted workspaces are included.** Their legacy data is preserved/migrated too; the backfill does not resurrect archived topics or workspaces.
9. **No dual-write, API, UI, filtering, AI classification or legacy deprecation.** These are P2-T03–T06 by task scope.

## 13. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged changes | 0 files |
| Tracked files modified | 62 (61 pre-existing + `pnpm-lock.yaml` for the runtime dependency move) |
| Tracked files deleted | 3 (pre-existing) |
| Untracked files | 127 (120 pre-existing + 7 created here) |
| `git diff --check` | Clean (exit 0) |

New untracked files created by P2-T02:

- `packages/core/src/topic-backfill.ts`
- `packages/core/tests/topic-backfill.test.ts`
- `packages/db/src/topic-backfill.ts`
- `packages/db/scripts/backfill-topics.ts`
- `packages/db/tests/topic-backfill.db.test.ts`
- `apps/web/lib/topic-hierarchy.ts`
- `docs/architecture/P2-T02-REPORT.md`

Pre-existing untracked documentation edited in place:

- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/P2-knowledge-hierarchy-plan.md`

Pre-existing modified manifests edited in place (already modified before this task):

- `packages/core/package.json` (export `./topic-backfill`)
- `packages/db/package.json` (export `./topic-backfill`; `backfill:topics` and `test:topic-backfill-db` scripts; core moved to runtime dependencies)

Newly modified tracked file:

- `pnpm-lock.yaml` — minimal 3-line importer change reflecting that `@paper-viewer/core` is a runtime dependency of `@paper-viewer/db`.

No schema change and no new migration. `packages/db/prisma/schema.prisma` was not touched by P2-T02.

## 14. Commit / push confirmation

**No commit was created. No push was performed. No file was staged.** HEAD remains `81edda5c4f48be3d5400c121b81567d7051b6093` on `feat/llm-api-key-encryption`.

---

## Final status

**P2-T02 COMPLETE WITH DOCUMENTED LIMITATIONS**

The backfill deterministically projects legacy topics, keywords and paper tags into workspace-scoped root topics and paper-topic links; it is additive, idempotent, resumable, concurrency-safe at the workspace level, tested against real PostgreSQL constraints, and leaves every legacy array/row intact. The documented limitations are the deliberate 200-code-point cap, skipped orphan preferences, manual retry after a workspace failure, opt-in database tests, and the deliberately deferred P2-T03–T06 surfaces.
