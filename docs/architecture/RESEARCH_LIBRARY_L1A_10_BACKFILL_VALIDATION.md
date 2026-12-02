# Research Library — L1a-10 Production-like Backfill Validation

**Task:** L1a-10 only — migration verification, production-like backfill validation, rollback plan and release-gate plan.
**Status:** **PASS — POST-HOC VALIDATION executed during the L1a-11 audit and accepted by the Product Owner on 2026-12-02 (C-02).**
**Validation date:** 2026-12-02, 01:58–01:59 local (+03:30) = 2026-12-01T22:28–22:29Z
**Report creation date:** 2026-12-02 (approximately 02:06 local)
**L1a-11 audit date:** 2026-12-02
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458`
**Purpose:** This report closes the evidence gap discovered by L1a-11. Prior to this audit, no standalone L1a-10 report or production-like validation artifact existed in the working tree; L1a-09 explicitly stated that L1a-10 had not started. The validation below was executed on disposable databases by the L1a-11 audit and does not modify the repository or any shared database.

---

## 0. Provenance and classification

This is **POST-HOC VALIDATION**, not a retrospectively backdated L1a-10 completion.

| Item | Record |
|---|---|
| Original L1a-10 status before L1a-11 | Not started; no report or validation artifact existed |
| Validation execution | 2026-12-02, 01:58–01:59 local (+03:30); raw reports record `2026-12-01T22:28:34Z` through `2026-12-01T22:29:21Z` |
| L1a-10 report creation | 2026-12-02, after the validation (file timestamp approximately 02:06 local) |
| L1a-11 closure audit | 2026-12-02 (closure report created approximately 02:13 local; L1a-11R governance review later the same day) |
| Execution context | Disposable local PostgreSQL databases created by the L1a-11 audit |
| Snapshot database | `paper_viewer_l1a11_snapshot` (54 migrations, 49 tables after L1a) |
| Rollback database | `paper_viewer_l1a11_rollback` (clone of the snapshot; 46 tables after dropping L1a objects) |
| Shared/production databases touched | **None** |
| Raw artifacts | `/tmp/l1a10/dry.json`, `/tmp/l1a10/apply1.json`, `/tmp/l1a10/apply2.json` (local audit workspace, not committed) |

No historical completion date is claimed. The technical evidence is sufficient for the L1a-10 acceptance criteria; formal acceptance of its post-hoc provenance was granted by the Product Owner on 2026-12-02 (C-02). See L1a-11R §12.2 and L1a-11R.1 §13.

---

## 1. Scope and method

The L1a-10 acceptance criteria in `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §13.2 are:

- dry-run backfill on a production-like snapshot;
- row counts reconciled;
- rollback plan;
- feature-flag / release-boundary plan;
- rollback drops only additive objects and no data is lost.

Because no production snapshot was available to this repository, the audit built a **synthetic production-like snapshot** on a disposable PostgreSQL database. It deliberately includes volume, distribution and edge cases that a real library would contain:

| Dimension | Snapshot value |
|---|---|
| Workspaces | 5 (4 ACTIVE, 1 ARCHIVED) |
| Users | 45 (30 active members, 5 users with DISABLED membership, 5 users with no membership, 5 additional users) |
| WorkspaceMemberships | 35 (30 ACTIVE, 5 DISABLED) |
| Papers | 5,000 |
| WorkspacePapers | 5,000 (4,750 visible, 250 archived; four importer variants including NULL) |
| PaperFiles | 1,000 |
| Documents / DocumentVersions | 500 / 500 |
| Annotations | 200 |
| Comments | 200 |
| ReadingStateRecords | 200 |

Importer variants:

- active same-Workspace member → owned resource with name snapshot;
- user exists with DISABLED membership → unowned resource with former-member name snapshot;
- user exists with no membership → unowned resource with former-member name snapshot;
- `NULL` importer → unowned resource with `"Unassigned"` snapshot.

The snapshot is production-like in volume and shape, but it is **not a copy of production data**. That limitation is explicit and is also recorded in the L1a-11 report.

---

## 2. Pre-L1a migration state

A disposable database `paper_viewer_l1a11_snapshot` was created and the **49 migrations before L1a-01** were applied with `prisma migrate deploy` using a temporary migrations directory. The legacy dataset was then seeded.

Before applying L1a:

| Table | Rows |
|---|---:|
| `User` | 45 |
| `Workspace` | 5 |
| `WorkspaceMembership` | 35 |
| `Paper` | 5,000 |
| `WorkspacePaper` | 5,000 |
| `PaperFile` | 1,000 |
| `Document` | 500 |
| `DocumentVersion` | 500 |
| `Annotation` | 200 |
| `Comment` | 200 |
| `ReadingStateRecord` | 200 |
| `LibraryResource` | table absent |

