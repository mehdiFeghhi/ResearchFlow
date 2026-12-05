# PDF Storage Concurrency Remediation — B-3 and B-4

**Date:** 2026-12-04  
**Branch:** `feat/llm-api-key-encryption`  
**Baseline HEAD:** `c04eccd01e73af0bb7373f029dc62e6912795c57`

This note records the two remaining concurrency fixes from the PDF Storage and Research Library final audit. It does not change Library removal semantics, Observability, or MinIO/Docker configuration.

## B-3 — Duplicate Paper publication

**Root cause:** `findLibraryDuplicate()` ran before the publication transaction. Two first-time concurrent uploads could both read an empty library and then each publish a separate global `Paper` row. The existing database unique keys cover `(source, sourceId)`, `doi` and `arxivId`, but not normalized title, which is also part of the application's duplicate identity.

**Mechanism:** `apps/web/lib/paper-publication.ts` wraps duplicate detection and publication in one PostgreSQL transaction. Before the authoritative duplicate check it acquires sorted `pg_advisory_xact_lock` keys for the normalized title, DOI and arXiv id. The same database-level lock is used by every application process. Inside the lock it:

1. Re-runs the Library duplicate matcher.
2. Looks up an already-published global Paper by DOI/arXiv id.
3. Reuses that Paper in a different Workspace by creating only the Workspace-owned rows.
4. Otherwise creates the canonical Paper and all Workspace rows in the same transaction.

No schema migration was needed. `WorkspacePaper(workspaceId, paperId)` remains many-to-one with the global Paper, so the same Paper can be attached to multiple Workspaces. A request that loses the race returns the existing `{ ok: true, paperId, duplicate: true }` contract.

## B-4 — File object deletion race

**Root cause:** `POST /api/w/{workspaceId}/files` stored the new object, committed its metadata, then deleted the "previous" object. The object key is deterministic for `(workspaceId, paperId, sha256)`. Replacing a file with identical bytes therefore made "previous" and "new" the same key, so cleanup deleted the object the transaction had just published. A concurrent in-flight writer could also commit a reference to that key after the check.

**Mechanism:** The upload route no longer deletes a superseded object. It retains it as a possible orphan. It never deletes after storage success, metadata failure, or a concurrent/failed request.

`DELETE /api/w/{workspaceId}/files/{fileId}` follows the same conservative boundary. It removes `PaperFile` metadata and the Workspace/Paper extraction cache in one PostgreSQL transaction, then retains the physical object. A restrictive `DocumentVersion` reference aborts the transaction before any byte deletion. The route does not perform object deletion after commit because a concurrent upload can republish the same content-addressed key. `deletePaperFileMetadata()` returns the retained object key for a future reconciliation caller.

No storage abstraction or backend was changed. S3/MinIO and Vercel Blob keep their existing key/reference formats.

## Deferred reconciliation / garbage collection

A future reconciliation job should:

1. Enumerate objects under `workspaces/{workspaceId}/papers/` (S3 prefix listing / Blob listing).
2. Load the current `PaperFile.objectKey` and `WorkspacePaper.blobUrl` references for the Workspace.
3. Treat objects referenced by either source as live.
4. Apply a safety grace period longer than any upload/verification timeout before considering an unreferenced object.
5. Delete only objects that remain unreferenced in a second pass, and emit an audit/operations record.

This is intentionally deferred: immediate deletion cannot be made safe with a check-then-delete reference count alone. The same sweep also covers objects left orphaned by a storage-success/database-failure retry or by the losing side of a B-3 publication race.
