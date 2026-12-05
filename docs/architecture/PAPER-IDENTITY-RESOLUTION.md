# Paper Identity Resolution (F-01 / F-02)

> Status: implemented remediation for the F-01/F-02 audit findings.
> Scope: global `Paper` identity only. Workspace ownership of files, documents,
> extraction output, chunks, embeddings and citations is unchanged.

## 1. Model

- `Paper` is the global bibliographic identity. It is shared across Workspaces.
- `WorkspacePaper` is the Workspace-specific association.
- `PaperFile`, `WorkspacePaper.blobUrl`, `Document`, extraction output, chunks,
  embeddings and citations remain Workspace-owned. Resolving a global `Paper`
  never grants access to another Workspace's bytes or derived content.
- There is exactly one global identity model. No second `Paper` entity was added.

## 2. Canonical DOI rules

| Input | Canonical result |
| --- | --- |
| ` 10.1145/ABC  ` | `10.1145/abc` |
| `doi:10.1145/ABC` | `10.1145/abc` |
| `https://doi.org/10.1145/ABC` | `10.1145/abc` |
| `http://doi.org/10.1145/ABC` | `10.1145/abc` |
| `https://dx.doi.org/10.1145/ABC` | `10.1145/abc` |
| `https://doi.org/10.1000%2Fabc` | `10.1000/abc` |
| `not-a-doi`, `10.1/x`, `https://example.com/x` | `null` (absent identity) |
| `""`, whitespace, `null` | `null` |

- Surrounding whitespace is removed.
- The listed prefixes are stripped case-insensitively.
- A URL/percent-encoded form is decoded once; malformed escapes return `null`.
- ASCII case is folded to lowercase (DOIs are case-insensitive).
- The body must match `10.<4-9 digits>/<non-whitespace suffix>`. Arbitrary
  strings are never treated as DOIs.
- Meaningful suffix characters (`/`, `.`, `-`, `_`, `(`, `)`, `;`, `:` and other
  non-whitespace characters) are preserved.

## 3. Canonical arXiv rules

| Input | Canonical result |
| --- | --- |
| `arXiv:2307.08691v2` | `2307.08691` |
| `https://arxiv.org/abs/2307.08691` | `2307.08691` |
| `https://arxiv.org/pdf/2307.08691.pdf` | `2307.08691` |
| `HEP-TH/9901001v1` | `hep-th/9901001` |
| `math.GT/0309136` | `math.gt/0309136` |
| `1234.567`, `not-an-arxiv-id`, `https://example.com/abs/2307.08691` | `null` |
| `""`, whitespace, `null` | `null` |

- `arXiv:` prefixes and `arxiv.org/abs|pdf` URLs are stripped.
- A trailing `.pdf`, query string or fragment is removed.
- **Version suffix policy:** `vN` is publication version metadata, not part of
  the canonical identity. It is removed before lookup, locking and persistence.
  `Paper` has no version column, so the version is not stored today. If version
  history is needed later it must be a separate field, not part of the unique
  identity.
- ASCII case is folded to lowercase.
- Only modern (`YYMM.NNNN[N]`) and old-style (`archive[.SC]/NNNNNNN`) ids are
  accepted.

## 4. Authoritative service contract

Module: `apps/web/lib/paper-publication.ts`.

- `resolveOrCreatePaper({ db, identity, metadata })` — standalone global
  resolution for paths that only need the `Paper` row (daily digest, researcher
  sync, conference sync).
- `publishPaperOnce({ db, userId, workspaceId, identity, metadata, publish })` —
  Workspace-aware publication for the upload route. It returns
  `{ kind: "created", paperId, paperCreated, matchedBy, value }` or
  `{ kind: "duplicate", paperId }`.
- `withPaperForWorkspace({ db, workspaceId, userId?, identity, metadata,
  onWorkspaceDuplicate, onResolved })` — Workspace-aware resolution whose
  callback runs in the same transaction. Machine ingest uses
  `onWorkspaceDuplicate: "reuse"`; the callback creates/upserts the
  `WorkspacePaper`, catalog row, topics and analysis.
- Shared result types expose `paper`, `canonical`, `created`/`paperCreated`,
  `matchedBy`, `workspaceDuplicate` and `associationExists`, so callers never
  infer state from incidental fields.

`identity` fields (`title`, `doi`, `arxivId`, `source`, `sourceId`) are always
written from the canonical identity, not from raw caller data. Callers cannot
persist an uncanonicalized identifier through the service.

## 5. Locking strategy

- Every identity lock uses one namespace:
  `researchflow:paper-identity:v1`.
- Keys are deterministic:
  - `paper-doi:<canonical doi>`
  - `paper-arxiv:<canonical arxiv id>`
  - `paper-source:<source>:<sourceId>`
  - `paper-title:<workspaceId>:<normalized title>` (Workspace serialization only)
- Keys are deduplicated and lexicographically sorted before acquisition, so two
  writers touching the same identity set cannot take locks in opposite order.
- Locks are taken inside the database transaction with
  `pg_advisory_xact_lock(hashtext(namespace), hashtext(key))`.
- Duplicate lookup is repeated **after** lock acquisition. The route-level
  pre-check is only an optimization.
- The two-int lock form separates Paper identity from other subsystems. A
  `hashtext` collision inside the namespace can only serialize unrelated
  writers; it cannot create a duplicate, because the post-lock recheck still
  runs.