The five L1a migrations were then applied with the real Prisma migration history:

1. `20261130150000_l1a01_library_resource_catalog`
2. `20261201120000_l1a02_library_resource_archive_consistency`
3. `20261201160000_l1a06_library_management_audit`
4. `20261201170000_l1a07_library_lifecycle_audit`
5. `20261201180000_l1a08_library_reference_audit`

Result: **all 54 migrations applied successfully**, `LibraryResource = 0`, and every legacy row count unchanged. The L1a migrations performed no implicit backfill.

---

## 3. Backfill dry run and apply

Command shape:

```bash
cd packages/db
DATABASE_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a11_snapshot" \
DIRECT_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a11_snapshot" \
corepack pnpm exec tsx scripts/backfill-library-resources.ts --batch-size=250
```

### 3.1 Dry run

| Field | Result |
|---|---:|
| `ok` | `true` |
| `applied` | `false` |
| `workspacePapers` | 5,000 |
| `resourcesBefore` | 0 |
| `resourcesAfter` | 0 |
| `created` | 0 |
| `missingBefore` | 5,000 |
| `missingAfter` | 5,000 |
| `stateMismatchesBefore` | 0 |
| `stateMismatchesAfter` | 0 |
| `conflicts` | `[]` |

Post-dry-run `LibraryResource` count remained **0**. The dry run made no writes.

### 3.2 Apply

Command added `--apply`. Result:

| Field | Result |
|---|---:|
| `ok` | `true` |
| `applied` | `true` |
| `workspacePapers` | 5,000 |
| `resourcesBefore` | 0 |
| `resourcesAfter` | 5,000 |
| `created` | 5,000 |
| `alreadyPresent` | 0 |
| `missingBefore` | 5,000 |
| `missingAfter` | 0 |
| `stateMismatchesBefore` | 0 |
| `stateMismatchesAfter` | 0 |
| `scanned` | 5,000 |
| `conflicts` | `[]` |

### 3.3 Idempotent rerun

A second `--apply` with batch size 200 returned:

| Field | Result |
|---|---:|
| `resourcesBefore` | 5,000 |
| `resourcesAfter` | 5,000 |
| `created` | **0** |
| `alreadyPresent` | 5,000 |
| `missingBefore` | 0 |
| `missingAfter` | 0 |
| `stateMismatchesAfter` | 0 |
| `conflicts` | `[]` |

No duplicate rows were created.

---

## 4. Count reconciliation

Post-backfill reconciliation:

| Check | Result |
|---|---:|
| `LibraryResource` rows | 5,000 |
| `WorkspacePaper` rows | 5,000 |
| WorkspacePapers without a resource | **0** |
| Duplicate `(workspaceId, paperId)` resource pairs | **0** |
| Non-`PAPER` resources | **0** |
| Non-`WORKSPACE` resources | **0** |
| `ACTIVE` / `ARCHIVED` resources | 4,750 / 250 |
| `ARCHIVED` resources with `archivedAt` set | 0 (historical timestamp unavailable) |
| `ACTIVE` resources with `archivedAt` set | 0 |
| Owned / unowned resources | 3,500 / 1,500 |
| `"Unassigned"` snapshots | 500 |
| Title mismatch against `Paper.title` | **0** |
| Description mismatch against `Paper.abstract` | **0** |
| Blank titles | **0** |
| Cross-tenant resource/WorkspacePaper mismatch | **0** |

The 250 archived resources intentionally have `archivedAt = NULL` because `WorkspacePaper` has no authoritative archive timestamp. This is the documented L1a-02 limitation; the migration permits it and live archive events still write a real timestamp.

The 1,500 unowned resources are the four intended importer variants; no ownership was inferred from `Paper.authors`, email, Workspace creator or role.

---

## 5. Data-preservation check

After backfill, all legacy content counts were unchanged:

| Table | Before | After |
|---|---:|---:|
| `Paper` | 5,000 | 5,000 |
| `WorkspacePaper` | 5,000 | 5,000 |
| `PaperFile` | 1,000 | 1,000 |
| `Document` | 500 | 500 |
| `DocumentVersion` | 500 | 500 |
| `Annotation` | 200 | 200 |
| `Comment` | 200 | 200 |
| `ReadingStateRecord` | 200 | 200 |

No content was copied, moved, deleted or rewritten. Only additive `LibraryResource` rows were created.

---

