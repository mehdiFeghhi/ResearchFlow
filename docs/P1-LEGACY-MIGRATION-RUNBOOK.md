# P1-D06c / P1-T10-C — Legacy Private-Storage Migration: Operator Runbook

**Status:** HARDENED IN CODE; PRODUCTION MIGRATION NOT EXECUTED (no production credentials were available to validation). **Legacy migration is NOT COMPLETE** until the object-level verification in §5 has been performed by an operator.

This is the operator hand-off required by P0-product-decisions §3.3.4 / §12. It is precise about what the migration script does, what it cannot do, and the evidence required before multi-workspace operation may be enabled.

---

## 0. Non-negotiable safety rules

1. Never run the migration against Production from a developer workstation. Run it on the production host/network only, with audited credentials, after a verified backup.
2. The script **writes** to storage and the database. It deletes a legacy Blob object **only** after every private copy has been verified; it clears `Paper.blobUrl`. It never deletes a `Paper`, `WorkspacePaper` or canonical row.
3. Treat every pre-migration public URL as compromised. A public URL cannot be un-exposed retroactively; it can only be revoked going forward.
4. Never delete the only verified copy. If a private destination cannot be verified, the legacy object is preserved and flagged.
5. Never guess ownership. No blanket default workspace is ever assigned.
6. Do not claim public access is disabled without an actual credential-free HTTP request (§5).
7. Do not enable multi-workspace operation while any `MigrationIssue` row is unresolved or any anonymous GET still succeeds.
8. **Single writer only.** `observeMigrationIssue()` is not a cross-process compare-and-swap. Run exactly one migration process at a time; the operator freezes writers for the cutover window anyway. Do not schedule overlapping retries.

---

## 1. What the script does (source of truth: the code)

`apps/web/scripts/migrate-legacy-files.ts`:

1. Writes a durable cutover marker `MigrationIssue[id="cutover-legacy-file-migration"]`. **P1-T12:** the marker is resolved only when the run has no ownership/byte/verification failures and no unresolved blocking issue; it then carries `reason=MIGRATION_COMPLETE` plus a `resolutionReason`, never `MIGRATION_IN_PROGRESS`.
2. Enumerates `Paper.blobUrl != null` rows and Blob objects under legacy `papers/`.
3. Resolves ownership **only** from workspaces with an active, non-deleted `WorkspacePaper` row. Zero owners ⇒ `AMBIGUOUS_LEGACY_OWNER`; object preserved. Multiple owners ⇒ one private copy per workspace.
4. Reads bytes through `safeFetchUrl` (SSRF layer). Unreadable ⇒ `LEGACY_BYTES_UNAVAILABLE`; object preserved.
5. **P1-T12:** for legacy S3 keys under `papers/`, reads the source directly with the S3 SDK (`GetObject`), computes SHA-256, and writes one private copy per active owning workspace. A missing object is `LEGACY_SOURCE_MISSING`; a provider read failure is `LEGACY_SOURCE_UNREADABLE`; a key without a `Paper` row is `LEGACY_PAPER_MISSING`. The source is never deleted in this step.
6. Writes private bytes via `storePrivatePdf` (S3 private key `workspaces/<ws>/papers/<paper>/files/<sha>.pdf`, or Blob `access:"private"` at `workspaces/<ws>/papers/<paper>/<sha>.pdf`).
7. **P1-T10-C / P1-T12:** after each write, `verifyStoredPdfPrivacy()` checks access control (S3 `HeadObject` + ACL grant scan; Blob authenticated read-back + credential-free GET) and `verifyStoredPdfIntegrity()` proves byte count + SHA-256. An indeterminate answer is a blocker, never a pass. Database references are written **only after** both checks pass.
8. Points metadata at the private object, clears `Paper.blobUrl`, and drops **all** `PaperFileExtract` rows for the paper — only when every required private copy verified.
9. Revokes a legacy **Blob** object only if every private copy verified and the URL is a genuine Vercel Blob URL. A legacy **S3** key is deleted only when `P1_S3_INVALIDATE_LEGACY=true` **and** every owning workspace has a re-verified private copy; otherwise it is flagged `LEGACY_PUBLIC_KEY` and preserved. Source deletion is never implied by migration completion.
10. Per-paper/per-object failures are isolated (`MIGRATION_FAILED`, `LEGACY_OBJECT_PRESERVED`) so one bad object cannot abort the run; re-running is the retry mechanism.
11. Exits non-zero if any ambiguity, unverified destination, anonymous access, or preserved public legacy source remains.

