# P1 Closure Report — Workspace Foundation

**Phase:** P1 (Workspace Foundation)
**Closure task:** P1-T13 (final P1 engineering task)
**Date:** 2026-11-24
**Branch / HEAD at start and end:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Repository state:** all P1 work remains uncommitted; no Git history was changed.
**P1 exit status:** **P1 ENGINEERING COMPLETE — PROVIDER VERIFICATION PENDING** (see §12; production release is not authorized).

---

## 1. P1 objectives

P1 had to make a single-workspace application safe for multiple, mutually isolated workspaces while keeping the existing Paper Workspace product working. The approved scope (P0 `§0A`, decisions D-01/D-02/D-06/D-07/D-08/D-09 plus the P1 technical directions) required:

1. an authoritative server-side workspace context;
2. self-serve workspace creation, onboarding, switching and membership/invitations;
3. OWNER/ADMIN/MEMBER authorization with last-OWNER protection and ownership transfer;
4. tenant ownership on existing data, with deterministic backfill and no guessed ownership;
5. private, workspace-owned PDF storage with migration away from public legacy objects;
6. execution-time authorization for background workers, cron jobs and deferred callbacks;
7. an append-only security audit log;
8. test evidence for isolation, storage privacy, migration integrity and the constraint decision.

## 2. Delivered capabilities

- **Workspace context:** `getWorkspaceContext()` / `requireWorkspaceContext()` / `requireWritableWorkspaceContext()` in `apps/web/lib/workspace-context.ts`. Route workspace id is authoritative; the signed session default is only a hint and is re-verified on every call. Deleted workspaces are inaccessible; archived workspaces resolve read-only.
- **Workspace lifecycle:** create (`POST /api/workspaces`, onboarding), list, switch (`POST /api/workspaces/switch`), rename, archive/unarchive, soft delete with typed confirmation, restore. Archive/delete/rename/transfer are OWNER-only at the route.
- **Membership:** workspace-scoped invitations (`createInvitation`), acceptance for existing and new users, role changes, removal, ownership transfer, last-active-OWNER protection. Invitations are hashed, expiring, revocable and single-use.
- **Tenant scoping:** `WorkspacePaper` is the library anchor; `PaperFile`, `PaperFileExtract`, `PaperChatMessage`, `PaperAnalysis`, `Label`, `AuditEvent`, `BackgroundTask` and `Activity` carry workspace ownership. Composite FKs enforce paper/file/chat ownership at the database level.
- **Private storage:** `storePrivatePdf`, `readWorkspacePdf`, `readS3Pdf`, `readBlobPdf`, `deletePrivatePdf`, `verifyStoredPdfPrivacy`, `verifyStoredPdfIntegrity`, plus the fail-closed guarantee described in §3.
- **Legacy migration:** `apps/web/lib/legacy-migration.ts` + thin CLI `apps/web/scripts/migrate-legacy-files.ts`; migrates legacy Blob objects, `Paper.blobUrl` values and legacy S3 `papers/` keys; one private copy per active owning workspace; source deletion separately gated.
- **Background execution:** mandatory worker workspace validator, SYSTEM/USER task policy registry, execution-time membership + resource re-checks, deferred-callback guard, cron bearer authentication and active-workspace filtering.
- **Audit:** append-only `AuditEvent` (route is OWNER-only, no update/delete API, database triggers block UPDATE/DELETE/TRUNCATE), snapshot attribution and content-free metadata denylist. Activity Feed remains a separate, non-immutable concept.
- **Diagnostics:** `MigrationIssue` + append-only `MigrationIssueEvent`, coherent cutover marker and evidence-based resolution.

## 3. Security and authorization guarantees

