# T3-1 — Workspace-Owned Document Tenancy Schema — Implementation Report

**Status:** **PASS — schema scope implemented and verified; follow-up Paper identity gap corrected and verified (2026-11-30).**
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** T3-1 only — `Document`, `DocumentVersion`, the `DocumentVersionStatus` enum, Workspace ownership fields, the `PaperFile` composite unique target, composite tenant foreign keys and an additive migration. No extraction, chunking, embedding, Qdrant, retrieval, worker, API or UI implementation.

> **Decision basis:** D-22 (Workspace-owned document representations), D-07 (workspace-scoped records + composite tenant FKs), D-37 (Qdrant is the intended vector store) and D-38 (Qdrant infrastructure remains an open engineering decision). This task is independent of Qdrant deployment.

> **T3-1 follow-up (2026-11-30):** the original T3-1 schema proved that a `DocumentVersion` and its `PaperFile` shared a Workspace, but not that they shared a Paper. A real-database reproduction confirmed that a same-Workspace, different-Paper attachment was accepted. Migration `20261130140000_t3_1_document_version_paper_identity` corrects this additively with a redundant `DocumentVersion.paperId` plus two composite foreign keys. The final invariant is recorded in §1.1 and §4 below; all existing rows are backfilled only from their parent `Document`, and invalid pre-existing rows stop the migration rather than being rewritten.

---

## 1. Models and constraints implemented

### `Document`

One Workspace's representation of a global `Paper`.

| Constraint | Purpose |
|---|---|
| `id` primary key | Stable document identity. |
| `workspaceId` not null | Explicit tenant owner. |
| `paperId` not null | Global bibliographic identity; not a tenant owner. |
| `@@unique([workspaceId, paperId])` | One `Document` per Workspace/Paper. |
| `@@unique([workspaceId, id])` | Composite target for future tenant children. |
| `@@unique([workspaceId, id, paperId])` | Follow-up composite target that carries the Paper identity into `DocumentVersion`. |
| FK `workspaceId → Workspace(id)` `ON DELETE CASCADE` | Workspace lifecycle. |
| Composite FK `(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` `ON DELETE CASCADE` | The Paper must already belong to the same Workspace library. |

### `DocumentVersion`

One immutable byte revision of a `Document`.

| Constraint | Purpose |
|---|---|
| `id` primary key | Stable version identity. |
| `workspaceId` not null | Explicit tenant owner. |
| `documentId` not null | Owning document. |
| `paperId` not null | Redundant Paper identity copied from the parent `Document`; both composite FKs force it to agree with the Document and the PaperFile. |
| `version` not null, `CHECK (version > 0)` | Positive revision number. |
| `paperFileId` not null | Required Workspace-owned private bytes. |
| `sha256` not null | Input byte hash carried on the version. |
| `status` (`DocumentVersionStatus`, default `PENDING`) | Version lifecycle, distinct from `PaperFile.status`. |
| `@@unique([documentId, version])` | One version number per document. |
| `@@unique([workspaceId, id])` | Composite target for future tenant children. |
| Composite FK `(workspaceId, documentId, paperId) → Document(workspaceId, id, paperId)` `ON DELETE CASCADE` | Version and document must share a Workspace **and** Paper. |
| Composite FK `(workspaceId, paperId, paperFileId) → PaperFile(ownerWorkspaceId, paperId, id)` `ON DELETE RESTRICT` | Private bytes must be owned by the same Workspace **and** belong to the same Paper; versions are not silently deleted with bytes. |
| FK `workspaceId → Workspace(id)` `ON DELETE CASCADE` | Workspace lifecycle. |

### `PaperFile` composite target

- Added `@@unique([ownerWorkspaceId, id])` in T3-1.
- Added `@@unique([ownerWorkspaceId, paperId, id])` in the follow-up so a `DocumentVersion` can prove Paper identity.
- `ownerWorkspaceId` remains nullable for legacy rows.
- A `NULL`-owned legacy file cannot satisfy the non-null composite FK, so it cannot be referenced by a `DocumentVersion`.

### 1.1 Final Paper identity invariant

For every `DocumentVersion`:

```text
DocumentVersion.workspaceId = Document.workspaceId = PaperFile.ownerWorkspaceId
Document.paperId            = DocumentVersion.paperId = PaperFile.paperId
```

`DocumentVersion.paperId` is intentionally redundant with `Document.paperId`. It is required because PostgreSQL cannot prove a relationship between two parent rows without a shared key on the child. It cannot become inconsistent: the `(workspaceId, documentId, paperId)` foreign key pins it to the parent Document, and the `(workspaceId, paperId, paperFileId)` foreign key pins it to the referenced `PaperFile`. No application-level check is required for correctness.

### `DocumentVersionStatus`

`PENDING` | `PROCESSING` | `READY` | `FAILED`.

