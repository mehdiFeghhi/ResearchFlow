# P4-T4-1 — Retrieval Substrate (Recovery)

**Status:** `IMPLEMENTED — PARTIAL`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** T4-1 recovery only. No T4-2 citation validation, T4-3 SSE citations, T4-4 Conversation migration, T4-5 UI, or Phase 5 citation/AI publishing was implemented. No schema change or migration was required.

> **Update 2026-11-30 — P2/T2-2:** the `Project` model, `WorkspacePaper.projectId`, filing/authorization APIs/UI and project-scoped retrieval now exist. `scope=project` no longer returns `501 PROJECT_SCOPE_UNAVAILABLE`; it resolves workspace-owned filings with the same ACL choke point. This report's project-missing statements are historical; the T4-1 verdict remains PARTIAL for the Phase 3 page-aware chunk/embedding and independent dense+lexical reasons. See `T2-2-IMPLEMENTATION-REPORT.md`.

---

## 1. Authoritative T4-1 acceptance criteria

`IMPLEMENTATION_PLAN.md` defines T4-1 as:

> retrieval (hybrid + scopes + ACL)

`DEVELOPMENT_ROADMAP.md` Phase 4 elaborates:

- hybrid retrieval (dense + lexical, fused with RRF);
- three scopes: **paper**, **project**, **workspace**;
- access control through active membership and allowed paper IDs;
- dependencies: **Phase 2** (Project/scope/tenancy) and **Phase 3** (page-aware `DocumentChunk` + persisted `Embedding`).

`AI_RAG_ARCHITECTURE.md` requires page-preserving chunks with `pageNumber`, `bbox`, `sectionPath` and character offsets for later citation resolution.

### Dependency findings

The repository does **not** contain the prerequisites the authoritative T4-1 assumes:

- no `Project` model (Phase 2 never landed);
- no `Document`, `DocumentVersion`, `DocumentChunk` or `Embedding` table (Phase 3 never landed);
- no persisted vectors or vector retrieval index (historical pgvector proposal; Qdrant is now the intended direction, `D-37`);
- no page-aware chunk metadata from the existing extraction cache;
- no `Citation` or `Conversation` model (T4-2/T4-4 prerequisites).

Therefore full T4-1 cannot be implemented without inventing Phase 2/3 product/database behavior. This task implements the maximum bounded recovery slice over existing infrastructure and explicitly reports the remaining blockers.

---

## 2. Implementation summary

Implemented a workspace-authorized retrieval substrate at:

- `apps/web/lib/retrieval.ts` — service and pure helpers;
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` — bounded API.

Capabilities:

- **Paper scope** — requires an accessible paper (saved `WorkspacePaper`, digest paper, or shared catalog paper), consistent with `canAccessPaper`.
- **Workspace scope** — bounded to visible `WorkspacePaper` rows in the authoritative Workspace.
- **Project scope** — explicitly returns `501 PROJECT_SCOPE_UNAVAILABLE` because no Project model exists.
- **Evidence** — reuses the existing workspace-scoped `PaperFileExtract` cache; no second PDF extraction pipeline and no on-demand PDF/network extraction.
- **Chunking** — deterministic chunks via the existing `chunkText` helper, with stable `chunkId`, `paperId`, `chunkIndex`, `charStart` and `charEnd`.
- **Lexical ranking** — deterministic term-frequency + exact-phrase scoring.
- **Dense ranking** — optional query-time external embedding call through the existing `resolveEmbeddingConfig`/`createEmbeddingClient` stack; the top lexical candidates are reranked and fused with RRF.
- **Degradation** — missing configuration, provider failure, malformed vectors or wrong vector counts fall back to lexical with an explicit `degraded` code.
- **Bounds** — max 25 workspace papers, 20 chunks/paper, 400 candidates, 24 dense candidates, top-k 10 by default and 50 maximum.
- **Empty behavior** — empty query and no-candidate results return deterministic empty pages without an embedding call.

### Deliberate deviations from the full Phase 4 architecture

1. **No persisted vector store.** Dense ranking embeds the query and a bounded candidate set at request time. This is a recovery bridge, not the approved persistent-vector design. **Post-report update (2026-11-30): the approved vector-store direction is Qdrant (`D-37`); the historical pgvector design (`D-27`) is superseded in direction. T3-5/T3-5a remain unimplemented and depend on D-38.**
2. **Dense is a reranker, not an independent candidate list.** The architecture describes independent dense and lexical lists fused by RRF; this implementation uses lexical recall followed by dense reranking of the top 24 lexical candidates.
3. **No page metadata.** `PaperFileExtract` stores flat text only, so results cannot carry page/bbox/section provenance yet. T4-2 citation resolution therefore remains blocked.
4. **No project scope.** Returning an empty result as if a project existed would be false; explicit `501` is used.

---

## 3. Architecture and data flow

Actual recovery flow:

```text
Paper / WorkspacePaper
  └── existing workspace-scoped PaperFileExtract cache
        └── deterministic chunking + stable source ids
              ├── lexical ranking
              └── optional external embedding rerank (existing client)
                    └── RRF fusion
                          └── bounded retrieval API result