| Guarantee | Implementation evidence |
|---|---|
| A non-member cannot reach a workspace resource | Route id is the only workspace source; membership + status re-read every request; failure is `404`, never `403`. Unit tests + Playwright. |
| A client-supplied body/query workspace id cannot switch tenancy | Body/query ids are never read by the resolver; switch endpoint re-validates membership. |
| The signed session is not an authorization source | Session carries `defaultWorkspaceId` as a hint only; resolver re-reads the membership and workspace. |
| Archived workspace is read-only | `writable = status===ACTIVE && deletedAt===null`; workspace-scoped content mutations require `resolveApiWorkspace(..., { writable: true })` and return `403 WORKSPACE_ARCHIVED`; OWNER unarchive/soft-delete are the only lifecycle exceptions. |
| Deleted workspace is unusable | Resolver rejects `deletedAt != null`; switch rejects it; restore is the only context-bypassing route and only for an OWNER of that deleted workspace. |
| Last active OWNER cannot be demoted/removed | Transactional count inside `changeMemberRole`/`removeMember`; E2E covers both. |
| Worker cannot run without live authorization | `createWorker` throws without a validator; every task type is REQUIRED; execution re-checks workspace ACTIVE, creator membership and resource link. |
| Cron cannot run unauthenticated | `CRON_SECRET` absent ⇒ 404; wrong/missing bearer ⇒ 401; constant-time comparison; archived/deleted workspaces filtered before work. |
| Deferred writes re-check state | `canRunDeferredWorkspaceWrite()` before each `after()` write. |
| Private bytes never come from a legacy public URL | `assertPrivateReference` rejects http(s); `readWorkspacePdf` resolves only `PaperFile`/`WorkspacePaper.blobUrl` owned by the workspace; E2E asserts 404 for a legacy URL. |
| Unverified bytes are never persisted | `storePrivatePdf` verifies byte length + SHA-256 + privacy; definitive or indeterminate failure deletes the new object and throws. |
| Audit history cannot be rewritten | DB triggers block `UPDATE`/`DELETE`/`TRUNCATE` on `AuditEvent`; route is OWNER-only; no mutation API. |
| A lifecycle change cannot silently skip its audit row | rename/archive/unarchive/soft-delete/restore update the workspace and insert the audit event in one transaction. |
| Diagnostic history cannot be rewritten | DB triggers block `UPDATE`/`DELETE`/`TRUNCATE` on `MigrationIssueEvent`. |
| Ownership ambiguity is never auto-resolved | Auto-close requires both current and immutable first reason to be a byte/destination reason. |

## 4. Workspace isolation guarantees

- Every protected API resolves tenancy through the same context helper, or through a workspace-scoped query keyed by `(workspaceId, …)`.
- Reads of workspace-owned bytes always filter `PaperFile.ownerWorkspaceId = workspaceId`; a bare `paperId` lookup is never used for private bytes.
- `PaperFile(ownerWorkspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` and `PaperChatMessage(workspaceId, paperId) → WorkspacePaper(workspaceId, paperId)` are composite FKs, so a cross-workspace reference fails at the database level.
- Object keys are `workspaces/<workspaceId>/papers/<paperId>/files/<sha256>.pdf`; Blob references are `workspaces/<workspaceId>/papers/<paperId>/<sha256>.pdf`. Both are validated against the requesting workspace before bytes are read.
- Playwright covers: member of two workspaces, switching, non-member rejection, cross-workspace 404, private PDF access, archived read-only, last-OWNER, invitation scoping and audit authorization.

**Known P1 UX limitation (documented, not an authorization gap):** the main dashboard is session-default scoped and the workspace switcher lists only ACTIVE workspaces, so there is no archived-workspace read-only banner or library view in the P1 UI. Archived workspace metadata, member/invitation lists and audit history remain readable through the workspace-scoped APIs for an authorized member/admin/owner. Content writes are rejected with `403 WORKSPACE_ARCHIVED`; the two explicit lifecycle exceptions are OWNER unarchive and OWNER soft-delete of an archived workspace. Private PDF bytes for an archived workspace are not served by the legacy session-scoped PDF route because that workspace cannot be the session default; a read-only archived library/PDF surface is deferred to the next UI phase. Archiving never deletes data, and no content write path accepts an archived workspace.

## 5. Storage migration implementation

`runLegacyMigration()` performs, in order:

1. start/observe the durable cutover marker;
2. scan `Paper.blobUrl` values and Blob objects under `papers/`;
3. resolve owners **only** from active, non-deleted `WorkspacePaper` rows;
4. read legacy bytes (Blob via SSRF-validated `safeFetchUrl`, S3 via `GetObject`);
5. write one private copy per owner with a content-addressed, workspace-scoped key;
6. verify byte length + SHA-256 (`verifyStoredPdfIntegrity`) and privacy (`verifyStoredPdfPrivacy`);
7. persist `PaperFile` / `WorkspacePaper.blobUrl` only after both pass;
8. drop the stale extraction cache only when every required copy passed;
9. revoke a genuine Vercel Blob source only after verification; delete an S3 source only when `P1_S3_INVALIDATE_LEGACY=true` and every copy was re-verified;
10. preserve and flag otherwise (`LEGACY_PUBLIC_KEY`, `LEGACY_OBJECT_PRESERVED`, ownership ambiguity).