This is the document-version state. It does not replace `PaperFile.status` (byte storage) and does not model extraction-run state (T3-2).

---

## 2. Migration details

**Migrations:**

1. `packages/db/prisma/migrations/20261130130000_t3_1_document_tenancy/migration.sql` — original tenancy schema.
2. `packages/db/prisma/migrations/20261130140000_t3_1_document_version_paper_identity/migration.sql` — follow-up Paper identity correction.

Original T3-1 migration:

- Creates the `DocumentVersionStatus` enum.
- Adds `PaperFile_ownerWorkspaceId_id_key`.
- Creates `Document` and `DocumentVersion` with primary keys, unique indexes, query indexes, foreign keys and the positive-version CHECK.
- Additive only: no column dropped or retyped, no table dropped, no legacy row updated or assigned to a Workspace.
- No `Embedding` table, vector column, vector index, pgvector extension or Qdrant object.

Follow-up correction:

- Adds nullable `DocumentVersion.paperId`, backfills it **only** from the parent `Document.paperId`, then sets it `NOT NULL`.
- Adds `Document_workspaceId_id_paperId_key` and `PaperFile_ownerWorkspaceId_paperId_id_key`.
- Replaces the Workspace-only `DocumentVersion` relationships with the stricter `(workspaceId, documentId, paperId)` and `(workspaceId, paperId, paperFileId)` composite foreign keys.
- Detects an existing cross-Paper or cross-Workspace version and aborts with an explicit error. It never rewrites a `PaperFile` or assigns ownership.
- Leaves legacy `NULL`-owned `PaperFile` rows untouched and unreferenceable.

**Applied and verified on:**

1. A fresh disposable database with the full migration history (`prisma migrate deploy`): all migrations applied.
2. An upgrade database with the full pre-T3-1 migration chain and representative legacy rows: T3-1 migration applied; legacy `User`, `Workspace`, `Paper`, `WorkspacePaper` and `PaperFile` counts unchanged; new tables empty.
3. `prisma migrate diff --from-url <fresh test DB> --to-schema-datamodel prisma/schema.prisma --exit-code`: **No difference detected.**

---

## 3. Legacy data handling

- No backfill. Existing `PaperFile` rows keep their current `ownerWorkspaceId`, including `NULL`.
- Existing `Paper` and `WorkspacePaper` rows are untouched.
- No `Document` or `DocumentVersion` row is created for legacy papers.
- A legacy `PaperFile` with `ownerWorkspaceId = NULL` remains readable by existing paths but **cannot** be referenced by a `DocumentVersion`. This is intentional: assigning it to an arbitrary Workspace would violate D-22.
- A legacy `PaperFile` with a non-null owner can be referenced only by a version in that same Workspace.
- If a legacy paper needs a document representation, a later task must create the `Document`/`DocumentVersion` explicitly for the owning Workspace; this task does not infer ownership.

---

## 4. Cross-Workspace isolation guarantees

Enforced at the database level:

1. A `Document` for Workspace A cannot reference a `Paper` that is not filed in Workspace A (`Document_workspaceId_paperId_fkey`).
2. A `DocumentVersion` for Workspace A cannot reference a `Document` owned by Workspace B, or a Document for a different Paper (`DocumentVersion_workspaceId_documentId_paperId_fkey`).
3. A `DocumentVersion` for Workspace A cannot reference a `PaperFile` owned by Workspace B, or a PaperFile belonging to a different Paper (`DocumentVersion_workspaceId_paperId_paperFileId_fkey`).
4. A `DocumentVersion` cannot reference a `PaperFile` with a `NULL` owner.
5. A tenant-scoped read (`findFirst({ id, workspaceId })`) does not return a foreign Workspace's document.
6. Deleting a `Document` cascades its versions; deleting a `PaperFile` that a version references is restricted.
7. The `Paper` row remains global; no private bytes, versions or document representations are shared through it.

---

## 5. Tests executed and results

All commands were actually executed.

| Check | Command | Result |
|---|---|---|
| Prisma validation | `prisma validate --schema prisma/schema.prisma` | **Valid** |
| Prisma client generation | `pnpm --filter @paper-viewer/db prisma:generate` | **Generated** |
| Type checking (all workspaces) | `pnpm -r lint` | **Passed** (core, storage, db, web) |
| DB unit/migration tests | `pnpm --filter @paper-viewer/db test` | **44 passed, 98 skipped** (DB tests skip without a DB URL) |
| T3-1 DB integration tests | `T3_1_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:document-tenancy-db` | **11 passed, 0 failed** |
| Core unit tests | `pnpm --filter @paper-viewer/core test` | **106 passed** |
| Web unit tests | `pnpm --filter @paper-viewer/web test` | **963 passed, 124 skipped, 0 failed** |
| Migration diff | `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code` | **No difference detected** |
| Upgrade-path migration | Full pre-T3-1 chain + legacy rows, then T3-1 SQL | **Applied; legacy rows preserved** |
| Follow-up DB tests | `T3_1_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/db test:document-tenancy-db` | **12 passed, 0 failed** |
| Follow-up migration guard | `pnpm --filter @paper-viewer/db test` | **49 passed, 99 skipped** |
| Follow-up migration diff | `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code` | **No difference detected** |
| Follow-up upgrade path | Pre-follow-up chain + valid `DocumentVersion` + legacy `NULL`-owner file, then follow-up SQL | **Applied; valid row and legacy file unchanged; `paperId` backfilled from Document; cross-Paper and NULL-owner inserts rejected** |
| Invalid pre-existing row | Pre-follow-up chain + cross-Paper `DocumentVersion`, then follow-up SQL | **Aborted with explicit error and rolled back; no row rewritten** |