- Lock ordering was not changed in a way that introduces a new cycle: all
  identity locks go through the same sorted key helper.

## 6. Conflict behavior

- DOI and arXiv resolving to the same Paper: reuse that Paper. A missing
  identifier is backfilled (reconciled) under the lock.
- DOI and arXiv resolving to different Papers: throw
  `PaperIdentityConflictError` with code `PAPER_IDENTITY_CONFLICT`. The service
  never merges the two rows.
- A reused Paper that already claims a different non-null DOI/arXiv: same
  deterministic conflict error; the existing identifier is never overwritten.
- Two first-time imports racing on the same DOI or arXiv: the advisory lock
  serializes them; the second recheck returns the first Paper.
- A non-cooperating writer that wins the insert after the recheck: PostgreSQL
  aborts the failed transaction, so the service catches `P2002` and retries the
  whole transaction once. The retry takes the lock again, re-reads, and reuses
  the winner; if the race spans two rows it reports a conflict.
- Title-only imports: no global title lookup and no global title uniqueness.
  Workspace-scoped duplicate matching remains in `library-dedup.ts`.
- Incomplete metadata: missing identifiers are `null`; they are not replaced by
  a title-derived global identity.

## 7. Migrated creation paths

| Path | Function | Before | Now |
| --- | --- | --- | --- |
| `POST /api/papers` | `ingestPaperHandler` → `publishPaperOnce` | created Paper inside route callback | service creates/reuses Paper; callback creates only Workspace rows |
| `POST /api/papers/ingest` | `ingestApiHandler` → `withPaperForWorkspace` | direct `prisma.paper.create` + global title/arXiv lookup | service resolution under lock; Workspace duplicate reused |
| Daily digest | `upsertArxivPaper` → `resolveOrCreatePaper` | `prisma.paper.create` + P2002 fallback | service resolution |
| Researcher sync | `ensurePapers` → `resolveOrCreatePaper` | `createMany({ skipDuplicates: true })` | per-identity service resolution |
| Conference sync | `syncConferencePapers` → `resolveOrCreatePaper` | `createMany({ skipDuplicates: true })` | per-identity service resolution |
| Save to library | `POST /api/papers/[paperId]/save` | creates only `WorkspacePaper` | unchanged (does not create a Paper) |

`Paper.update` paths (conference backfill, researcher backfill, legacy storage
migration) update metadata on an existing Paper; they do not create identity and
are intentionally out of the creation-service path. They still use canonical
identifiers when writing arXiv fields.

## 8. Title-only limitation

Normalized title remains an **application-level, Workspace-scoped duplicate
hint**. It is not a global unique key. Titles can be duplicated, translated,
reformatted or shared by distinct publications. No database unique constraint was
added on normalized title. Title-only imports in different Workspaces may
legitimately create different global `Paper` rows, and the same Workspace still
deduplicates them through `WorkspacePaper` matching.

## 9. Historical data audit

Read-only audit performed against the disposable development database reachable
from `.env` (no writes, no migration):

```sql
SELECT count(*) AS total,
       count(*) FILTER (WHERE doi IS NOT NULL) AS with_doi,
       count(*) FILTER (WHERE "arxivId" IS NOT NULL) AS with_arxiv
FROM "Paper";

SELECT id, doi, "arxivId"
FROM "Paper"
WHERE (doi IS NOT NULL AND doi <> lower(trim(doi)))
   OR (doi IS NOT NULL AND (doi LIKE 'http%' OR doi LIKE 'doi:%'))
   OR ("arxivId" IS NOT NULL AND (
        "arxivId" <> lower(trim("arxivId"))
        OR "arxivId" LIKE 'arxiv:%'
        OR "arxivId" LIKE '%arxiv.org%'
   ));
```

Result: 3,189 Papers, 1,455 with DOI, 493 with arXiv; **0 non-canonical rows**.
No data migration is required for that database.

The database uniqueness indexes are still exact-string
(`Paper_doi_key`, `Paper_arxivId_key`). If another deployment contains legacy
non-canonical values, it needs a separately reviewed one-off normalization with
a collision report before the service can guarantee lookup reuse. This task did
not modify existing data or add a migration.

## 10. PaperAnalysis side effects

- Upload: the summary analysis is created only when `paperCreated === true` and
  the caller supplied a summary, matching the previous `createdPaper` behavior.
  A reused global Paper does not silently trigger analysis creation.
- Machine ingest: analysis creation remains part of the per-entry transaction
  and runs for both new and reused Papers, matching previous behavior.
- Save-to-library: post-response analysis still runs only when no analysis exists
  for the Workspace/Paper; unchanged.
- A failed analysis write rolls back the identity/association transaction. The
  advisory lock is transaction-scoped and is released on rollback. The storage
  object written before publication is retained (never deleted) as before.

## 11. Remaining exceptions and risks

- `Paper.update` is still used by conference/researcher backfill and legacy
  storage migration. Those are metadata updates, not creation paths.
- The service trusts existing rows whose legacy identifier spelling is
  non-canonical (for example `https://doi.org/...`) to be found only by the
  case-insensitive comparison it performs. A prefix-form row in another
  deployment would not be found until the documented normalization is run.
- Raw SQL inserts into `Paper` outside Prisma are not used by the application.
- The identity service does not enforce Workspace authorization; callers still
  apply their existing access checks. It never reads another Workspace's files,
  documents or derived content.