Idempotency: existing destinations are reused only after re-reading and re-verifying them. Retry is the recovery mechanism. The CLI refuses to run without `P1_LEGACY_MIGRATION_CUTOVER=true`.

## 6. MigrationIssue integrity

- `firstReason` / `firstDetail` are written once and never altered.
- `reason` / `detail` reflect the latest observation; a later, less specific failure cannot erase the original diagnosis.
- `observationCount` / `lastObservedAt` track repeated observations; identical repeats do not spam the event log.
- `MigrationIssueEvent` is append-only, now enforced by database triggers (`OBSERVED` / `REOPENED` / `RESOLVED`).
- A new observation on a resolved issue reopens it and clears the old resolution.
- Resolution requires a non-empty `resolutionReason`; repeated resolution is idempotent (no second `RESOLVED` event).
- Concurrent observe/resolve calls use a transactional optimistic guard; a conflict causes a re-read/retry, not a silent overwrite.
- Auto-resolution requires both the current and first reason to be byte/destination failures. Ownership ambiguity is operator-only.
- Cutover marker: `MIGRATION_IN_PROGRESS` → `MIGRATION_INCOMPLETE` (unresolved) or `MIGRATION_COMPLETE` (resolved with reason). A resolved marker is never left in progress; a later failure reopens it. The T13 repair migration corrects any pre-T12 marker from current evidence.

## 7. Database constraint status

Final statuses (full matrix in `P1-DATABASE-CONSTRAINT-STATUS.md` §7):

| Column | Status |
|---|---|
| `PaperFile.ownerWorkspaceId` | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperFileExtract.ownerWorkspaceId` | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperChatMessage.workspaceId` | **BLOCKED_BY_UNRESOLVED_DATA** |
| `PaperAnalysis.workspaceId` | **BLOCKED_BY_UNRESOLVED_DATA** |
| `Workspace.createdById` | **INTENTIONALLY_NULLABLE** |

The four ownership columns are nullable only because legacy NULL rows cannot be attributed without guessing. Every creation path populates them for new data, and every read filters by them. Tightening them is a data-cleanup milestone, not a P2 prerequisite. `Workspace.createdById` keeps its approved `ON DELETE SET NULL` semantics.

## 8. Actual validation evidence

**Repository checks**

```
pnpm -r lint
→ core, storage, db, web: all pass (tsc --noEmit)

pnpm -r test
→ web:   64 files / 665 tests passed
→ db:    4 files / 9 tests passed
→ core:  6 files / 30 tests passed
→ storage: 2 files / 2 tests passed

git diff --check
→ clean
```

**Prisma / disposable PostgreSQL 16**

```
prisma validate                    → schema is valid
fresh DB prisma migrate deploy     → 32 migrations applied
prisma migrate status              → database schema is up to date
prisma migrate diff --from-migrations … --to-schema-datamodel …
                                   → empty migration (zero drift)
```

**MigrationIssue backfill + repair (clone of the preserved T11 rehearsal DB)**

- 12 pre-existing issues received `firstReason`/`firstDetail`, `observationCount=1`, and one `OBSERVED` event each.
- The legacy cutover marker, resolved but still `MIGRATION_IN_PROGRESS`, was repaired to **unresolved `MIGRATION_INCOMPLETE`** with a `REOPENED` event because 10 blocking issues remained.
- A synthetic clean case (resolved marker, no blocking issues) was repaired to `MIGRATION_COMPLETE` with a `RESOLVED` event.
- `UPDATE`, `DELETE` and `TRUNCATE` on `MigrationIssueEvent` all failed with `MigrationIssueEvent is append-only`; the row count stayed `1`.
- The same check on `AuditEvent` failed with `AuditEvent is append-only` for `UPDATE`/`DELETE`/`TRUNCATE`; the row was preserved.

**CLI disposable-DB rehearsal**

- Without `P1_LEGACY_MIGRATION_CUTOVER=true`: exit 1, no run.
- Empty DB: exit 0; marker `MIGRATION_COMPLETE` with a resolution reason.
- Unreachable legacy URL, two runs: exit 1 both times; `Paper.blobUrl` preserved; `PaperFile` count 0; marker unresolved `MIGRATION_INCOMPLETE`; `paper-t13-p1` `firstReason` preserved and `observationCount=2`.

**Playwright**

```
workspace-isolation.spec.ts → 12/12 passed (34.5s)
```

**Provider**

See §9.

