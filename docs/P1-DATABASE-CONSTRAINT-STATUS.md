# P1-T10-D — Workspace Ownership Constraint Contract: Status & Blockers

**Status:** NOT NULL / Contract step **BLOCKED** — no production database was available for inspection, and every ownership column that the migration flags can still have unresolved `MigrationIssue` rows. No arbitrary tenant ID or unsafe default was assigned, and no `NOT NULL` migration was added.

---

## 1. Per-column determination

Source: `packages/db/prisma/schema.prisma` and `packages/db/prisma/migrations/20261122130000_workspace_foundation/migration.sql` (WF).

| Column | Nullability / onDelete | MigrationIssue reason(s) | Safe to make NOT NULL now? |
|---|---|---|---|
| `PaperFile.ownerWorkspaceId` | `String?`; FK → `Workspace` **Cascade** and composite FK → `WorkspacePaper(workspaceId,paperId)` **Cascade** | `AMBIGUOUS_OWNER_WORKSPACE` (WF:179–183) | **NO** — flagged rows may remain; no production data to prove otherwise. |
| `PaperFileExtract.ownerWorkspaceId` | `String?`; FK → `Workspace` **Cascade** | `AMBIGUOUS_OWNER_WORKSPACE` (WF:205–208) | **NO** — same blocker. |
| `PaperChatMessage.workspaceId` | `String?`; composite FK → `WorkspacePaper` **Cascade** | `AMBIGUOUS_WORKSPACE` (WF:226–229) | **NO** — no sole-workspace fallback exists in the backfill; any unverified message is flagged. |
| `PaperAnalysis.workspaceId` | `String?`; FK → `Workspace` **Cascade** | `INVALID_OR_MISSING_WORKSPACE` (WF:238–241) | **NO** — every pre-existing NULL is flagged unconditionally. |
| `Paper.blobUrl` | `String?`; no FK (deprecated legacy) | `LEGACY_PUBLIC_BLOB_URL` (WF:248–251) plus script reasons `AMBIGUOUS_LEGACY_OWNER`, `LEGACY_BYTES_UNAVAILABLE`, `LEGACY_OBJECT_PRESERVED`, `PRIVATE_DESTINATION_UNVERIFIED`, `MIGRATION_FAILED` | **N/A** — this column is intentionally cleared, never made NOT NULL. |
| `Workspace.createdById` | `String?`; FK → `User` **ON DELETE SET NULL** (WF:261, schema:170) | none | **NO** — no issue rows, but `ON DELETE SET NULL` is required by the approved D-01c semantics (a co-owner deletion nulls the creator snapshot while `AuditEvent.actorName` survives). Changing this needs explicit product-owner/change-control authorization. |

All other nullable workspace-related columns (`Workspace.slug`, `deletedAt`, `WorkspacePaper.importedById`, `Invitation.invitedById`, `WorkspacePaper.blobUrl`, `AuditEvent.workspaceId`/`actorId`, `MigrationIssue.resolvedAt`) are nullable by design and are **not** ownership columns to tighten.

---

## 2. Why no additive NOT NULL migration was added

The WF migration is explicitly "Expand → Migrate → Validate → **(no Contract yet)**" (WF:1–10, 253–258). P0 §12.4 gates the Contract step on validation and operator resolution of every `MigrationIssue`. With no production credentials available, there is no evidence that the flagged sets are empty; applying `SET NOT NULL` would fail on the first unresolved row or, worse, be "fixed" by guessing a tenant. Both are prohibited.

---

## 3. Operator resolution process (per blocking record)

1. Enumerate: `SELECT * FROM "MigrationIssue" WHERE "resolvedAt" IS NULL ORDER BY "entityType","entityId";`
2. For `PaperFile` / `PaperFileExtract`: prove the owner from the S3 key prefix plus a verified `WorkspacePaper` row, or from the uploader's deterministic default workspace plus a library association. Copy bytes to a private key for that workspace if needed.
3. For `PaperChatMessage`: require both an ACTIVE membership for `userId` and a `WorkspacePaper` row for `(workspaceId, paperId)`. If either is missing, the message cannot be assigned safely — quarantine it.
4. For `PaperAnalysis`: require an existing Workspace AND a verified paper-in-library relationship; a bare non-null `workspaceId` from legacy data is not proof.
5. For `Paper.blobUrl`: run the storage migration (§2–§6 of `P1-LEGACY-MIGRATION-RUNBOOK.md`) until the legacy URL is cleared and anonymous access fails.
6. Apply the fix, then close only that record:
   `UPDATE "MigrationIssue" SET "resolvedAt" = now() WHERE id = '<id>';`
