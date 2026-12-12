# M10 — External Source and Evidence Lifecycle

**Status:** design specification; no migration or implementation in M10-A
**Date:** 2026-12-13
**Milestone:** M10-A
**Canonical baseline:** `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22`
**Companion documents:** `M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md`, `M10-EXTERNAL-RESEARCH-INTEGRATION.md`, `M10-EXTERNAL-RESEARCH-SECURITY.md`

This document defines how an external web result becomes a ResearchFlow citation without weakening the M9-D evidence and citation guarantees. It is intentionally stricter than the current Perplexica behavior, where a search result can be placed in a prompt and cited by index.

---

## 1. The lifecycle in one diagram

```text
External Search Result
  (title, URL, snippet, engine, rank)
        |
        |  explicit model selection + server validation
        v
Retrieved Page
  (final URL, redirects, HTTP status, content type, fetchedAt)
        |
        |  bounded extraction + normalization
        v
Extracted Content
  (text, title, byline, publishedAt, language, extractor/version, content hash)
        |
        |  source identity + metadata + availability checks
        v
Verified Source
  (canonical URL, DOI/arXiv if paper-like, metadata, dedup decision, state=VERIFIED)
        |
        |  exact quote/passage with offsets + hash
        v
External Evidence Candidate
  (quote, char offsets, snapshot id, content hash)
        |
        |  server-side validation against the snapshot and workspace access
        v
ResearchFlow Evidence Handle
  (run-scoped handle, e.g. X1/E1; external evidence kind)
        |
        |  server-side citation resolution + revalidation
        v
Canonical Citation Snapshot
  (versioned JSON on ReadingReport/ResearchFinding; source/snapshot/hash/quote)
        |
        v
Research Artifact
  (DRAFT/published report or finding)
```

Each arrow is a state transition with an invariant. A failure at any arrow must leave the previous state intact and record a bounded error; it must never silently promote a lower-trust object to a higher-trust object.

---

## 2. Five distinct objects

The terminology is deliberate. The system must not collapse these into "a source".

### 2.1 Search result

A **search result** is a provider's assertion that a URL may be relevant. It contains:

- title;
- URL;
- snippet;
- engine/provider;
- rank/order;
- query that produced it;
- retrieval time;
- optional provider metadata (author, date, DOI, arXiv id) if the provider supplies it.

A search result is **not** a source, **not** evidence and **not** citable. It may be wrong, stale, malicious, an ad, a duplicate, a redirect, a paywall, a PDF, a login page or a search-engine error page.

### 2.2 Retrieved page

A **retrieved page** is the result of a server-side fetch of a validated URL. It contains:

- requested URL;
- final URL after redirects;
- redirect chain with status codes;
- HTTP status;
- content type and charset;
- fetch timestamp;
- response size;
- extracted title/byline/published date when available;
- raw content hash (optional, for audit) and normalized text hash.

A retrieved page is **not** verified. It may be a soft 404, a paywall, a cookie wall, a bot challenge, a different page than the search result, or hostile content.

### 2.3 Verified source

A **verified source** is a retrieved page whose identity and metadata have been checked:

- canonical URL normalized;
- final URL and redirects resolved;
- duplicate decision made;
- DOI/arXiv canonicalized when present;
- title/authors/date extracted or explicitly marked unknown;
- content type accepted;
- content hash recorded;
- availability state recorded;
- workspace ownership recorded.

"Verified" means **identity and retrieval are verified**, not that the claims on the page are true. A verified source can still contain misinformation.

### 2.4 Validated evidence item

A **validated evidence item** is a specific passage in a specific snapshot that:

- was extracted from the snapshot;
- has exact character offsets or a normalized quote;
- matches the snapshot content hash;
- is accessible to the workspace/user at validation time;
- is stored as a canonical evidence unit (the external analog of a document chunk);
- is linked to a run-scoped evidence handle.

A validated evidence item is the **only** external object that can support an `EVIDENCE` claim.

### 2.5 Citation attached to a research claim