## 9. Provider verification matrix

| Provider | Test environment | Byte integrity | Privacy | Anonymous denial | Result |
|---|---|---|---|---|---|
| MinIO / S3-compatible | Disposable local AIStor binary (`RELEASE.2026-09-19`, sha256 verified) | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | `BLOCKED_OPERATOR_ACTION` |
| AWS S3 | No non-production account/bucket/credentials available | — | — | — | `BLOCKED_OPERATOR_ACTION` |
| Vercel Blob | No disposable Blob store/token available | — | — | — | `BLOCKED_OPERATOR_ACTION` |

**What was actually attempted.** A disposable local S3-compatible server was started with synthetic credentials and a fresh data directory. The binary's SHA-256 matched the published checksum, and the server reached `health=200`. The server then reported:

```
WARN: No valid license found, running in offline mode. All S3 operations are denied.
```

No non-production license was available, so no bucket, object, ACL or anonymous-read operation could be executed. **No MinIO/S3 provider evidence is claimed.** The prepared verification harness (`runLegacyMigration()` against real Prisma + real S3 SDK, bucket policy allow/deny, ACL read, byte/SHA read-back, idempotency, gated deletion) did not run successfully; it is not evidence.

**Interpretation.** MinIO is S3-compatible, not AWS S3. Even a successful MinIO run would not prove AWS IAM, bucket-policy or Vercel Blob store behavior. `verifyStoredPdfPrivacy()` checks the object ACL, not the bucket policy, so an operator must verify the bucket policy denies anonymous access (the runbook policy). A provider whose S3 implementation does not support `GetObjectAcl` is treated as **indeterminate** and therefore fail-closed, not private.

## 10. Remaining operator-controlled actions

1. Apply all 32 migrations to a verified backup of the production database (including append-only and marker repair).
2. Verify AWS S3 bucket policy, public-access block, object ACLs and anonymous denial in the production bucket; verify Vercel Blob private-store configuration and credential-free GET denial if Blob is used. A licensed non-production S3-compatible service (or an AWS test bucket) is required for the verification harness; the local AIStor server available here required a commercial license.
3. Take a complete object inventory of `papers/` and `workspaces/` and a verified restorable backup.
4. Freeze writers, disable the snapshot-pruner cron, set `P1_LEGACY_MIGRATION_CUTOVER=true`, keep `P1_S3_INVALIDATE_LEGACY=false`.
5. Run the migration; resolve every ownership ambiguity with written evidence; never guess.
6. Revoke preserved public sources and confirm `anonymousStillSucceeds=0`, `ambiguous=0`, `legacySourcesPreserved=0`.
7. Only then consider `P1_S3_INVALIDATE_LEGACY=true`, followed by a fresh inventory and a final verification run.
8. Decide the later data-cleanup milestone for the four nullable ownership columns and execute the per-column evidence plan in `P1-DATABASE-CONSTRAINT-STATUS.md` §7.
9. Production release remains blocked until §2–§6 above are complete.

## 11. Explicit production-release restrictions

- This report is **not** a production-readiness claim.
- No production database, bucket, store, object or credential was accessed.
- No production migration was executed and no production object was deleted.
- `P1_S3_INVALIDATE_LEGACY` was never enabled against real storage.
- Provider-specific privacy for MinIO/S3-compatible, AWS S3 and Vercel Blob is **unverified** (`BLOCKED_OPERATOR_ACTION`). The only provider service available in this environment refused all S3 operations without a commercial license.
- Mocked-provider tests prove code paths and fail-closed behavior; they do not prove a live provider's ACL, bucket policy or anonymous denial.
- The four ownership constraints remain nullable by evidence, not by preference.

## 12. P2 readiness assessment

P1 provides the substrate P2 needs:

- a single authoritative workspace resolver and a tested membership/role model;
- workspace-scoped `WorkspacePaper`/`PaperFile` with composite FKs;
- private storage and a migration pattern that never guesses ownership;
- an append-only audit/diagnostic trail;
- route + UI patterns for workspace-scoped CRUD and role checks;
- existing flat topics (`ResearchPreferences.topics`, `WorkspacePaper.tags`) that can be deterministically backfilled into a hierarchy without deleting data.

P2 can begin immediately. The only P1-adjacent prerequisite is **not** a code change: an operator must eventually run the documented production storage verification and data cleanup. That work does not block P2 feature development because P2 does not depend on tightening those nullable columns.

See `P2-knowledge-hierarchy-plan.md` for the staged plan.