7. Re-run the migration script where storage is involved; re-check §5 of the runbook.

**Never** assign a blanket default workspace, invent a tenant ID, or resolve an ambiguous record by choosing one of several candidates. If ownership cannot be proven, leave the record unresolved and escalate to the Product Owner.

---

## 4. Contract step (future, only after §3 is complete)

Once every blocking record is resolved and verified empty, an operator may add a separate additive migration of the form:

```sql
ALTER TABLE "PaperFile" ALTER COLUMN "ownerWorkspaceId" SET NOT NULL;
-- repeat for PaperFileExtract, PaperChatMessage, PaperAnalysis
```

`Workspace.createdById` is **excluded** from this step: its `ON DELETE SET NULL` semantics are approved and must remain unchanged without explicit authorization.

---

## 5. P1-T11 staging rehearsal — actual data audit and decisions

Environment: disposable local PostgreSQL 16 on `127.0.0.1:5432`, database `paper_viewer_p1_t11` created for this rehearsal, 29 migrations applied, no production credentials. Synthetic rows only.

| Column | Total | NULL | Non-NULL valid workspace | Unresolved issue affecting it | Decision | Evidence |
|---|---:|---:|---:|---:|---|---|
| `PaperFile.ownerWorkspaceId` | 2 | 1 | 1 (composite FK valid) | 1 (`paperfile-p-orphan`, `AMBIGUOUS_OWNER_WORKSPACE`) | **BLOCKED_BY_UNRESOLVED_DATA** | Ownership of the unowned legacy object cannot be proven from the object path alone. |
| `PaperFileExtract.ownerWorkspaceId` | 2 | 1 | 1 | 1 (`extract-p-missing`) | **BLOCKED_BY_UNRESOLVED_DATA** | No file row exists to inherit an owner from for the NULL extraction. |
| `PaperChatMessage.workspaceId` | 2 | 1 | 1 (composite FK valid) | 1 (`chat-p-single`) | **BLOCKED_BY_UNRESOLVED_DATA** | Issue `entityId` does not even reference a concrete message row; no authoritative evidence. |
| `PaperAnalysis.workspaceId` | 2 | 1 | 1 | 1 (`analysis-p-missing`) | **BLOCKED_BY_UNRESOLVED_DATA** | Legacy NULL cannot be resolved from the paper alone. |
| `Workspace.createdById` | 5 | 0 | 5 | 0 | **INTENTIONALLY_NULLABLE / REQUIRES_PRODUCT_DECISION** | Approved `ON DELETE SET NULL` (D-01c). Never tighten without explicit authorization. |

All application creation paths were audited and do populate ownership (`pdf-snapshot.ts:130`, `files/route.ts:62`, `papers/route.ts:167,379`, `download/route.ts:58`, `paper-text.ts:96`, `chat/route.ts:49,147`, `daily-digest.ts:509,527`, `ingest/route.ts:163`, `migrate-legacy-files.ts:136`). That satisfies condition 3, but conditions 1 and 2 fail on both the staging dataset and (unverifiable) production, so **no NOT NULL migration was created**.

**MigrationIssue counts (staging, after rehearsal):** total 12, resolved 1 (cutover marker), unresolved 11, all 11 requiring operator action, all 4 ownership columns blocked by them. No issue record was deleted or resolved by assumption.

**Rehearsal defect found and fixed:** the cutover marker was written as `cutover-legacy-file-migration` but resolved as `cutover:legacy-file-migration`; it was therefore never resolved. `migrate-legacy-files.ts` now resolves the correct id, verified on staging (`resolvedAt IS NOT NULL` after the third run).

---

## 6. P1-T12 — issue-integrity amendment (constraint status unchanged)

P1-T12 added `MigrationIssue.firstReason`/`firstDetail`, `observationCount`, `lastObservedAt`, `resolutionReason` and the append-only `MigrationIssueEvent` history. It did **not** change any ownership column, any NULL row, or any `NOT NULL` decision.

**Constraint decisions from §5 still stand:**
- `PaperFile.ownerWorkspaceId`, `PaperFileExtract.ownerWorkspaceId`, `PaperChatMessage.workspaceId`, `PaperAnalysis.workspaceId` remain **BLOCKED_BY_UNRESOLVED_DATA** until an operator resolves every ownership issue with authoritative evidence.
- `Workspace.createdById` remains **INTENTIONALLY_NULLABLE / REQUIRES_PRODUCT_DECISION**.