A **citation** is a durable pointer from a report/finding claim to a validated evidence item. It stores the source identity, snapshot identity, content hash, quote/excerpt, offsets and retrieval timestamp. A citation is stable even if the live page changes or disappears; the snapshot remains the cited object.

A citation is **not** a URL. A URL is an address; a citation is evidence of what was read.

---

## 3. State machine

### 3.1 States

```text
CANDIDATE
  -> FETCHING
  -> FETCHED
  -> EXTRACTED
  -> VERIFIED
  -> EVIDENCE_READY
  -> CITED
```

Failure/terminal states:

```text
BLOCKED          (URL policy: private IP, bad scheme, credentials, redirect abuse)
UNAVAILABLE      (DNS/connection/HTTP failure; retryable)
REJECTED         (content type/size/quality/policy rejection)
STALE            (content hash changed; old snapshot remains valid for old citations)
DELETED          (workspace/user deletion policy; citations become unavailable)
```

### 3.2 Transitions and invariants

| From | To | Trigger | Invariant |
|---|---|---|---|
| — | `CANDIDATE` | `research.external_search` returns a result | Candidate belongs to one run and one workspace; no canonical source row is required yet |
| `CANDIDATE` | `FETCHING` | `research.external_fetch` accepts a candidate | Candidate id belongs to this run; URL is validated before any network call |
| `CANDIDATE`/`FETCHING` | `BLOCKED` | URL policy rejects | No bytes fetched; audit records the reason; no source row |
| `FETCHING` | `FETCHED` | HTTP response accepted | Final URL, redirect chain, status, content type and size recorded |
| `FETCHING` | `UNAVAILABLE` | DNS/timeout/5xx/network | Bounded error; retry allowed under budget; no source row or a source row in `UNAVAILABLE` if identity is known |
| `FETCHED` | `EXTRACTED` | Extraction succeeds | Text is normalized; title/byline/date recorded; extractor/version recorded; content hash computed |
| `FETCHED` | `REJECTED` | Content type/size/quality policy rejects | No evidence; reason recorded; no citation |
| `EXTRACTED` | `VERIFIED` | Identity + metadata + dedup checks pass | Canonical URL, source type, metadata, workspace ownership and content hash are stored |
| `VERIFIED` | `EVIDENCE_READY` | A passage is validated against the snapshot | Quote/offsets/hash match; external evidence row created; run handle allocated |
| `EVIDENCE_READY` | `CITED` | A report/finding citation is created | Citation snapshot is durable and server-validated |
| `VERIFIED`/`EVIDENCE_READY`/`CITED` | `STALE` | A later fetch finds a different content hash | Old snapshot/citation remain valid; new snapshot is separate |
| any | `DELETED` | Retention/user deletion | Citations must be filtered or marked unavailable; never silently replaced |

### 3.3 Invariants

1. A search result never becomes `VERIFIED` without a successful fetch and extraction.
2. A `VERIFIED` source always has a `contentHash` and a `fetchedAt`.
3. An `EVIDENCE_READY` item always points to a specific snapshot and matches its hash.
4. A `CITED` claim always points to an `EVIDENCE_READY` item (or an internal `AgentEvidence` item) that was valid at citation time.
5. A changed page creates a new snapshot; it never mutates an existing snapshot or citation.
6. A workspace cannot read another workspace's external source, snapshot, evidence or citation.
7. An `EVIDENCE` finding without at least one validated citation is rejected.
8. `INTERPRETATION`, `HYPOTHESIS` and `UNVERIFIED` claims may exist without citations, but must be labeled honestly.
9. A model-supplied URL is untrusted input, never an evidence pointer.
10. A citation URL is display metadata; the cited object is the snapshot/evidence row.

---

## 4. URL and source identity

### 4.1 URL validation (security boundary)

Every fetch must pass a policy equivalent to `apps/web/lib/safe-fetch-url.ts`:

- parse with `new URL`;
- allow only `http:`/`https:` (prefer HTTPS; allow HTTP only for explicitly permitted sources);
- reject embedded credentials (`user:pass@`);
- reject `localhost`, `.localhost`, loopback, private, link-local, CGNAT, multicast, reserved, documentation and benchmarking ranges;
- resolve all DNS answers; reject if **any** answer is blocked;
- pin the connection to a validated IP while keeping SNI/Host;
- handle redirects manually, revalidate every hop, cap redirects, detect loops;
- strip sensitive headers on cross-origin redirects;
- enforce connect/header/overall timeouts;
- cap response bytes;
- reject dangerous content types for the extraction path (for example, do not execute HTML as a document).

This is exactly the policy ResearchFlow already implements in `safe-fetch-url.ts:1-18`, `312-372`, `545-570`, `736-...`. Perplexica's `page.goto` does none of it. The external service must reuse the policy or an equivalent reviewed implementation.

### 4.2 Canonical URL

Canonicalization rules (proposed helper, not implemented):

1. Lowercase scheme and host.
2. Convert IDN host to ASCII/punycode.
3. Remove default port (`:80` for HTTP, `:443` for HTTPS).
4. Remove the fragment (`#...`) for identity; keep it only if a future source type needs it.
5. Remove known tracking parameters (`utm_*`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `ref` only if documented as tracking; do not remove meaningful query parameters).
6. Preserve and sort query parameters deterministically for identity.
7. Normalize percent-encoding and path dot segments.
8. Resolve redirects to the final URL; store both `requestedUrl` and `finalUrl`.
9. Treat `http://` and `https://` as different requested URLs; after redirect, the final URL is the identity.
10. If the final URL is a PDF, store the PDF URL and the extracted text; do not treat the PDF viewer URL as identity.

The canonical URL hash is `sha256(canonicalUrl)` and is unique per workspace.

### 4.3 Redirect handling

- Follow at most a small number (for example 5) of redirects.
- Revalidate every hop (scheme, host, IP, credentials, size).
- Detect loops.
- Record the chain (`from`, `to`, `status`).
- If a redirect crosses to a different registrable domain, record it; do not silently treat it as the same source.
- If redirect resolution fails, the candidate is `UNAVAILABLE`/`BLOCKED`; do not fall back to the original URL for identity.
- A shortened URL (bit.ly, t.co, etc.) is resolved to the final URL for identity; keep the short URL as `requestedUrl`.

### 4.4 Duplicate detection

Order of precedence:

1. **DOI** — canonicalize with `canonicalizeDoi` (`paper-identity.ts:72-...`); same DOI = same paper-like source.
2. **arXiv id** — canonicalize with `canonicalizeArxivId` (`paper-identity.ts:122-...`); strip version for identity, keep version as metadata.
3. **Canonical URL** — same workspace + canonical URL hash.
4. **Content hash** — same normalized extracted text (catches mirrors, printer-friendly pages, PDF/HTML duplicates).
5. **Normalized title + first author + year** — only for paper-like sources, and only as a Workspace-scoped duplicate hint (reuse `normalizeTitle` and `findLibraryDuplicate` semantics).
6. **Exact title only** — never sufficient for web pages; titles are ambiguous.

When a duplicate is found:

- keep one canonical source;
- keep the best snapshot (most complete/authoritative) and record alternate URLs;
- do not create a second Paper or LibraryResource;
- if the duplicate is a paper already in the Workspace, link to the existing `Paper`/`WorkspacePaper` rather than creating a new one;
- record the dedup decision in audit metadata (source ids, rule).

### 4.5 Source metadata

Minimum metadata for a verified source:

- canonical URL, final URL, domain;
- title;
- source type (`WEB_PAGE`, `PREPRINT`, `JOURNAL_ARTICLE`, `DATASET`, `DOCUMENTATION`, `OTHER`);
- authors (may be empty; never invent);
- publisher/site name (if available);
- published date (if available; mark unknown, do not infer from fetch time);
- language (if detectable);
- DOI/arXiv id (if applicable);
- retrieval timestamp;
- content type;
- content hash;
- extractor name/version;
- availability state and last check time.