```

Authoritative target (not yet available):

```text
Document ingestion → DocumentVersion → page-aware DocumentChunk
  → persisted Embedding metadata (workspace-scoped) + derived Qdrant index → hybrid dense/FTS retrieval (historical wording said pgvector; Qdrant is now the approved direction)
  → source resolution → Conversation/ConversationMessage → Citation
  → T4-2 citation validation → T4-3 SSE → Phase 5 citation attachment/publish
```

The recovery deliberately does not add the missing Phase 3 extraction/indexing pipeline or a second document-ingestion path.

---

## 4. Service and API contracts

`POST /api/w/[workspaceId]/retrieval`

```jsonc
{
  "scope": "paper" | "workspace" | "project",
  "scopeId": "paper-id",          // required for paper; absent for workspace
  "query": "search text",         // 1..2000 chars
  "limit": 10                     // 1..50, optional
}
```

Response:

```jsonc
{
  "scope": "paper",
  "scopeId": "paper-id",
  "query": "graph retrieval",
  "mode": "hybrid" | "lexical",
  "degraded": null | "embeddings-unavailable" | "embedding-failed",
  "limit": 10,
  "paperCount": 1,
  "chunkCount": 42,
  "items": [
    {
      "chunkId": "stable-hex-id",
      "paperId": "paper-id",
      "paperTitle": "Paper title",
      "chunkIndex": 3,
      "text": "chunk text",
      "score": 0.032,
      "charStart": 12000,
      "charEnd": 16000,
      "retrieval": "hybrid"
    }
  ]
}
```

Errors use stable codes: `WORKSPACE_NOT_FOUND`, `PAPER_NOT_FOUND`, `INVALID_INPUT`, `PROJECT_SCOPE_UNAVAILABLE`.

No UI was added; T4-1 has no frontend requirement.

---

## 5. Security and tenant isolation

- The route uses `resolveApiWorkspace`, so the route Workspace is authoritative and active membership is required.
- The service independently re-checks active membership (`status = ACTIVE`, workspace not deleted) so direct/worker callers cannot bypass it.
- Paper scope resolves the paper against saved `WorkspacePaper`, digest membership or shared catalog visibility; otherwise returns `404`.
- Workspace scope queries only visible `WorkspacePaper` rows for the authoritative Workspace.
- No cross-Workspace cached extraction is read: `PaperFileExtract.ownerWorkspaceId` is always set to the authoritative Workspace.
- Former/disabled members receive `404`; a regression test disables a membership and confirms retrieval is revoked.
- No hidden PERSONAL document concept exists in this path; annotations/reports/findings are not retrieved. Retrieval never widens D-02 content visibility.
- Missing/foreign paper ids return the same `404` shape (no cross-tenant existence oracle).
- External embedding failures never fall back to another tenant or to unrestricted data; they fall back to the already-authorized lexical result set.

---

## 6. Database and migration

**No database change and no migration.**

The recovery reuses:

- `WorkspacePaper`
- `Paper`
- `PaperFileExtract`
- `DailyDigest`
- `WorkspaceMembership`
- existing `EmbeddingConfig`

`prisma migrate status`: **46 migrations, database up to date**.
`prisma migrate diff`: **No difference detected**.
No applied migration was edited.

---

## 7. Tests and exact results

### T4-1 targeted

| Suite | Result |
|---|---|
| `apps/web/lib/retrieval.test.ts` | **4 passed** |
| `apps/web/lib/retrieval.db.test.ts` (real PostgreSQL) | **10 passed** |
| `apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts` | **4 passed** |

Coverage includes paper/workspace scope, digest access, cross-tenant/foreign/missing paper 404, disabled former membership, empty query, no cached extraction, deterministic source ids/offsets, limit bounds, external embedding failure fallback, malformed vector fallback, hybrid fusion and explicit project-scope 501.

### Full Vitest suite

Run with all P4/P5/T4-1 database gates pointed at `paper_viewer_p4t08_test`:

| Package | Result |
|---|---|
| `packages/core` | **14 files, 105 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 skipped** |
| `apps/web` | **114 files, 1019 passed; 3 files / 38 skipped** |
| **Total** | **1163 passed, 125 skipped, 0 failed** |

Skipped tests are pre-existing P1/P3 environment gates and are not counted as passing.

### Playwright

No T4-1 Playwright test was added because T4-1 has no UI. As a regression check, `tests/research-outputs.spec.ts` was re-executed: **4 passed, 0 failed, 0 skipped**. The full Playwright suite remains environment-limited as documented in `P5-CLOSURE-REPORT.md`.

---

## 8. Lint, build and checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **succeeded**, 50 static pages |
| `prisma migrate status` | **46 migrations, up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 9. Remaining T4-2/T4-3/T4-4 dependencies

| Task | Dependency / blocker |
|---|---|
| **T4-2** citation validation | Needs page-aware `DocumentChunk` (`pageNumber`, `bbox`, `sectionPath`, char offsets) and a `Citation` model. The recovery returns paper/chunk/char identifiers but no page/bbox. |
| **T4-3** SSE citations | Needs T4-2 verified citation objects and chat-stream integration. Not started. |
| **T4-4** Conversation migration | Needs `Conversation`/`ConversationMessage` models and migration/backfill from `PaperChatMessage`. Not started. |
| **T4-1 completion** | Needs Phase 2 `Project` model for project scope and Phase 3 persisted page-aware chunks/embeddings for the architecture-approved hybrid search. Alternatively, a product-owner decision could approve this reduced paper/workspace recovery scope. |

T4-1 itself remains **PARTIAL** because the authoritative three-scope/hybrid/page-aware definition is not fully met.

---

## 10. Phase 4 and Phase 5 status

- **Phase 4:** T4-1 recovery substrate implemented; T4-1 remains PARTIAL. T4-2–T4-5 remain unimplemented/blocked.
- **Phase 5:** remains PARTIAL. Citation attachment/resolution and AI-answer publishing are still blocked; the P5 closure verdict is unchanged.

No claim is made that Phase 4 or Phase 5 is closed.

---

## 11. Files changed

Created:

```text
apps/web/lib/retrieval.ts
apps/web/lib/retrieval.test.ts
apps/web/lib/retrieval.db.test.ts
apps/web/app/api/w/[workspaceId]/retrieval/route.ts
apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts
docs/architecture/P4-T4-1-IMPLEMENTATION-REPORT.md
```

Modified:

```text
apps/web/lib/paper-access.ts
docs/architecture/IMPLEMENTATION_PLAN.md
docs/architecture/DEVELOPMENT_ROADMAP.md
```

`paper-access.ts` now accepts an optional injected Prisma client so retrieval reuses the single paper-access predicate instead of duplicating saved/digest/shared authorization logic. Existing callers are unchanged.

No schema, migration, package, or UI file changed.

---

## 12. Git state

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
- Staged files: **none**
- All existing P3/P4/P5 work remains in the working tree.
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

---

## 13. Verdict

**PARTIAL.**

The bounded recovery retrieval substrate is implemented and verified for paper/workspace scopes with ACL, deterministic lexical retrieval, optional external-embedding rerank, fallback behavior, limits and source identifiers. The authoritative T4-1 definition is not fully met because the Phase 2 `Project` model and Phase 3 page-aware chunk/embedding persistence do not exist. Those gaps block T4-2 citation validation, T4-3 SSE citations, T4-4 Conversation migration, and the Phase 5 citation/AI-answer acceptance criteria.