**Why the new S3 migration does not unblock the Contract step:** a successfully migrated S3 object proves *bytes* and *destination privacy*, not *ownership*. Papers with zero active `WorkspacePaper` owners remain `AMBIGUOUS_LEGACY_OWNER`; no default workspace is created. The migration auto-closes only byte/destination failures after a fully verified re-run, never ownership ambiguity.

**Schema evidence:** the additive migration `20261124120000_migration_issue_integrity` was applied to a fresh disposable PostgreSQL 16 database (30 migrations total), `prisma migrate status` reports up to date, and `prisma migrate diff` against the datamodel is empty. A pre-existing `MigrationIssue` row was backfilled with `firstReason`/`firstDetail` and an `OBSERVED` event on a separate disposable database. No production database was touched.

---

## 7. P1-T13 final decision matrix (no schema change)

Evidence source: a clone of the preserved `paper_viewer_p1_t11` rehearsal database (`paper_viewer_p1_t13_audit`) with all 32 migrations applied. It contains synthetic rows only; no production database was read.

| Column | Total | NULL | Non-NULL / dangling | Unresolved issue dependency | All creation paths populate it? | Final status |
|---|---:|---:|---:|---|---|---|
| `PaperFile.ownerWorkspaceId` | 2 | 1 | 0 dangling composite FKs | `paperfile-p-orphan` (`AMBIGUOUS_OWNER_WORKSPACE`) | Yes — upload, arXiv download, snapshot, migration | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperFileExtract.ownerWorkspaceId` | 2 | 1 | 0 rows with a non-NULL owner and no matching `(workspaceId,paperId)` link | `extract-p-missing` (`AMBIGUOUS_OWNER_WORKSPACE`) | Yes — `getPaperText()` always writes `(ownerWorkspaceId,paperId)` | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperChatMessage.workspaceId` | 2 | 1 | 0 composite-FK violations | `chat-p-single` (`AMBIGUOUS_WORKSPACE`) | Yes — both user and assistant messages in the chat route | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperAnalysis.workspaceId` | 2 | 1 | 0 dangling workspace FKs | `analysis-p-missing` (`INVALID_OR_MISSING_WORKSPACE`) | Yes — save, ingest, daily-digest and regenerate paths | **BLOCKED_BY_UNRESOLVED_DATA** |
| `Workspace.createdById` | 5 | 0 in the rehearsal | 0 dangling | none (optional by contract) | Yes — `createWorkspaceForUser()` and the bootstrap path (fixed in P1-T13) set it; the seed and legacy installs may not | **INTENTIONALLY_NULLABLE** |

**Why the four ownership columns stay blocked.** The new S3/Blob migration proves bytes, destination content and destination privacy. It does **not** prove which workspace owns a legacy object. The rows above remain unresolved exactly because the object path, the paper id or the uploader does not authoritatively identify a live `WorkspacePaper` owner. Applying `NOT NULL` now would either fail the migration or force a guess, both of which the P1 contract forbids.

**Data required to tighten each column later:**

1. Every NULL `PaperFile.ownerWorkspaceId` row either gets a proven owner (verified `WorkspacePaper` association plus written operator justification) or the row and its object are quarantined and removed under the approved purge procedure.
2. Every `PaperFileExtract` NULL row is rebuilt from its now-owned `PaperFile` (the cache is disposable) or deleted.
3. Every `PaperChatMessage.workspaceId` NULL row is attributed from the conversation's paper link and its participants, or quarantined.
4. Every `PaperAnalysis.workspaceId` NULL row is attributed from the digest/library context that produced it, or regenerated in a workspace.

**Why this is not a blocker for P2.** The columns remain nullable; application code always writes them for new rows and always filters reads by them. The constraint tightening is a data-cleanup milestone, not a prerequisite for the topic hierarchy. `Workspace.createdById` keeps its approved `ON DELETE SET NULL` semantics and is not scheduled for tightening.

**Database-level append-only evidence (P1-T13):** on a disposable PostgreSQL database, `UPDATE`, `DELETE` and `TRUNCATE` against `MigrationIssueEvent` all fail with `MigrationIssueEvent is append-only`; the row count is unchanged. The cutover-marker repair migration reopened a falsely resolved marker when blocking issues remained, and completed a clean marker when none did.