Unknown metadata is stored as `null`, not fabricated. A page with no author/date is still usable as a web source, but it cannot be presented as a peer-reviewed paper.

### 4.6 Content extraction and provenance

Extraction must record:

- extractor (`readability`, `html-to-text`, `pdf`, etc.);
- extractor version;
- input content type;
- normalization version (whitespace, Unicode, line endings);
- whether the content was truncated;
- character count;
- language detection result (if any);
- raw HTML hash and normalized text hash (or a single content hash if raw HTML is not retained);
- retrieval timestamp.

Do not store raw HTML by default. Store normalized text and metadata; optionally store a bounded raw snapshot in a protected object store if a future audit requirement demands it. Raw HTML is hostile and large.

### 4.7 Content hash and citation stability

- `contentHash = sha256(normalizedText)` (optionally including a canonical metadata subset).
- A citation stores the `contentHash` and `snapshotId`.
- On read, the citation is valid if the snapshot still exists, belongs to the workspace, and its hash matches the stored hash.
- If the live page changes, a new snapshot is created with a new hash; old citations remain pinned to the old snapshot.
- If the page disappears, the snapshot remains; the source state becomes `UNAVAILABLE` on recheck, but the citation remains readable (with an availability warning).
- If the snapshot is deleted by retention, the citation is filtered/marked unavailable; it is never silently re-pointed to a new snapshot.

---

## 5. Mapping to existing ResearchFlow models

### 5.1 Paper-like sources — reuse `Paper`

For a source with a DOI or arXiv id (or a clear scholarly source identity), reuse:

- `canonicalizePaperIdentity` / `canonicalizeDoi` / `canonicalizeArxivId`;
- `resolveOrCreatePaper` / `withPaperForWorkspace`;
- `WorkspacePaper`;
- `LibraryResource` (paper-backed);
- `papers/[paperId]/save`.

Do not create a new paper model. Do not create a `Paper` for every search result; create/attach only when the researcher saves it or an approved workflow explicitly does so.

If the paper already exists in the Workspace, link to it. If it exists globally but not in the Workspace, the save path creates the Workspace association. If a DOI and arXiv resolve to different Papers, fail deterministically with `PaperIdentityConflictError`; do not merge.

### 5.2 Non-paper web sources — new external source lane

Current models cannot represent a non-paper web source:

- `Paper` is bibliographic identity, not a generic web page.
- `LibraryResource.paperId` is required (`schema.prisma:963-996`).
- `DocumentVersion.paperFileId` is required and PDF-oriented (`schema.prisma:1125-...`).
- `AgentEvidence` requires internal document/chunk pointers (`schema.prisma:3052-3084`).
- `ReadingReport`/`ResearchFinding` can be standalone, but their citations JSON has no external source shape.

The design therefore proposes a **new, workspace-scoped external source lane**. It is not a duplicate of `Paper`, `LibraryResource`, `Document` or `AgentEvidence`; it is the missing canonical representation for non-paper external sources and external evidence.

### 5.3 Proposed schema (design only; no migration in M10-A)