The 12 T3-1 DB tests cover:

- successful Document/Version creation in the owning Workspace and Paper;
- rejection of a same-Workspace `PaperFile` belonging to a different Paper, including a forged `paperId`;
- rejection of a Document whose Workspace does not own the Paper association;
- rejection of a Version referencing another Workspace's `PaperFile`;
- rejection of a Version whose Workspace does not own the Document;
- rejection of a legacy `NULL`-owned `PaperFile`, whose stored row remains unchanged;
- one Document per Workspace/Paper;
- one version number per Document;
- rejection of non-positive version numbers;
- restricting deletion of a `PaperFile` that a Version references;
- cascading versions when their Document is deleted;
- tenant-scoped read not returning a foreign document.

---

## 6. Files changed

- `packages/db/prisma/schema.prisma` — `Document`, `DocumentVersion`, `DocumentVersionStatus`, relations and `PaperFile` composite unique; follow-up adds `DocumentVersion.paperId` and the Paper-identity composite targets.
- `packages/db/prisma/migrations/20261130130000_t3_1_document_tenancy/migration.sql` — additive tenancy migration.
- `packages/db/prisma/migrations/20261130140000_t3_1_document_version_paper_identity/migration.sql` — additive follow-up Paper identity correction.
- `packages/db/tests/document-tenancy.db.test.ts` — real-PostgreSQL cross-tenant and cross-Paper constraint tests.
- `packages/db/tests/document-tenancy-migration.test.ts` — static migration/schema guard, including the follow-up migration.
- `packages/db/package.json` — `test:document-tenancy-db` script.
- `docs/architecture/T3-1-IMPLEMENTATION-REPORT.md` — this report.
- `docs/architecture/IMPLEMENTATION_PLAN.md` — T3-1 status.
- `docs/architecture/DEVELOPMENT_ROADMAP.md` — Phase 3 status.
- `docs/architecture/DATA_MODEL.md` — implemented-schema status and remaining scope.
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` — current-state note.
- `docs/architecture/QDRANT_ALIGNMENT.md` — T3-1 implementation status.

---

## 7. Remaining limitations

- **No service/route integration was required by the approved T3-1 scope.** T3-1 explicitly stops at Prisma client types and schema. Upload/reprocess wiring is T3-6; extraction persistence is T3-2.
- No active-version/extraction/chunk pointers: `Document.currentVersionId`, `activeExtractionRunId` and `activeChunkSetId` are deferred to T3-2.
- No extraction runs, pages, blocks, chunk sets, chunks, citations, embeddings or retrieval.
- No Qdrant deployment, collection, index or integration; D-38 remains open.
- A `DocumentVersion` is now constrained to the same **Workspace and Paper** as its `PaperFile`. The former same-Workspace cross-Paper gap is closed by the follow-up migration and covered by a database test.
- Legacy `NULL`-owned `PaperFile` rows must be resolved by an explicit future migration/decision; they cannot be attached to a `DocumentVersion` and were not assigned arbitrarily.
- If a deployment already contains a cross-Paper `DocumentVersion`, the follow-up migration intentionally fails and rolls back. Resolving that data requires an explicit decision; the migration does not choose which side is authoritative.

---

## 8. Vector-store confirmation

**No vector-store implementation was introduced.** This task added:

- no `Embedding` table;
- no vector column;
- no vector index;
- no pgvector extension;
- no Qdrant collection or index;
- no embedding generation or persistence;
- no retrieval v2 or worker.

Qdrant remains the approved direction under D-37; its technical details remain under D-38.

---

## 9. Git state

| Check | Result |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` |
| Staged | 0 |
| Modified tracked files | 35 |
| Untracked files | 136 |
| Total status entries | 134 |

The working tree contains the pre-existing P3/P4/P5 application and documentation changes. T3-1 and its follow-up preserved them and made only the schema, migration, test and documentation changes listed above. No staging, commit, push, reset, clean, stash, rebase or destructive checkout was executed.