## 6. Rollback rehearsal

A disposable clone `paper_viewer_l1a11_rollback` was created from the post-backfill snapshot. The additive rollback was then executed:

```sql
DROP TABLE IF EXISTS "LibraryResourceTask";
DROP TABLE IF EXISTS "LibraryResourceProject";
DROP TABLE IF EXISTS "LibraryResource";
DROP FUNCTION IF EXISTS "library_resource_task_append_only"();
DROP FUNCTION IF EXISTS "library_resource_project_append_only"();
DROP TYPE IF EXISTS "LibraryResourceCategory";
DROP TYPE IF EXISTS "LibraryAccessScope";
DROP TYPE IF EXISTS "LibraryResourceState";
```

Result:

| Check | Result |
|---|---:|
| Remaining `LibraryResource*` tables | **0** |
| Remaining L1a enums | **0** |
| `User` rows | 45 |
| `Workspace` rows | 5 |
| `WorkspacePaper` rows | 5,000 |
| `Paper` rows | 5,000 |
| `PaperFile` rows | 1,000 |
| `Document` rows | 500 |
| `DocumentVersion` rows | 500 |
| `Annotation` rows | 200 |
| `Comment` rows | 200 |
| `ReadingStateRecord` rows | 200 |

Legacy counts are identical to the pre-L1a snapshot. No legacy data loss occurred. A real production rollback must additionally:

1. disable the Library read/write surfaces in the deployed application (code rollback or release boundary);
2. drop the three reference/resource tables and their trigger functions;
3. drop the three enums;
4. remove the five L1a migration records from `_prisma_migrations` using the environment's approved `prisma migrate resolve` procedure;
5. revert the Prisma schema/client to the prior release.

Access composition is application code, not a database object; it is reverted by deploying the prior application release. The rollback does not require restoring Paper/Document/WorkspacePaper data.

---

## 7. Release-gate / feature-flag plan

The current L1a release uses a **code-level release boundary**, which the L0 gate permits as an alternative to a runtime feature flag:

| Gate | Current value | Effect |
|---|---|---|
| `LIBRARY_RELEASE_SCOPES` (`library-catalog.ts`) | `["WORKSPACE"]` | Catalog/list/detail exclude PRIVATE and TASK. |
| `ENABLED_LIBRARY_SCOPES` (`library-resource-management.ts`) | `["WORKSPACE"]` | No scope transition to PRIVATE/TASK can be persisted. |
| `scopeTransitionEnabled` | `false` | Management UI/API cannot expose an enabled transition. |
| `canMutatePaperForUser` | requires `accessScope === "WORKSPACE"` | Content mutations are WORKSPACE-only. |
| Background verifier/guard | requires ACTIVE `WORKSPACE` resource | Execution-time work is hard-gated to WORKSPACE. |
| Resolver `TASK_PARTICIPANTS` branch | always `404` | L1b remains fail-closed. |

No data path can create a PRIVATE or TASK resource in this release. A PRIVATE/TASK row present through legacy or direct database manipulation is denied to non-owners and excluded from the catalog. Enabling either scope requires a separately reviewed and tested code change; there is no runtime toggle that an operator can accidentally enable.

**L1b recommendation:** replace the duplicated constants with one shared enabled-scope policy and add an explicit activation gate before enabling `TASK_PARTICIPANTS`. See the L1a-11 report.

---

## 8. Limitations

1. **Synthetic, not actual production data.** Volume and shape are production-like; specific production anomalies are not covered.
2. **No real S3/Blob byte retrieval.** This validation covers database/migration/backfill behavior only.
3. **Historical archive timestamp absent.** Backfilled archived resources have `archivedAt = NULL` by design.
4. **No live API traffic during backfill.** The snapshot was validated offline; production rollout should still run the dry run first against the actual snapshot.
5. **No down migration file.** Rollback is a reviewed manual operation, as documented in L1a-01/L1a-02.

---

## 9. Verdict

**L1a-10 technical acceptance: PASS (POST-HOC VALIDATION).** The production-like snapshot reconciled to zero missing and zero duplicate resources, the backfill was idempotent, all legacy content was preserved, and the additive rollback removed only L1a objects with no legacy data loss. The release boundary keeps PRIVATE and TASK_PARTICIPANTS unavailable.

This evidence was produced by the L1a-11 closure audit because no L1a-10 report existed. The repository was not modified by this validation except for this report, the L1a-11 closure report, and the related status notes. The Product Owner accepted the POST-HOC VALIDATION on 2026-12-02 (C-02); the synthetic dataset limitation and actual execution dates remain preserved above.