```prisma
enum ExternalSourceKind {
  WEB_PAGE
  PREPRINT
  JOURNAL_ARTICLE
  DATASET
  DOCUMENTATION
  OTHER
}

enum ExternalSourceState {
  CANDIDATE
  FETCHED
  EXTRACTED
  VERIFIED
  UNAVAILABLE
  BLOCKED
  REJECTED
  STALE
  DELETED
}

model ExternalSource {
  id                String              @id @default(cuid())
  workspaceId       String
  canonicalUrl      String
  canonicalUrlHash  String
  requestedUrl      String?
  finalUrl          String?
  domain            String
  kind              ExternalSourceKind  @default(WEB_PAGE)
  title             String
  authors           Json                @default("[]")
  publisher         String?
  publishedAt       DateTime?
  language          String?
  doi               String?
  arxivId           String?
  /// Optional link when a paper-like source is saved into Paper.
  paperId           String?
  state             ExternalSourceState @default(CANDIDATE)
  firstSeenAt       DateTime            @default(now())
  lastCheckedAt     DateTime?
  lastErrorCode     String?
  metadata          Json?
  createdAt         DateTime            @default(now())
  updatedAt         DateTime            @updatedAt

  workspace         Workspace                 @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  snapshots         ExternalSourceSnapshot[]
  evidence          ExternalEvidence[]

  @@unique([workspaceId, canonicalUrlHash])
  @@unique([workspaceId, id])
  @@index([workspaceId, state, updatedAt])
  @@index([workspaceId, domain])
  @@index([workspaceId, doi])
  @@index([workspaceId, arxivId])
  @@index([workspaceId, paperId])
}

model ExternalSourceSnapshot {
  id                String   @id @default(cuid())
  workspaceId       String
  externalSourceId  String
  contentHash       String
  fetchedAt         DateTime
  httpStatus        Int?
  contentType       String?
  finalUrl          String?
  redirectChain     Json?
  title             String?
  byline            String?
  publishedAt       DateTime?
  language          String?
  text              String
  textFormat        String   @default("text/plain")
  extractor         String
  extractorVersion  String?
  normalization     String?
  truncated         Boolean  @default(false)
  charCount         Int
  rawContentHash    String?
  createdAt         DateTime @default(now())

  workspace        Workspace        @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  externalSource   ExternalSource   @relation(fields: [workspaceId, externalSourceId], references: [workspaceId, id], onDelete: Cascade)
  evidence         ExternalEvidence[]

  @@unique([workspaceId, externalSourceId, contentHash])
  @@unique([workspaceId, id])
  @@index([workspaceId, externalSourceId, fetchedAt])
}

model ExternalEvidence {
  id                String   @id @default(cuid())
  workspaceId       String
  externalSourceId  String
  snapshotId        String
  quote             String
  charStart         Int?
  charEnd           Int?
  sectionPath       String?
  paragraphIndex    Int?
  contentHash       String
  extractionMethod  String   @default("quote")
  quality           Json?
  createdAt         DateTime @default(now())

  workspace        Workspace              @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  externalSource   ExternalSource         @relation(fields: [workspaceId, externalSourceId], references: [workspaceId, id], onDelete: Cascade)
  snapshot         ExternalSourceSnapshot @relation(fields: [workspaceId, snapshotId], references: [workspaceId, id], onDelete: Cascade)

  @@unique([workspaceId, id])
  @@index([workspaceId, snapshotId])
  @@index([workspaceId, externalSourceId, createdAt])
}
```

### 5.4 Extending `AgentEvidence`

`AgentEvidence` is the run-scoped citation ledger. Rather than create a second run evidence ledger, extend it:

```prisma
enum AgentEvidenceSourceKind {
  INTERNAL_DOCUMENT
  EXTERNAL_SOURCE
}

model AgentEvidence {
  // existing fields ...
  sourceKind        AgentEvidenceSourceKind @default(INTERNAL_DOCUMENT)

  // internal document pointers become nullable for external rows
  paperId           String?
  documentId        String?
  documentVersionId String?
  chunkSetId        String?
  chunkId           String?
  pageNumber        Int?
  endPage           Int?

  // external pointers
  externalSourceId      String?
  externalSnapshotId    String?
  externalEvidenceId    String?
  canonicalUrl          String?
  domain                String?
  contentHash           String?
  retrievedAt           DateTime?

  // existing excerpt/retrieval/rank/cited/validatedAt/createdAt ...
}
```

Migration notes (for M10-D, not now):

- Existing rows become `sourceKind=INTERNAL_DOCUMENT`; existing pointers remain non-null in practice.
- `@@unique([runId, chunkId])` must become a partial unique index for internal rows only, because external rows have no `chunkId`.
- Add a partial unique for `(runId, externalEvidenceId)` where `externalEvidenceId IS NOT NULL`.
- Keep `@@unique([runId, ordinal])` as the single handle namespace. External handles can be `E<n>` as well, or a distinct `X<n>` namespace; the important property is one ledger with one validation function.
- `revalidateEvidenceChunk` stays for internal; add `revalidateExternalEvidence` that checks workspace access, snapshot existence, content hash and quote match.
- `groundAnswer` and `resolveEvidenceCitations` branch on `sourceKind`; both reject unknown/invalid kinds.