**Idempotency:** cleared `Paper.blobUrl` rows are skipped; keys are content-addressed; `paperFile.upsert` is keyed on `objectKey`; Blob writes overwrite the same private path. Re-running is safe.

---

## 2. Preflight (all environments)

```bash
# 0. Confirm no cutover is already active and no unexplained unresolved issues
psql "$DATABASE_URL" -c 'SELECT * FROM "MigrationIssue" WHERE "resolvedAt" IS NULL;'

# 1. Inventory BEFORE any change
#    Blob: save pathname/url/size/uploadedAt for prefix "papers/"
#    S3:   aws s3api list-objects-v2 --bucket "$S3_BUCKET" --prefix papers/  > legacy-s3.json
#          aws s3api list-objects-v2 --bucket "$S3_BUCKET" --prefix workspaces/ > private-s3.json

# 2. Verify backup exists and is restorable (do not proceed otherwise)

# 3. Freeze writers for the cutover window

# 4. Disable snapshot pruning (mandatory — both jobs enumerate "papers/")
export P1_LEGACY_MIGRATION_CUTOVER=true
#    also disable the cron route /api/cron/pdf-snapshots at the scheduler
#    (route-level env var alone is insufficient if the route runs in another process)

# 5. Deliberately DO NOT enable S3 invalidation on the first pass
export P1_S3_INVALIDATE_LEGACY=false
```

**Bucket policy — required before enabling multi-workspace (S3/MinIO):**
```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "DenyAnonymousGetObject",
    "Effect": "Deny",
    "Principal": "*",
    "Action": ["s3:GetObject"],
    "Resource": "arn:aws:s3:::<bucket>/*",
    "Condition": { "StringEquals": { "aws:PrincipalType": "Anonymous" } }
  }]
}
```
Also confirm no bucket ACL and no per-object public ACL grant. **Blob:** confirm the store has no public-read configuration; all new objects are written `access:"private"`.

---

## 3. Execution

```bash
cd apps/web
export DATABASE_URL=... DIRECT_URL=...
# The shared env schema validates these even though the migration does not use
# them. Supply the deployment's real values (or an audited migration-only
# value); do not weaken the schema.
export AUTH_SECRET=... INGEST_API_KEY=...
export BLOB_READ_WRITE_TOKEN=...   # if Blob is used
export S3_ENDPOINT=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=...  # if S3 is used
export P1_LEGACY_MIGRATION_CUTOVER=true   # mandatory; the CLI refuses to run without it
# Run from the repository root (or keep this relative path from apps/web).
pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/migrate-legacy-files.ts | tee legacy-migration-report.json
```

Inspect `legacy-migration-report.json` and every `MigrationIssue` row before a second pass. Only after the first pass is verified and all ownership resolved, optionally run the verified S3 cleanup:

```bash
export P1_S3_INVALIDATE_LEGACY=true
pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/migrate-legacy-files.ts
```

---

## 4. Safe staging validation (no production credentials)

Use a freshly created dedicated database and staging-only storage credentials:

```bash
createdb -h 127.0.0.1 -p 5432 -U <user> paper_viewer_p1_validation
cd packages/db
export DATABASE_URL="postgresql://<user>@127.0.0.1:5432/paper_viewer_p1_validation"
export DIRECT_URL="$DATABASE_URL"
npx prisma validate --schema prisma/schema.prisma
npx prisma migrate deploy --schema prisma/schema.prisma
npx prisma migrate status --schema prisma/schema.prisma
npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url "$DIRECT_URL" --script   # expect empty diff
```