**Rationale:** one ledger preserves the M9-D invariant "a citation may only cite evidence recorded for this run". Two ledgers would create two handle namespaces and two validation paths, which is exactly the duplication the mission warns against.

### 5.5 Citation snapshot v2

`ReadingReport.citations` and `ResearchFinding.citations` remain JSON, with a versioned shape:

```json
{
  "version": 2,
  "kind": "INTERNAL_DOCUMENT | EXTERNAL_SOURCE",
  "handle": "E1",
  "evidenceId": "...",
  "paper": { "id": "...", "title": "..." },
  "documentId": "...",
  "documentVersionId": "...",
  "chunkSetId": "...",
  "chunkId": "...",
  "pageNumber": 1,
  "endPage": 1,
  "sectionPath": null,
  "excerpt": "...",
  "external": {
    "sourceId": "...",
    "snapshotId": "...",
    "externalEvidenceId": "...",
    "canonicalUrl": "https://...",
    "domain": "example.org",
    "title": "...",
    "authors": ["..."],
    "publishedAt": null,
    "contentHash": "sha256:...",
    "quote": "...",
    "charStart": 0,
    "charEnd": 120,
    "retrievedAt": "2026-12-13T00:00:00.000Z"
  }
}
```

`excerpt` remains a bounded display excerpt. The external block is additive; internal citations remain unchanged in meaning. A future migration can normalize this into a `Citation` relation; M10-A does not authorize that.

### 5.6 Read filtering

Current `filterVisibleCitations` keeps only citations whose `paper.id` is in the readable paper set (`research-outputs.ts:175-192`). Extend it:

- internal citation: existing paper readability check;
- external citation: `workspaceId` matches; source state is not `DELETED`; snapshot exists; content hash matches; if the source is `UNAVAILABLE`, keep the citation but mark availability; if the snapshot is gone, drop/mark; never leak another workspace's source.

The UI should distinguish:

- `available`;
- `unavailable` (source gone but snapshot retained);
- `stale` (live page changed; snapshot still valid for the citation);
- `removed` (retention/deletion; citation hidden or explicitly unavailable).

### 5.7 Why not reuse `Document`/`DocumentChunk`

`DocumentVersion` requires `paperFileId` and a `PaperFile`; `ExtractionRun`/`ExtractedPage`/`ExtractionBlock`/`DocumentChunk` assume PDF pages, geometry and pinned bytes. A web page has no PDF bytes, no page geometry and no PDF extraction run. Converting HTML to PDF just to reuse the pipeline would:

- add a second document conversion pipeline;
- produce synthetic page numbers that do not exist on the web;
- make citations ambiguous ("page 1 of a generated PDF");
- couple external research to MinIO/PDF storage;
- risk corrupting the canonical paper/document model.

The external lane is the honest representation. If a future external source is a PDF, it can still be fetched as bytes and, if it is a paper, saved into the existing Paper/Document pipeline through the normal upload/ingest path. A non-paper PDF can use the external lane with `contentType=application/pdf` and extractor metadata.

### 5.8 Why not extend `LibraryResource` now

`LibraryResource` is paper-backed by design (`paperId` required, unique per workspace/paper, composite FK to `WorkspacePaper`). Extending it to non-paper sources requires relaxing the CHECK, adding an `externalSourceId`, changing uniqueness and authorization, and updating every Library query/UI. That is a product decision, not an assessment decision.

For M10-D, the conservative design is:

- paper-like results → existing `Paper`/`WorkspacePaper`/`LibraryResource`;
- non-paper results → external source lane, referenced by reports/findings, not by the Library;
- if the product later wants non-paper Library resources, add a nullable `externalSourceId` + a CHECK that exactly one of `paperId`/`externalSourceId` is present, and update the Library access resolver. Do not create a separate external library table.

---

## 6. Evidence quality and trust

### 6.1 Quality signals

Quality is a **ranking and presentation** signal, never an automatic trust grant.

| Signal | Use | Caution |
|---|---|---|
| Source type (peer-reviewed, preprint, documentation, blog) | Rank/present | A peer-reviewed paper can still be wrong; a blog can be the only source for a software behavior |
| Domain reputation | Rank/flag | Maintain a small, reviewable list; do not rely on an opaque score |
| Metadata completeness | Rank/flag | Missing author/date is a signal, not a rejection |
| Recency | Rank/flag | Older sources may be canonical; do not blindly prefer new |
| Extraction confidence | Flag | Readability can drop content; a low-confidence extraction should be labeled |
| Corroboration | Rank/present | Two sources agreeing is not proof; both may derive from the same press release |
| Direct quote availability | Evidence quality | A quote with exact offsets is stronger than a paraphrase |
| Retraction/errata status | Flag | Requires external metadata; not implemented in M10-A |

### 6.2 Claim kinds

The existing `ResearchClaimKind` values remain authoritative:

- `EVIDENCE` — directly supported by at least one validated citation (internal or external).
- `INTERPRETATION` — synthesis/inference across sources; may cite sources but is not a direct quote.
- `HYPOTHESIS` — proposed explanation; may cite background, but is not established.
- `UNVERIFIED` — no validated support; must be labeled.

An `EVIDENCE` finding without a validated citation is rejected (`assertCitationIntegrity`, `artifacts.ts:275-296`). External search results do not change this rule.

### 6.3 Unsupported claim rate

A citation existing does not prove the claim is supported. M10-D/E should add a server-side **support check** where feasible:

- exact quote match for `EVIDENCE` claims;
- citation must be in the same run/ledger;
- if the model paraphrases, the claim is at most `INTERPRETATION` unless a direct quote is recorded;
- a post-generation audit can flag claims with citations whose quoted text has low lexical overlap with the claim.

This is not a truth oracle. It is a traceability check.

---

## 7. Citation integrity rules

1. Only server-validated evidence handles become citations. A URL in model text is not a citation.
2. Handles are run-scoped; a handle from another run is invalid.
3. An external handle resolves to an `ExternalEvidence` row whose snapshot belongs to the same workspace and whose content hash matches.
4. The quote/offsets must match the snapshot; a model-supplied quote that does not occur in the snapshot is rejected or downgraded.
5. A citation snapshot stores the source id, snapshot id, evidence id, content hash, URL, domain, title, authors, publishedAt, quote, offsets and retrievedAt.
6. A citation is immutable with respect to its snapshot. A changed page creates a new snapshot/evidence/citation; it never mutates the old one.
7. On read, citations are filtered by workspace access and snapshot availability. An inaccessible citation is not shown as support.
8. Publication approvals execute the canonical publication service on the exact stored report/finding; they do not re-resolve URLs or fetch pages.
9. A report/finding can be standalone (no `paperId`); external citations do not require a Paper anchor.
10. A paper-like source that is saved into the Library should link its external source to the resulting `Paper` (`ExternalSource.paperId`) when possible, but the citation remains pinned to the external snapshot that was read. Saving a paper does not retroactively change what was cited.

---

## 8. Access control

- Every `ExternalSource`, `ExternalSourceSnapshot`, `ExternalEvidence` row has `workspaceId` and a composite FK to the workspace.
- The source is public web content, but the **collection, query and citation** can reveal research intent; treat the rows as workspace-private.
- The Tool Gateway resolves the workspace/user; the external service never receives a user identity or workspace database id beyond an opaque request id.
- Read paths re-check active workspace membership and source/snapshot tenancy.
- Citations from another workspace are never returned, even if the URL is public.
- A user who leaves the workspace loses access through membership checks; the rows remain for audit/history.
- Paper-like sources saved into the Library follow the existing Library access resolver.

---

## 9. Retention and deletion

Proposed defaults (to be confirmed in M10-D/F):