Seed two active workspaces sharing one canonical paper, a legacy `Paper.blobUrl`, one `PaperFileExtract` per workspace, and one deliberately unownable object. Run the script with staging credentials and assert: unownable rows are flagged; nothing is deleted while `P1_S3_INVALIDATE_LEGACY=false`; a second run is a no-op; anonymous GET to every legacy URL fails after verified migration; `P1_LEGACY_MIGRATION_CUTOVER=true` makes `pruneSnapshots()` a no-op. Then delete the staging database.

---

## 5. Verification (mandatory, per object)

```sql
SELECT count(*) FROM "MigrationIssue" WHERE "resolvedAt" IS NULL;          -- expect 0
SELECT count(*) FROM "PaperFile"
 WHERE "ownerWorkspaceId" IS NULL OR "objectKey" NOT LIKE 'workspaces/%';  -- expect 0
SELECT count(*) FROM "Paper" WHERE "blobUrl" IS NOT NULL AND "blobUrl" <> ''; -- expect 0
SELECT count(*) FROM "WorkspacePaper"
 WHERE "blobUrl" IS NOT NULL AND "blobUrl" ~ '^https?://';                 -- expect 0
```

For **every** migrated object, not a sample:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' '<legacy-url>'   # expect 403/404, never 200
curl -sS -o /dev/null -w '%{http_code}\n' '<private-url>'  # expect 403/404 without Authorization
```

With two workspaces holding the same canonical paper (P0 §3.3.4 step 5): each authenticated `/api/papers/<paperId>/file` serves only its own workspace's bytes; a bare `paperId` lookup cannot reach the other workspace; extracted text and snapshots are workspace-scoped; anonymous access to every migrated object fails. **Any disagreement ⇒ stop; do not enable multi-workspace.**

---

## 6. Recovery / resumption

Because per-paper failures are isolated and the script is idempotent, recovery is:

1. Read the `MigrationIssue` rows (`MIGRATION_FAILED`, `PRIVATE_DESTINATION_UNVERIFIED`, `LEGACY_OBJECT_PRESERVED`, `LEGACY_BYTES_UNAVAILABLE`, `AMBIGUOUS_LEGACY_OWNER`).
2. Fix the underlying cause (restore bytes from backup, create the verified `WorkspacePaper` association, correct store ACLs).
3. Re-run the script with the same environment. Already-migrated papers are skipped; only unresolved ones are retried.
4. Repeat §5. Never mark an issue resolved without fixing the cause.

---

## 7. Rollback limitations

- Restore from the pre-cutover **database backup and storage object inventory**. Restoring only the database leaves metadata pointing at objects that were revoked; restoring only storage restores public exposure.
- Every pre-migration public URL is compromised. Restoring a pre-migration snapshot re-enables public access and is **prohibited** after cutover.
- If a legacy object was deleted, the only safe rollback is restoring it from the storage-side backup taken in §0.

---

## 8. Remaining operator-only responsibilities

- Bucket/store policy denial of anonymous access cannot be changed through the object API; §2 policy must be applied and re-verified.
- CDN and browser caches of pre-existing public responses must be invalidated separately; new file responses are `Cache-Control: private, no-store`.
- Outstanding invitations to archived/deleted workspaces should be revoked (invitation acceptance does not re-check workspace state).
- Automatic purge is intentionally absent (D-08b/c). Do not enable any `Activity`/`AuditEvent` cleanup job.

---

## 9. MigrationIssue resolution (never guess ownership)

**P1-T12 integrity fields.** Every issue now has `firstReason`/`firstDetail` (immutable), `reason`/`detail` (current), `observationCount`, `lastObservedAt`, `resolutionReason`, and an append-only `MigrationIssueEvent` history (`OBSERVED` / `REOPENED` / `RESOLVED`). A later, less specific observation never erases the original diagnosis. The script auto-closes only byte/destination failures (`LEGACY_BYTES_UNAVAILABLE`, `LEGACY_SOURCE_MISSING`, `LEGACY_SOURCE_UNREADABLE`, `PRIVATE_DESTINATION_UNVERIFIED`, `PRIVATE_DESTINATION_CHECKSUM_MISMATCH`, `LEGACY_OBJECT_PRESERVED`, `MIGRATION_FAILED`) after a run has positively re-verified every required destination. It never auto-closes ownership ambiguity or `LEGACY_PUBLIC_KEY`.

1. `SELECT * FROM "MigrationIssue" WHERE "resolvedAt" IS NULL;`
2. Inspect `firstReason`, `reason`, and the `MigrationIssueEvent` history — do not act on `reason` alone.
3. Determine ownership from **proven** evidence only: S3 key prefix + verified `WorkspacePaper`, uploader's deterministic default + library association, or explicit operator assignment with written justification.
4. `AMBIGUOUS_LEGACY_OWNER`: do not pick one. Create the missing verified association and re-run, or quarantine and escalate.
5. `LEGACY_BYTES_UNAVAILABLE` / `LEGACY_SOURCE_MISSING` / `LEGACY_SOURCE_UNREADABLE`: recover bytes from backup or restore the source, re-run.
6. `ORPHAN_PRIVATE_OBJECT` / `UNRECOGNIZED_PRIVATE_KEY` / `LEGACY_PUBLIC_KEY`: verify against the inventory; delete/re-key only with operator sign-off.
7. Close only after remediation and with a written reason:
   ```sql
   UPDATE "MigrationIssue"
   SET "resolvedAt" = now(), "resolutionReason" = '<evidence>'
   WHERE id = '<id>';
   ```
   Prefer the application helper so a `RESOLVED` event is appended. Then re-run and repeat §5.
8. If ownership cannot be established, leave the row unresolved, leave the object quarantined, and report the blocker.

Ownership assignment is fact-finding, not a product decision; genuinely unprovable cases must be escalated to the Product Owner.

---

## 10. P1-T11 staging rehearsal evidence (synthetic data only)

> **Historical note (P1-T12):** the S3 byte-migration gap described in this section was closed in P1-T12. The source is now read through the S3 SDK and copied per owning workspace; see §11. The T11 evidence below is retained unchanged for provenance.

**Environment identity:** disposable local PostgreSQL 16 on `127.0.0.1:5432`, data directory under the operator's home directory, database `paper_viewer_p1_t11` created for this rehearsal, 29 migrations applied. No storage provider credentials were configured (no `BLOB_READ_WRITE_TOKEN`, no `S3_*`); no production resource was accessed.

**Important contradiction found before destructive work:** the script has **no code path that copies bytes out of a legacy S3 `papers/` object into a private workspace-owned key**. S3 legacy keys are only inventoried/flagged (and optionally deleted under `P1_S3_INVALIDATE_LEGACY=true` when a private copy already exists). Byte migration is implemented only for legacy **Blob** URLs. Therefore S3 invalidation was deliberately left disabled, and no legacy S3 object was deleted.

**Representative synthetic dataset:** 8 papers, 5 workspaces (3 ACTIVE, 1 ARCHIVED, 1 soft-deleted), 8 `WorkspacePaper` links, 6 legacy `Paper.blobUrl` values, 2 `PaperFile` rows (1 private workspace-prefixed, 1 unowned legacy), 2 `PaperFileExtract`, 2 `PaperAnalysis`, 2 `PaperChatMessage`, 6 seed `MigrationIssue` rows.

**First run** (`P1_LEGACY_MIGRATION_CUTOVER=true`, `P1_S3_INVALIDATE_LEGACY=false`, no storage credentials):
`{"papersScanned":6,"objectsMigrated":0,"objectsRevoked":0,"ambiguous":6,"anonymousStillSucceeds":0}`, exit 1.
All 6 legacy URLs remained; the single verified private copy was untouched; no extraction cache was deleted; 5 `LEGACY_BYTES_UNAVAILABLE` and 1 `AMBIGUOUS_LEGACY_OWNER` issues were recorded. This is the **safe failure mode**: with no reachable storage provider, nothing was revoked.

**Second run (idempotency):** byte-identical report, issue count still 12, legacy URLs still 6, private copies still 1. No unresolved issue was silently resolved and no object was deleted prematurely.

**Defect found and fixed:** the durable cutover marker was written as `cutover-legacy-file-migration` but resolved with a colon-separated id; it was never resolved. The id derivation is now consistent; a third run confirmed `resolvedAt IS NOT NULL`.

**Rehearsal limitation / `BLOCKED_OPERATOR_ACTION`:** no real Blob or S3 provider was available. `safeFetchUrl` correctly rejects local HTTP endpoints (SSRF protection), so legacy bytes could not be fetched from a local mock. Consequently SHA-256 round-trip verification, provider ACL inspection, provider-level bucket/store policy denial and credential-free GET against real object URLs were **not** executed. The code-level verification suite (`verifyStoredPdfPrivacy`, `anonymousReadSucceeds`) passed in unit tests, but that is **not** evidence of production storage privacy.

**Exact evidence required before production execution:**
1. A verified backup plus an object inventory of both `papers/` and `workspaces/` prefixes.
2. `P1_LEGACY_MIGRATION_CUTOVER=true` and the snapshot-pruner cron route disabled.
3. Per object: source SHA-256, destination SHA-256, byte count, workspace id, private ACL/access configuration, and a credential-free GET returning 403/404 (redirects to public objects count as public).
4. `P1_S3_INVALIDATE_LEGACY=true` only after (a) a private copy exists for every owning workspace and (b) each copy passes provider-level privacy verification. Note the S3 byte-migration gap above: objects without an existing private copy must never be invalidated.
5. `MigrationIssue` rows resolved only with authoritative evidence; zero unresolved rows before multi-workspace enablement.

---

## 11. P1-T12 — S3 byte migration and issue-integrity amendment

**Scope:** implementation + deterministic mock tests + disposable-database schema validation. **No production database, bucket, object or credential was accessed.** No production migration was run, and `P1_S3_INVALIDATE_LEGACY` was never enabled.

### 11.1 What is now code-supported

- **Legacy S3 bytes are migrated**, not merely flagged. `migrateS3LegacyObject()` lists `papers/`, resolves owners from active `WorkspacePaper` rows, reads the source with `GetObject`, hashes it, writes one workspace-scoped private copy per owner, and verifies each copy (byte count + SHA-256 + ACL/privacy).
- **Multiple owners** each receive a separate content-addressed copy under `workspaces/<workspaceId>/papers/<paperId>/files/<sha256>.pdf`. No owner is selected arbitrarily.
- **Idempotency** reuses an existing destination only after re-reading its bytes and re-checking its privacy. A key alone is never trusted.
- **Partial failure** preserves the source. If any required owner copy is missing, unverified, checksum-mismatched or indeterminate, the source is not deleted and the paper's extraction cache is not dropped.
- **Database references are written only after verification.** A failed destination leaves no `PaperFile`/`WorkspacePaper.blobUrl` pointing at unverified bytes.
- **Preserved sources stay findable.** When a public Blob object cannot be revoked (missing token) or the backend is unknown, the issue detail records the source location with credentials stripped (origin + path only); the object is not deleted through the wrong SDK.
- **Deletion is separately gated.** `P1_S3_INVALIDATE_LEGACY=true` deletes a legacy key only when every required destination has been re-verified. The default (`false`) preserves and flags the source as `LEGACY_PUBLIC_KEY`.
- **Issue integrity:** `firstReason`/`firstDetail` are immutable, `MigrationIssueEvent` records every distinct observation/reopen/resolution, and a less specific later failure cannot erase a more specific original diagnosis.
- **Cutover lifecycle:** `MIGRATION_IN_PROGRESS` → `MIGRATION_INCOMPLETE` (failure, unresolved) or `MIGRATION_COMPLETE` (success, resolved with a reason). A resolved marker is never left as `MIGRATION_IN_PROGRESS`.

### 11.2 Evidence classification

| Claim | Evidence |
|---|---|
| Code path exists and is type-checked | `apps/web/lib/legacy-migration.ts`, `apps/web/lib/migration-issue.ts`; `tsc --noEmit` passes |
| Single/multi owner, missing source, read failure, upload failure, checksum mismatch, privacy failure, indeterminate, existing valid/invalid copy, partial success, retry, ownership non-resolution, deletion gating, idempotency | **Mock-tested** in `apps/web/lib/legacy-migration.test.ts` (22 tests) with a deterministic fake Prisma and fake S3/Blob provider |
| Issue history, first/current reason, resolution, reopen, cutover transitions | **Mock-tested** in `apps/web/lib/migration-issue.test.ts` (19 tests) |
| Destination byte-length/SHA-256 verification, unreadable/missing objects | **Unit-tested** in `apps/web/lib/private-storage.test.ts` (7 new integrity cases; 18 tests total) |
| Additive schema migration + backfill of pre-existing issues | **Disposable-Postgres integration-tested**: 30 migrations applied; pre-existing `MigrationIssue` row received `firstReason` and an `OBSERVED` event; zero drift |
| CLI end-to-end on a fresh disposable database | **Integration-tested** with no provider credentials: empty run exits 0 with a resolved `MIGRATION_COMPLETE` marker; unreachable legacy URL exits 1, keeps `Paper.blobUrl`, creates no `PaperFile`, and leaves the marker unresolved after two runs |
| Workspace isolation unaffected by the new schema | **E2E-tested**: 11/11 Playwright isolation scenarios pass on a fresh disposable database |
| Real S3/MinIO ACLs, bucket policy, credential-free GET, provider checksum headers | **NOT tested — `BLOCKED_OPERATOR_ACTION`.** No provider was available. Mock tests do not prove real-provider privacy. |
| Production object inventory, backup/restore, cutover execution | **Operator-controlled and not performed** |

### 11.3 Remaining provider limitation

`verifyStoredPdfIntegrity()` reads the destination object back to compute SHA-256. This proves content for the configured S3-compatible provider, but it does **not** prove that the bucket policy denies anonymous access. Bucket policy and CDN cache invalidation remain operator actions (§2, §5). A definitive privacy failure or an indeterminate ACL answer is always a blocker.

### 11.4 Source-deletion prerequisites (unchanged, now enforced in the S3 path)

1. A verified backup and an object inventory of `papers/` and `workspaces/`.
2. `P1_LEGACY_MIGRATION_CUTOVER=true`; snapshot-pruner cron disabled.
3. Every active owning workspace has a destination whose byte count, SHA-256 and privacy were re-verified in the same run.
4. The run reports `ambiguous=0`, `anonymousStillSucceeds=0`, and `legacySourcesPreserved=0` (or the operator has separately revoked every preserved source).
5. Only then may `P1_S3_INVALIDATE_LEGACY=true` be set. The script deletes one key at a time and records `objectsRevoked`.

### 11.5 Recovery

Recovery is unchanged: fix the cause, re-run with the same environment, and repeat §5. Byte-level issues are auto-closed only after a fully verified re-run; ownership ambiguity and `LEGACY_PUBLIC_KEY` require operator evidence. Never resolve an issue merely because a retry did not reproduce it.

---

## 12. P1-T13 — final closure amendments

**Scope:** final P1 engineering review. No production database, bucket, store or credential was used. The only provider evidence is from a disposable, locally hosted S3-compatible service (§12.3); AWS S3 and Vercel Blob remain operator verification.

### 12.1 Integrity fixes

- **`MigrationIssueEvent` is append-only at the database level.** `UPDATE`, `DELETE` and `TRUNCATE` raise `integrity_constraint_violation`, mirroring `AuditEvent`. First observations, reopens and resolutions can no longer be rewritten by a future code path or a manual SQL session.
- **Concurrent observations cannot silently lose history.** `observeMigrationIssue()` and `resolveMigrationIssue()` use a transactional optimistic guard on the exact row state that was read. A concurrent writer causes a re-read and retry; a concurrent resolution cannot append a second `RESOLVED` event. The single-writer operational rule remains good practice, but correctness no longer depends on it.
- **Evidence-based auto-resolution now checks both the current and the immutable first reason.** An issue first observed as ownership ambiguity is never auto-closed merely because a later run reports a byte failure. Only an operator with authoritative ownership evidence can close it.
- **Repair of the pre-T12 cutover marker.** The `20261124140000_cutover_marker_repair` migration fixes a resolved-but-`MIGRATION_IN_PROGRESS` marker. It reopens the marker when blocking issues remain, otherwise records `MIGRATION_COMPLETE`, and appends a `REOPENED`/`RESOLVED` event. `firstReason` is never altered.
- **Preserved sources are not reported as private-storage leaks.** Anonymous-read verification now runs only after the script actually attempted to revoke a public Blob source. An S3 object deliberately preserved under `P1_S3_INVALIDATE_LEGACY=false` remains a `legacySourcesPreserved` blocker (CLI exit non-zero, multi-workspace enablement blocked) but does not falsely mark the private destinations as anonymously readable.
- **Every upload path is fail-closed.** `storePrivatePdf()` now verifies byte length + SHA-256 **and** privacy before returning; a definitive failure or an indeterminate answer deletes the just-written object best-effort and throws. Upload, arXiv download, snapshot and migration therefore share the "indeterminate is never a pass" guarantee.

### 12.2 Provider verification matrix

| Provider | Test environment | Byte integrity | Privacy | Anonymous denial | Result |
|---|---|---|---|---|---|
| MinIO / S3-compatible | Disposable local AIStor binary, sha256 verified; server started but refused all S3 operations without a license | NOT VERIFIED | NOT VERIFIED | NOT VERIFIED | `BLOCKED_OPERATOR_ACTION` |
| AWS S3 | No non-production AWS account/bucket available | — | — | — | `BLOCKED_OPERATOR_ACTION` |
| Vercel Blob | No disposable Blob store/token available | — | — | — | `BLOCKED_OPERATOR_ACTION` |

MinIO evidence does **not** establish AWS bucket-policy, IAM or Vercel Blob store behavior. In this environment the only available S3-compatible server reported `No valid license found, running in offline mode. All S3 operations are denied.` No credentials, bucket, object, ACL or anonymous read was exercised. All three providers remain explicit operator verification before production release.

### 12.3 Local S3-compatible evidence

A disposable MinIO AIStor server was started with synthetic credentials and a fresh data directory. The binary's SHA-256 matched the published checksum and `--version` reported `RELEASE.2026-09-19T17-05-25Z`; the health endpoint returned 200. The server then refused every S3 operation because no non-production license was available.

A verification harness was prepared but **did not produce evidence**: it creates a disposable bucket and synthetic rows, runs `runLegacyMigration()` with the real Prisma client and S3 SDK, and checks `GetObject`/`PutObject`/`HeadObject`, byte-length + SHA-256, workspace-scoped keys, authenticated read-back, anonymous denial under allow/deny policies, `GetObjectAcl`, idempotency and gated deletion. It must be executed by an operator with a licensed non-production S3-compatible service. Partial upload failure also remains covered only by the deterministic mocked-provider suite.

**Scope limit:** `verifyStoredPdfPrivacy()` proves the object ACL, not the bucket policy. An operator must still verify the bucket policy separately; a bucket that allows anonymous `GetObject` while the object ACL is private would not be caught by the migration. A store that does not implement `GetObjectAcl` is treated as indeterminate and uploads fail closed.

### 12.4 Production restrictions

Production migration and production release remain blocked until all of the following are executed by an operator with authoritative credentials:

1. Apply every migration, including the append-only and marker-repair migrations, to a verified backup of the production database.
2. Verify AWS S3 bucket policy, public-access block, object ACLs and anonymous denial in the production bucket (and Vercel Blob private configuration if used).
3. Run the migration with `P1_LEGACY_MIGRATION_CUTOVER=true`, `P1_S3_INVALIDATE_LEGACY=false`, and a complete object inventory.
4. Resolve every ownership ambiguity with written evidence; do not guess.
5. Only then consider `P1_S3_INVALIDATE_LEGACY=true`, followed by a final `ambiguous=0`, `anonymousStillSucceeds=0`, `legacySourcesPreserved=0` run.