- Search candidates: run-scoped, not retained beyond the run/tool-call record (bounded previews only).
- External source/snapshot/evidence: retained while the workspace exists and the citing report/finding is retained; configurable retention (for example 180 days for uncited sources, longer for cited sources).
- Page text: bounded and stored in PostgreSQL; no raw HTML by default.
- Deleting a workspace cascades its external rows.
- Deleting a report/finding does not immediately delete cited snapshots; a retention job can remove uncited snapshots after a grace period.
- A deleted snapshot makes its citations unavailable; the UI must say so rather than silently removing the claim.
- Audit rows follow the existing security retention policy.

Retention must be explicit and tested; "keep everything forever" is not a default.

---

## 10. The remaining first-class citation graph gap

ResearchFlow currently has:

- `ReadingReport.citations` JSON;
- `ResearchFinding.citations` JSON;
- `FindingRelation` for finding-to-finding edges;
- `JourneyPathNode` for canonical entity pointers.

It does **not** have a first-class relation from a claim to a source/evidence row. JSON snapshots are sufficient for display, filtering and durability, but not for:

- graph queries ("which claims cite this source?");
- impact analysis ("this source was retracted; which reports are affected?");
- deduplication of citations across outputs;
- referential integrity at the database level.

A future milestone could add a `Citation` relation:

```text
Citation(id, workspaceId, reportId?, findingId?, sourceKind, internalEvidenceId?, externalEvidenceId?, snapshotHash, quote, createdAt)
```

This must be a product decision with a migration/backfill plan. M10-A does **not** authorize it. Until then:

- keep the versioned JSON snapshot;
- validate on write and read;
- document that graph queries require a scan/JSON query, not a relation;
- do not build a second citation service.

---

## 11. Lifecycle acceptance criteria for M10-D

M10-D is not complete unless:

1. A search result can be fetched only through the SSRF-safe path and only by candidate id or an explicitly allowed URL.
2. A fetched page produces an immutable snapshot with content hash, retrieval timestamp and extractor provenance.
3. A source is `VERIFIED` only after identity/metadata/dedup checks.
4. A passage becomes an external evidence row only if the quote matches the snapshot and the workspace access check passes.
5. The run ledger can hold internal and external evidence with one handle namespace and one validation path.
6. A report/finding can cite external evidence; an `EVIDENCE` finding without a citation is rejected.
7. A changed page creates a new snapshot; old citations remain pinned and readable.
8. A deleted/unavailable source does not silently rewrite or delete a citation; the UI shows availability.
9. Cross-workspace source/evidence/citation access is denied.
10. Paper-like results save through the existing Paper/Library pipeline; non-paper sources are explicitly not Library resources until a product decision.
11. No duplicate Paper/Report/Finding/Task/Approval/Time/Citation model is created.
12. Real PostgreSQL tests cover the full lifecycle, including hash mismatch, stale source, duplicate source, cross-workspace denial and paper save.

---

## 12. Open design questions

1. Should external handles use the same `E<n>` namespace as internal evidence, or a distinct `X<n>` namespace? One ledger is preferred; the label is a UX decision.
2. Should source/snapshot rows be created at fetch time even if the model never cites them? This affects retention and storage. Proposal: create at fetch time (audit), retain only if cited or within a short TTL.
3. How much raw page content is retained? Proposal: normalized text only, bounded, no raw HTML; optional encrypted object snapshot for high-value sources.
4. Is a PDF fetched as bytes stored in MinIO or as extracted text in PostgreSQL? Proposal: extracted text in the external lane; if it is a paper the user saves, use the existing Paper/Document pipeline.
5. Should `ExternalSource.paperId` be set automatically when a DOI/arXiv matches an existing Paper, or only on save? Proposal: set on verified match, but do not create WorkspacePaper/LibraryResource until save.
6. How are retractions/errata handled? Future metadata provider; not M10-A.
7. What is the retention period for uncited snapshots? Product/legal decision.
8. Should citations survive workspace deletion? Existing workspace cascade deletes rows; export/audit policy is a separate decision.
