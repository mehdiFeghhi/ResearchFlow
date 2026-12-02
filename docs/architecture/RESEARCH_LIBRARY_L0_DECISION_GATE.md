# Research Library — L0 Product Decision Gate

**Status:** **APPROVED (Product Owner, 2026-11-30) with the clarifications recorded in §12. Documentation and planning only at approval time.**
**Date:** 2026-11-30
**Closure status update (2026-12-02):** L1a-01–L1a-09 are implemented and verified for the WORKSPACE-only release. L1a-10 validation was executed by the L1a-11 closure audit and accepted as **POST-HOC VALIDATION**. L1a-11R confirmed the exact L0-02C wording and the earlier implementation deviation; L1a-11R.1 corrected the resolver to match L0-02C (owner-only for owned resources; `OWNER`/`ADMIN` for unowned `WORKSPACE`) and reran the authorization/security suites. **L1a is PASS for the WORKSPACE-only release.** PRIVATE and TASK_PARTICIPANTS remain unavailable; L1b has not started. See `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md` and `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` §13. The approval record in §12 is unchanged.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Predecessor:** `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` (assessment passed).
**Scope:** Resolve, as explicit proposals, the remaining product-level decisions required before L1: paper-backed Library Catalog, Access Control, and Resource References. No runtime, Prisma schema, migration, API, UI, worker, Qdrant, or Agent change is authorized or made by this document.
**Gate verdict:** **PASSED — PRODUCT OWNER APPROVED FOR L1a PLANNING.** L1b (`TASK_PARTICIPANTS`) is approved in principle but remains unavailable until implemented and verified. Implementation must not start until this updated gate is presented for final review.

> **Approval discipline.** This document deliberately separates:
>
> - **APPROVED (2026-11-30)** — explicitly approved by the Product Owner or engineering authority, within the scope recorded in §12.
> - **APPROVED WITH MODIFICATION / CLARIFICATION** — approved only as amended in the relevant section and §12.
> - **ENGINEERING SIGNED OFF** — technical decision approved by engineering; no new Product Owner policy.
> - **DEFERRED** — deliberately outside L0/L1.
> - **DECISION REQUIRED** — unresolved until explicitly recorded.
>
> No approval is inferred beyond §12.

---

## 1. Executive summary

The assessment established that the Library must be an independent, Workspace-scoped catalog/access/reference layer above the existing paper and document infrastructure. Its remaining blockers were product decisions, not extraction work.

This gate proposes the following package:

1. **Category:** fixed system-defined enum in L1; no Workspace-custom categories yet; `PAPER` is the only creatable category in L1. A future hybrid migration path is reserved but not implemented.
2. **Ownership:** the creating/importing member is the accountable owner; the Workspace remains the tenant; ownership attribution survives departure; `OWNER`/`ADMIN` govern orphaned `WORKSPACE` resources but get no automatic access to `PRIVATE` or `TASK_PARTICIPANTS` content.
3. **Access:** `WORKSPACE` = all active members; `PRIVATE` = owner only, no admin override, no new shared references; `TASK_PARTICIPANTS` = **task creator ∪ current active assignees ∪ Task Manager**, unioned across active referenced Tasks, evaluated at request time, revoked immediately on membership/assignment/manager/reference/task-archive changes. Reviewers, approvers, and project members do not gain access by role.
4. **Lifecycle:** archive is the only user-facing retirement in L1. Hard delete is blocked. Archiving does not delete references, documents, versions, annotations, or citations. Historical attribution uses immutable snapshots. D-26 retention is preserved; no purge is authorized. Removing the last valid Task/Project reference does **not** change stored scope or metadata; a `TASK_PARTICIPANTS` resource falls back to owner-only authorization while retaining its `TASK_PARTICIPANTS` value.
5. **References:** many-to-many Task and Project references, append-only with soft removal; one resource may be referenced by many Tasks/Projects and vice versa. Existing `WorkspacePaper.projectId` is retained as a distinct single-project filing in L1, not unified with the new reference model.
6. **Formats:** PDF paper-backed resources only in L1. EPUB, DOCX, HTML, datasets, link-only records, and all non-paper content are deferred to L2, after the generalized document anchor exists.
7. **Topics:** reuse the existing `WorkspacePaperTopic` taxonomy in L1. Do not create `LibraryResourceTopic` until L2, and then replace rather than dual-write. No permanent second taxonomy.
8. **L1 boundary:** L1a was approved for planning and is now implemented and verified for the WORKSPACE-only release: paper-backed catalog, `WORKSPACE`/`PRIVATE`, access composition across existing saved-paper surfaces, Task/Project references, archive/restore, backfill. L1b is approved in principle for `TASK_PARTICIPANTS` with Creator + Active Assignees + Task Manager; it remains unavailable until implemented and verified. No non-paper content, no generalized `Document`/`PaperFile` anchor, no cover pipeline, no Qdrant, no Agent integration.

**The single most important implementation constraint:** a paper-backed resource cannot be meaningfully `PRIVATE` or `TASK_PARTICIPANTS` while other members can still reach the same saved paper through `/papers/[paperId]`, annotations, topics, projects, retrieval, or activity surfaces. Access control must be composed across those surfaces in L1, not added only to `/library`. This is a security consequence of the recommended scopes, not a new product policy.

---

## 2. Approved decisions carried forward (not reopened)

These decisions are authoritative and are not candidates for re-approval. Every proposal below must remain consistent with them.

| Constraint | Status | Consequence for this gate |
|---|---|---|
| Library resources exist independently of `ResearchTask` and `Project`. | **APPROVED / REQUIREMENT** | References are associations, never ownership or duplication. |
| `WORKSPACE` resources are accessible only to authorized members of the same Workspace. | **APPROVED** | No cross-Workspace or public Library access. |
| No cross-Workspace or globally public Library access. | **APPROVED** | Every read path is membership-bound; no public object URL. |
| Every resource requires a Category. | **APPROVED** | Category is required at creation and is not nullable. |
| Category and Topic are separate concepts. | **APPROVED** | Category classifies resource type; Topic classifies research subject. |
| Attaching a resource to a Task or Project creates a reference, not a duplicate document. | **APPROVED / REQUIREMENT** | No copied `Paper`, `WorkspacePaper`, `Document`, `DocumentVersion`, or `PaperFile`. |
| `Paper` remains the global bibliographic identity. | **APPROVED (`D-06a`, `D-22`)** | No second global identity; no private representation shared through `Paper`. |
| Document representations and private content remain Workspace-owned. | **APPROVED (`D-06c`, `D-22`)** | `Document`, `DocumentVersion`, extraction, chunks, embeddings, and citations stay Workspace-scoped. |
| PostgreSQL is canonical; Qdrant is derived and rebuildable. | **APPROVED (`D-10b`, `D-37`; infrastructure `D-38`)** | No Library metadata may exist only in Qdrant; no Qdrant work in L1. |
| Historical version retention follows approved D-26 semantics. | **APPROVED (`D-26`)** | Archive/delete of a resource must not delete historical versions or dependencies; no purge job. |
| Author-only reads for personal content; no automatic `OWNER`/`ADMIN` override. | **APPROVED (`D-02a`)** | `PRIVATE` Library resources follow the same no-backdoor principle. |
| Attribution/content fate on member departure. | **APPROVED (`D-11`)** | Retain name snapshots; do not cascade-delete contributions; reassign or archive personal content. |
| Workspace-scoped records and composite tenant FKs. | **APPROVED (`D-07`)** | New Library tables must use Workspace composite keys, not application-only tenancy. |
| Archived Projects remain readable and authorized-retrievable; archive is not deletion. | **APPROVED (`D-20`)** | Project archival does not delete or archive referenced resources. Do not automatically extend D-20 to Task-scoped access. |
| Task assignment is single-active in the current model. | **IMPLEMENTED (P4-T02); multi-assignee `DEFERRED` (`D-05b`)** | `TASK_PARTICIPANTS` must read the current active assignment, not invent multi-assignee. |
| Agent authorization is server-side; prompts are not a boundary. | **APPROVED direction (`D-47`)** | No Agent integration in L1; future Library tools must use the same resolver. |

---

## 3. Cross-cutting security finding: access must be composed, not cosmetic

This finding is recorded before the decisions because it changes what “implemented” means for L1.

### 3.1 The problem

Today, a saved paper is reachable through `WorkspacePaper` and `canAccessPaper`, not through a resource scope. Many paths do not even call `canAccessPaper`; they query `WorkspacePaper` directly. Representative surfaces include:

- `/library` and library search;
- `/papers/[paperId]` and the PDF reader;
- `/api/papers/[paperId]/file`, `proxy-pdf`, `arxiv-pdf`, `download`;
- annotations, comments, area images, labels, reading state;
- paper chat and analysis;
- retrieval scopes `paper`, `workspace`, and `project`;
- Topic pages and Topic paper lists;
- Project pages and project retrieval;
- Task deliverables and references;
- activities/contributions and notifications;
- save/remove/upload flows.

If `LibraryResource.accessScope` is enforced only on the new `/library` page, a `PRIVATE` paper remains readable to every Workspace member through the old paper route, and a `TASK_PARTICIPANTS` paper remains readable to non-participants. That would be a security defect, not a feature.

### 3.2 Approved requirement

L1a must introduce one authoritative predicate:

```text
canReadLibraryResource(viewer, resource):
  require ACTIVE membership in resource.workspaceId
  if viewer.id == resource.ownerId: allow
  switch resource.accessScope:
    WORKSPACE:          allow any ACTIVE member
    PRIVATE:            deny (owner already allowed)
    TASK_PARTICIPANTS:  allow only a qualifying participant of an active referenced Task
  deny
```

and every saved-paper read path must compose it with existing paper access. Unsaved catalog/digest preview access remains as today; it must not become a bypass for the Workspace's private representation.

This is a **mandatory L1 security prerequisite**, not an optional hardening step. If complete composition cannot be delivered in L1a, the initial release must be restricted to `WORKSPACE` only. `PRIVATE` and `TASK_PARTICIPANTS` must not be exposed as functional scopes with incomplete enforcement.

### 3.3 Limits of the protection

- `Paper` is global bibliographic identity. A `PRIVATE` Workspace resource cannot make a publicly available paper's public copy secret. It protects the Workspace resource, its metadata, private bytes, annotations, and derived content.
- Content already copied into a report, finding, citation, or message is governed by that artifact's own visibility. Narrowing a resource to `PRIVATE` cannot retract text another member already legitimately saw. D-26/D-32 forbid silently deleting citations; L1 must warn about this on scope narrowing.
- A citation or reference to a resource that later becomes `PRIVATE` or `TASK_PARTICIPANTS` must not itself grant access to the resource. The citation may render as “source unavailable” while its already-quoted text remains part of the artifact that contains it. Citation resolution must call the Library access predicate; it must not bypass it because a citation row exists.
- A committed implementation must audit every `WorkspacePaper` read, not only the files listed above. A path-by-path checklist is an L1 acceptance criterion.

**Status:** **APPROVED as a mandatory L1 security prerequisite (Product Owner, 2026-11-30).** The scopes are approved as stated below. L1a must compose access across saved-paper surfaces; otherwise the release is `WORKSPACE`-only. This is not a new product policy—it is the enforcement condition for the approved scopes.

---

## 4. Decision map

The assessment’s open register is retained as history. This gate records the decisions under new L0 IDs so that nothing is mistaken for an approved assessment proposal. Final statuses are in §11 and the approval record in §12.

| L0 ID | Decision | Assessment reference | Recommended authority |
|---|---|---|---|
| `LIB-L0-01` | Category taxonomy | `LIB-02` | Product Owner |
| `LIB-L0-02A` | Resource owner identity | `LIB-03` | Product Owner |
| `LIB-L0-02B` | Metadata and Topic edit authority | `LIB-04` | Product Owner |
| `LIB-L0-02C` | Access-scope change authority | `LIB-04` | Product Owner |
| `LIB-L0-02D` | Owner departure | `LIB-03` | Product Owner |
| `LIB-L0-03A` | `WORKSPACE` semantics | `LIB-01` | Product Owner |
| `LIB-L0-03B` | `PRIVATE` semantics | `LIB-01` | Product Owner |
| `LIB-L0-03C` | `TASK_PARTICIPANTS` semantics | `LIB-01` | Product Owner |
| `LIB-L0-03D` | Scope transitions and revocation | `LIB-01`, `LIB-12` | Product Owner |
| `LIB-L0-04A` | Archive versus delete | `LIB-05` | Product Owner |
| `LIB-L0-04B` | References and lifecycle interactions | `LIB-05` | Product Owner |
| `LIB-L0-04C` | Historical attribution | `LIB-03` | Technical (D-11) |
| `LIB-L0-04D` | D-26 interaction | `LIB-05` | Technical (D-26) |
| `LIB-L0-05A` | Reference cardinality | `LIB-06` | Product Owner |
| `LIB-L0-05B` | `WorkspacePaper.projectId` relationship | `LIB-07` | Product Owner |
| `LIB-L0-05C` | Reference removal history | `LIB-06` | Technical |
| `LIB-L0-06` | Supported formats | `LIB-08` | Product Owner |
| `LIB-L0-07` | Topic integration | `LIB-11` | Technical / architecture |
| `LIB-L0-08` | L1 implementation boundary | §13 | Product Owner for scope; engineering for design |

**Not decided in this gate:** cover-asset design (`LIB-09`), backfill mechanics as a product policy (`LIB-10`, recommended as technical), Agent tool authorization (`LIB-13`), Qdrant payload/collection strategy (`LIB-14`), and memory promotion (`LIB-15`). These remain out of L0 or dependent on later gates.

---

## 5. Decision records (approved 2026-11-30)

### LIB-L0-01 — Category taxonomy

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

Every Library resource requires a Category, but no category model exists. Category must classify resource type and must not become a third subject taxonomy. The product must decide whether categories are fixed by the system, custom per Workspace, or a hybrid.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Fixed system enum** | A code-controlled enum on `LibraryResource`: `PAPER`, `BOOK`, `TECHNICAL_REPORT`, `DATASET`, `DOCUMENTATION`, `OTHER`. | Simple; required by construction; no CRUD; no taxonomy drift; no cross-Workspace category leakage; migration-safe. | New types require a product/code release; Workspaces cannot use their own vocabulary. |
| **B. Workspace-custom table** | A Workspace-scoped `LibraryCategory` table; each Workspace defines its own categories. | Flexible vocabulary; local fit. | Adds CRUD, naming collisions, authorization, archive/rename semantics, and cross-Workspace comparison problems; makes “required category” harder to guarantee during migration. |
| **C. Hybrid** | System categories plus optional Workspace-custom categories. | Flexible without losing a stable baseline. | Most complex L1: two category sources, system-key mapping, custom-category permissions, uniqueness, and migration. |
| **D. Reuse `Label`** | Use the existing optional label vocabulary. | No new model. | Rejected: labels are optional, multi-valued, and not a required type taxonomy. |
| **E. Reuse `Topic`** | Use the research-subject tree. | No new model. | Rejected: Category and Topic are separate approved concepts; this would conflate type and subject. |
| **F. Reuse `Paper.source`** | Use import provenance as type. | No new model. | Rejected: `source` is provenance (`arxiv`, `manual`, conference), not resource type. |

#### Recommendation

**Option A — fixed system enum for L1.** Use the six values above; only `PAPER` is creatable in L1. A paper-backed resource is always `PAPER`; category editing is not offered for paper-backed resources in L1. Reserve a future hybrid path (Option C) but do not build it now.

The enum values become stable system keys. If a hybrid model is later approved, add a `LibraryCategory` table with system rows and optional Workspace rows, map the enum to system keys, and migrate `category` to a FK in one explicit migration. Do not create a parallel category field now.

#### Advantages and disadvantages of the recommendation

**Advantages:** required category is guaranteed by the schema; no cross-tenant category names; no category administration UI in L1; simpler backfill and reporting; consistent with “paper-backed first.”  
**Disadvantages:** Workspaces cannot introduce “preprint,” “standard,” or internal type names in L1; adding a type requires a release; the fixed list may not fit every research group.

#### Security and tenant-isolation implications

- A system enum carries no tenant data and cannot leak a Workspace’s private vocabulary.
- Custom categories (Options B/C) would need Workspace-scoped uniqueness and authorization; a global custom table would leak names across tenants.
- Category is metadata. It does not grant access and must be filtered with the resource access predicate.

#### Data-model implications

- Add required `LibraryResource.category` using a new enum.
- In L1, `LibraryResource.paperId` should be required and `category` fixed to `PAPER` by a CHECK constraint, so a non-paper resource cannot be half-created. L2 relaxes `paperId` and adds the category/paper consistency rule.
- No `LibraryCategory` table in L1.
- Do not overload `Topic`, `Label`, `WorkspacePaper.tags`, or `Paper.source`.

#### Migration implications

- Backfill every existing `WorkspacePaper` as `category = PAPER`.
- New saves/imports create `PAPER`.
- If Option C is later approved, the enum-to-table migration must be additive, idempotent, and preserve stable system keys.

#### Dependencies on approved decisions

- Category is required (approved).
- Category and Topic are separate (approved).
- `Paper` remains global identity (`D-06a`, `D-22`).
- No second document pipeline.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-01`). If the Product Owner later selects a custom/hybrid category model, that is a new decision and changes L1 scope.

---

### LIB-L0-02A — Resource owner identity

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

The product must define who “owns” a Library resource, how ownership is attributed when the creator leaves, and whether ownership is personal or Workspace-level. `PRIVATE` access needs a principal; `WORKSPACE` access needs accountability without exclusivity.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Creating/importing member is the accountable owner; Workspace is the tenant** | `ownerId` points to a Workspace member; `ownerNameSnapshot` preserves attribution; Workspace owns the data. | Clear accountability; supports `PRIVATE`; matches D-11 departure attribution; no second ownership concept. | Owner may leave or be inactive; owner bottlenecks; unowned backfill rows need governance. |
| **B. Workspace owns every resource; creator is only `createdBy`** | No personal owner; `PRIVATE` would need another principal. | Simple shared ownership; no departure transfer. | Cannot express `PRIVATE` without inventing a separate principal; weaker accountability. |
| **C. Role/team owner** | Assign to a role or group. | Survives individual departure. | No role/group model exists; adds a new authorization substrate for L1. |
| **D. Paper importer is always owner** | Derive owner from `WorkspacePaper.importedById`. | Zero new input for existing papers. | Import attribution is not stewardship; importers may have left; new resources need a creator anyway. |

#### Recommendation

**Option A.** The member who creates the resource is the owner. For backfilled paper-backed resources, use `WorkspacePaper.importedById` only when that user is still an active member of the Workspace; otherwise the resource is **unowned** (`ownerId = NULL`) with a name snapshot if available. Never infer ownership from `Paper.authors` or from the current Workspace `OWNER`.

- `ownerId` is nullable and `ON DELETE SET NULL`; `ownerNameSnapshot` is written once and never re-derived.
- An owner must be an ACTIVE member of the resource’s Workspace at assignment/transfer time. This is validated in the service layer and, where feasible, by a database trigger. A cross-Workspace `ownerId` is forbidden.
- Unowned `WORKSPACE` resources are governed by `OWNER`/`ADMIN`, who may assign a steward. An unowned `PRIVATE` or `TASK_PARTICIPANTS` resource must not be created; if it becomes unowned through departure, §LIB-L0-02D applies.
- Ownership is stewardship, not exclusive read access for `WORKSPACE` resources.

#### Advantages and disadvantages of the recommendation

**Advantages:** one ownership concept; `PRIVATE` has a principal; departure policy is expressible; aligns with D-11; avoids fake owners.  
**Disadvantages:** owner bottlenecks; unowned backfill rows need admin governance; owner transfer is a new action; owner may not be the most knowledgeable curator.

#### Security and tenant-isolation implications

- Ownership must never be assigned to a user outside the Workspace. A global `User` FK alone does not prove membership; validate membership and consider a composite `(workspaceId, ownerMembershipId)` reference or trigger.
- `OWNER`/`ADMIN` do not become the owner automatically and do not gain read access to `PRIVATE` content.
- Owner display uses the snapshot; do not join live user data in a way that leaks a former member’s current profile or email.

#### Data-model implications

- `LibraryResource.ownerId String?` with `ON DELETE SET NULL`.
- `LibraryResource.ownerNameSnapshot String` (required, even when owner is null; use a neutral label such as “Unassigned” or “Former member”).
- Optional `ownerMembershipId`/trigger for database-level membership integrity; if omitted, service-layer validation is mandatory.
- Ownership transfer should emit an audit event; no new table is required for L1.

#### Migration implications

- Backfill owner from `WorkspacePaper.importedById` only when an ACTIVE membership exists.
- If the importer is gone, set `ownerId = NULL` and snapshot the last known name or a neutral label. Do not block the backfill.
- Do not infer ownership from `Paper` authors, `Workspace.createdById`, or the first `OWNER`.

#### Dependencies on approved decisions

- `D-07` Workspace tenancy.
- `D-11` departure attribution.
- `D-02a` no automatic admin access to personal content.
- Resource independence from Task/Project.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-02A`). The owner concept and backfill rule are settled.

---

### LIB-L0-02B — Metadata and Topic edit authority

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

Who may edit a resource’s title, description, category, and Topic links? The current product has shared library curation (any member may save/remove papers, file to projects, and associate Topics), but it also has author-only and `OWNER`/`ADMIN` controls for sensitive actions.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Owner + `OWNER`/`ADMIN` for core metadata; any active member for Topic links on `WORKSPACE`; owner only for non-`WORKSPACE`** | Mixed curation matching existing conventions. | Protects core metadata; preserves shared Topic curation; private content stays private. | Two rule sets; admin can change shared metadata; owner bottleneck. |
| **B. Any active member edits everything** | Wiki-style shared library. | Maximum collaboration; no bottleneck. | Vandalism/accidental changes; private content could be edited by non-owners; audit alone is weak. |
| **C. `OWNER`/`ADMIN` only** | Central curation. | Strong governance. | Blocks normal research workflow; owner cannot manage own resource; too heavy. |
| **D. Owner only, including Topics** | Strict personal stewardship. | Simple and private. | Breaks existing shared Topic curation; too restrictive for a shared library. |

#### Recommendation

**Option A**, with these precise rules:

| Action | `WORKSPACE` | `PRIVATE` | `TASK_PARTICIPANTS` |
|---|---|---|---|
| Edit description | Owner or `OWNER`/`ADMIN` | Owner only | Owner only |
| Edit title | Not offered for paper-backed resources in L1: the title is derived from `Paper.title`. A future non-paper resource may use an owner/admin-editable catalog title. | N/A in L1 | N/A in L1 |
| Edit category | Not offered in L1 (paper-backed is `PAPER`); future: owner or `OWNER`/`ADMIN` for `WORKSPACE`, owner only otherwise | Owner only | Owner only |
| Add/remove Topic links | Any ACTIVE member (existing `canAssociatePaperTopic` convention) | Owner only | Owner only |
| Edit labels | Existing paper-label rules; not a Library category | Existing rules | Existing rules |
| Edit access scope | See `LIB-L0-02C` | Owner only | Owner only |
| Archive/restore | Owner or `OWNER`/`ADMIN` | Owner only | Owner only |
| Transfer owner | Owner; `OWNER`/`ADMIN` for an unowned `WORKSPACE` resource | Owner only | Owner; `OWNER`/`ADMIN` only to a qualifying participant if orphaned |

- `OWNER`/`ADMIN` get no read or edit rights over `PRIVATE` content, and no automatic read over `TASK_PARTICIPANTS` content. Their role is governance of `WORKSPACE` resources and orphan handling, not a privacy override.
- Every core-metadata and scope change is audited (actor, before/after, timestamp).
- Unowned `WORKSPACE` resources: `OWNER`/`ADMIN` may edit core metadata, archive, and assign a steward; any active member may still curate Topics.

#### Advantages and disadvantages of the recommendation

**Advantages:** consistent with existing paper/Topic/project curation; protects private content; avoids a full wiki; gives admins a governance path for shared resources.  
**Disadvantages:** two rule sets to explain; owner can be a bottleneck; admins can change shared metadata; Topic edits by any member may still surprise.

#### Security and tenant-isolation implications

- No admin override on `PRIVATE`; this mirrors D-02a.
- Topic-link edits must not let a non-owner discover a `PRIVATE` or `TASK_PARTICIPANTS` resource that they cannot read. The Topic picker must be access-filtered.
- Audit records must not expose private resource titles to unauthorized readers.

#### Data-model implications

- Authorization is enforced in the service layer; no new columns beyond audit.
- If Topic links remain `WorkspacePaperTopic` in L1, their existing permissions stay; the resource access predicate must be applied when listing.
- Owner transfer needs an audit event and membership validation.

#### Migration implications

- No data migration.
- Existing paper metadata remains on `Paper`; Library `title`/`description` are catalog fields. For paper-backed resources, treat `Paper.title` as bibliographic source and avoid divergent edits unless a future display-override decision is made.

#### Dependencies on approved decisions

- `D-02a`, `D-08` audit, `D-11`.
- Existing `canAssociatePaperTopic`, `canFilePaperToProject`, `canRemovePaper` conventions.
- Category/Topic separation.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-02B`).

---

### LIB-L0-02C — Access-scope change authority

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

Changing `WORKSPACE` → `PRIVATE`, `PRIVATE` → `WORKSPACE`, or either →/from `TASK_PARTICIPANTS` changes who can read content. The product must decide who may do it, whether admins can override, and what happens to existing references.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Owner only; unowned `WORKSPACE` by `OWNER`/`ADMIN`; audited** | The steward controls sharing. | Clear accountability; no admin backdoor; matches personal-content privacy. | Owner may be unavailable; no emergency admin override. |
| **B. Owner + `OWNER`/`ADMIN` always** | Admins can share/unshare any resource. | Operational flexibility. | Admin can expose or hide private content; violates the spirit of D-02a. |
| **C. Any active member for `WORKSPACE` resources** | Shared library decides sharing. | Collaborative. | Any member can unshare others’ work; too risky. |
| **D. Approval workflow** | Owner requests; admin approves. | Strong control. | No workflow exists; blocks L1. |

#### Recommendation

**Option A.** Only the owner may change scope. For an unowned `WORKSPACE` resource, `OWNER`/`ADMIN` may change scope or assign an owner. `OWNER`/`ADMIN` cannot change the scope of a resource owned by someone else, and cannot read `PRIVATE`/`TASK_PARTICIPANTS` content to decide. Scope changes require an explicit confirmation and an impact summary, and emit an audit event with from/to scope.

`OWNER`/`ADMIN` may archive a `WORKSPACE` resource for governance; archive is not a scope change and must not be used to bypass ownership.

#### Advantages and disadvantages of the recommendation

**Advantages:** no admin privacy backdoor; owner controls sharing; auditable; consistent with D-02a.  
**Disadvantages:** no emergency admin action if an owner is unavailable; owner departure requires the separate policy in `LIB-L0-02D`.

#### Security and tenant-isolation implications

- Scope is server-side state; never accept a client-supplied scope for a read.
- A scope change is an access-boundary change: emit audit, invalidate any cached authorization, and ensure list/search/counts reflect it immediately.
- No cross-Workspace scope change; the resource’s `workspaceId` is immutable in L1.

#### Data-model implications

- `LibraryResource.accessScope` plus audit records.
- No per-user ACL table. The three scopes are the only sharing model.
- Scope transitions are covered in `LIB-L0-03D`.

#### Migration implications

- Existing resources backfill `WORKSPACE`.
- No scope-change history exists before L1; new history starts at implementation.

#### Dependencies on approved decisions

- `D-02a`, `D-08`, `D-07`.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-02C`).

---

### LIB-L0-02D — Owner departure

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

A resource owner may leave the Workspace, be removed, be disabled, or delete their account. `PRIVATE` content has no other reader; `TASK_PARTICIPANTS` content may still be needed by the task; `WORKSPACE` content is shared. D-11 requires retaining attribution and not cascade-deleting contributions.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Per-scope departure policy** | `WORKSPACE`: retain unowned, admin can assign steward. `PRIVATE`: archive, no transfer. `TASK_PARTICIPANTS`: retain for qualifying participants; admin may assign only a qualifying participant. | Protects privacy; preserves shared work; no automatic exposure. | Orphaned private storage; task resource can become ownerless; user must plan. |
| **B. Auto-transfer everything to `OWNER`/`ADMIN`** | Admins inherit ownership. | No orphans. | Exposes private content; violates D-02a; admins may not want it. |
| **C. Archive every resource on owner departure** | Uniform retirement. | Simple. | Breaks shared `WORKSPACE` work; task participants lose access unnecessarily. |
| **D. Delete personal resources** | Remove on departure. | No orphans. | Conflicts with D-11/D-26; destroys attribution and dependencies. |

#### Recommendation

**Option A**, with these rules:

1. **`WORKSPACE`:** resource remains active and readable by all members. `ownerId` becomes `NULL` via `SET NULL`; `ownerNameSnapshot` is retained. `OWNER`/`ADMIN` may assign a new owner from active members. No content changes.
2. **`PRIVATE`:** resource is automatically archived (`state = ARCHIVED`, `archivedAt` set); `ownerId` becomes `NULL`; snapshot retained. No automatic transfer; no admin read; no deletion. It remains subject to D-26 if dependencies exist. The owner may transfer before leaving; after departure, transfer is not possible without the owner’s consent, so archive is the safe fate.
3. **`TASK_PARTICIPANTS`:** resource remains in its scope. `ownerId` becomes `NULL`; snapshot retained. Current qualifying task participants continue to have access while the references and assignments remain valid. `OWNER`/`ADMIN` may assign a new owner only to an active member who is already a qualifying participant; otherwise archive it. This avoids widening access to a non-participant.
4. **Account deletion** follows the same rules; `ownerId` is nulled. Do not delete the user’s contributions or reference history.
5. **Rejoining** does not automatically restore ownership; ownership is not re-derived. If the resource is still unowned, an authorized transfer may restore stewardship.

#### Advantages and disadvantages of the recommendation

**Advantages:** preserves privacy; no automatic admin access; keeps shared/task work usable; aligns with D-11.  
**Disadvantages:** private resources can become inaccessible storage; task resources can be ownerless; admin cannot “rescue” private content; users need to transfer before leaving.

#### Security and tenant-isolation implications

- A departed user’s `ownerId` must not grant access after membership removal. Every access check requires an ACTIVE membership, even if `ownerId` still points at the user.
- Admin assignment of a `TASK_PARTICIPANTS` resource must verify the new owner is already a qualifying participant; otherwise it would widen access.
- No cross-Workspace transfer.

#### Data-model implications

- `ownerId` nullable with `ON DELETE SET NULL`; `ownerNameSnapshot` retained.
- `state`/`archivedAt` for the `PRIVATE` archive.
- Audit event for departure handling and ownership assignment.
- No cascade deletion of resources or references.

#### Migration implications

- Backfilled unowned resources are already handled by `LIB-L0-02A`.
- No departure data exists to migrate; tests must cover leave, removal, disable, and account deletion.

#### Dependencies on approved decisions

- `D-11`, `D-02a`, `D-26`.
- `LIB-L0-02A` ownership.
- `LIB-L0-03B`/`03C` scope semantics.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-02D`).

---

### LIB-L0-03A — `WORKSPACE` access semantics

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.** The read half confirms an already-approved constraint; the write/curation rules are now approved.
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

`WORKSPACE` is the default and the existing behavior for saved papers. The product must state read and write rights precisely, including archived Workspaces and archived resources.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. All ACTIVE members read; owner/`OWNER`/`ADMIN` curate core metadata; any member curates Topics** | Shared library with narrow metadata control. | Matches approved Workspace visibility and existing curation; simple. | Shared content is visible to every member; no per-team partition. |
| **B. All members read and write everything** | Fully wiki. | Maximum collaboration. | Vandalism; weak accountability. |
| **C. Role-restricted read** | Only certain roles read. | Tighter. | Contradicts the approved “all authorized members” Workspace scope; needs a new role model. |

#### Recommendation

**Option A.**

- Any ACTIVE member of the resource’s Workspace may list, read metadata, read the document, search within it, and see it in authorized retrieval.
- Any ACTIVE member may add/remove Topic links, consistent with existing paper curation.
- Owner or `OWNER`/`ADMIN` may edit the editable core metadata (description in L1; title is `Paper`-derived for paper-backed resources), archive/restore, and transfer ownership (subject to `LIB-L0-02B`/`02C`).
- An ARCHIVED Workspace is read-only for all scopes; reads remain allowed according to scope, writes are denied.
- An ARCHIVED resource remains readable according to its scope but is hidden from default lists and is read-only except restore.
- `WORKSPACE` is the default for backfill and new resources unless the creator explicitly chooses otherwise.

#### Advantages and disadvantages of the recommendation

**Advantages:** preserves the approved Workspace-wide library; no new role model; matches existing collaboration.  
**Disadvantages:** no team-level partition inside a Workspace; every member sees every `WORKSPACE` resource; Topic edits are open to all members.

#### Security and tenant-isolation implications

- Membership is the boundary; no public route, no cross-Workspace row, no client-supplied Workspace id.
- `WORKSPACE` read access does not imply `PRIVATE`/`TASK_PARTICIPANTS` access.
- Archived Workspace must reject writes at the service layer, not just hide UI.

#### Data-model implications

- `LibraryResource.accessScope = WORKSPACE` default.
- No per-user grant table.
- State/archivedAt for resource archive; existing Workspace status for archived Workspace.

#### Migration implications

- All existing papers backfill `WORKSPACE`.
- No behavior change until the access predicate is composed; after composition, existing `WORKSPACE` papers remain readable by all members.

#### Dependencies on approved decisions

- Approved Workspace scope.
- `D-07`, `D-09`, `D-20` (archive semantics by analogy, not automatic extension).

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 (`LIB-L0-03A`); the read rule confirms an existing approved constraint, and the write/curation rules are now approved.

---

### LIB-L0-03B — `PRIVATE` access semantics

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

`PRIVATE` must have precise meaning for a Workspace-owned resource. The product must decide whether admins can access it, whether it can be attached to shared Tasks/Projects, and how it interacts with the global `Paper` identity.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Owner-only; no admin override; not attachable to shared containers** | Strict personal resource. | Strong privacy; simple; consistent with D-02a. | Cannot collaborate without changing scope; admin cannot help. |
| **B. Owner + `OWNER`/`ADMIN`** | Admin can read/manage. | Operational support. | Violates D-02a; admins can read private research. |
| **C. Owner + explicit per-user delegates** | Share with named users. | Flexible. | Introduces a fourth access model; no delegate model in L1. |
| **D. Owner-only but attachable to Tasks/Projects** | Reference without granting access. | Flexible pointer. | Other participants see a reference they cannot open; metadata leak or dead-end UX. |

#### Recommendation

**Option A**, with these rules:

1. Only the owner (an ACTIVE member) may list, read metadata, read the document, search within it, or ask about it.
2. `OWNER`/`ADMIN` get **no** automatic read access and no metadata visibility. This mirrors D-02a.
3. A `PRIVATE` resource cannot receive a new Task or Project reference. To use it in shared work, the owner must explicitly change scope to `WORKSPACE` or `TASK_PARTICIPANTS` first. References created before a narrowing transition are retained as non-granting history under `LIB-L0-03D`; they must not be used to infer access. The same principle applies to existing disclosure paths: an existing `WorkspacePaper.projectId` filing is not a new reference and is retained, but it must be access-filtered; and a `PRIVATE` paper-backed resource must not be submitted as a shared `TaskDeliverable` `PAPER` anchor without an explicit scope change.
4. A `PRIVATE` resource is excluded from general library lists, search, counts, Topic pages, project pages, retrieval scopes, activity feeds, and suggestions for everyone except the owner.
5. `PRIVATE` protects the Workspace resource, its catalog metadata, private bytes, annotations, and derived content. It does not make a globally public `Paper`’s public copy secret. If the paper is available through a conference/researcher catalog or public source, that public copy remains outside the resource’s privacy boundary.
6. Existing Workspace annotations on the same paper become inaccessible to others when the resource is made `PRIVATE`; they are not deleted. If the resource is re-shared, they become visible again according to their own visibility.
7. Content already copied into reports, findings, citations, or messages is governed by those artifacts; narrowing scope cannot retract it. The UI must warn about this.

#### Advantages and disadvantages of the recommendation

**Advantages:** strong, understandable privacy; no admin backdoor; no dead shared references; consistent with D-02a.  
**Disadvantages:** no collaboration without a scope change; no delegate sharing; admin cannot recover a departed owner’s private resource; public-paper caveat may surprise users.

#### Security and tenant-isolation implications

- The owner check must be combined with ACTIVE membership; a departed owner has no access.
- No existence leak: unauthorized direct access returns 404; lists/counts exclude the resource.
- `PRIVATE` must be enforced on the saved-paper surfaces in §3, not only `/library`.
- `PRIVATE` paper-backed content must not be served from a public object URL or a cached public route.

#### Data-model implications

- No new table; `accessScope = PRIVATE`.
- Reference tables must reject `PRIVATE` resources (service validation; optionally a database trigger).
- Existing annotations/comments/topics remain on `WorkspacePaper`; access filtering is applied at read time.

#### Migration implications

- No existing resources are `PRIVATE`; all backfill `WORKSPACE`.
- Making an existing paper `PRIVATE` is an explicit owner action with a warning and audit.
- The access-composition work in §3 is a prerequisite for activating `PRIVATE` for paper-backed resources.

#### Dependencies on approved decisions

- `D-02a`, `D-06c`, `D-22`, `D-07`.
- `LIB-L0-03D` scope transitions.
- `LIB-L0-05A`/`05B` reference restrictions.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-03B`).

---

### LIB-L0-03C — `TASK_PARTICIPANTS` access semantics

**Status:** **APPROVED WITH MODIFICATION (Product Owner, 2026-11-30).** The eligible set is modified to include **Task Manager**; see the modification block below. This decision remains unavailable for activation until L1b is implemented and verified.
**Authority:** Product Owner
**Required for L1:** Yes, but **L1b only**; `TASK_PARTICIPANTS` must remain unavailable in L1a.

> **Product Owner modification (2026-11-30).** The eligible access set for each active referenced Task is exactly:
>
> `Task Creator ∪ Current Active Assignees ∪ Task Manager`
>
> The Task Manager retains access even when neither the Task Creator nor an Assignee. Reviewers, Approvers, and Project members do **not** gain access merely by holding those roles. Access is evaluated dynamically at request time; membership, assignment, Task Manager, reference, or task-archive changes revoke access immediately.
>
> **Interpretation for review:** because the eligible set is stated exhaustively, Workspace `OWNER`/`ADMIN` are eligible only if they independently satisfy Creator, Active Assignee, or Task Manager. They do not gain access by role alone. If the intent is that role-only `OWNER`/`ADMIN` should always be included, that requires an explicit clarification; it is not assumed here.

#### Problem

`TASK_PARTICIPANTS` is approved as a scope name; its electorate is now approved with the Task Manager modification. The product must define who qualifies, how multiple Task associations combine, what happens on membership/assignment/manager changes, what happens when references are removed, and how access is revoked. This decision must not assume that a future task approval/review electorate defines resource access.

> **Explicit non-assumption.** Task participants are **not** reviewers, approvers, or an approval electorate. If P4-T06 or a later workflow introduces reviewers/approvers, they do **not** gain resource access by implication. The Task Manager is an explicit manager principal, not a reviewer/approver role. The task creator is included as the steward of the task’s working context, not because of an electorate. Adding reviewers/approvers to `TASK_PARTICIPANTS` requires a separate explicit decision.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Task creator + current active assignee(s) + Task Manager** | The people accountable for and managing the task. | Narrow; uses existing P4 task/assignment model plus an explicit manager principal; no broad role grant; auditable. | Requires an explicit Task Manager representation in L1b; creator/manager may not be doing the work; reviewers/commenters excluded; single-assignee limitation today. |
| **B. Current active assignee(s) only** | Only the person(s) assigned. | Narrowest. | Creator who attaches the resource may lose access; unassigned task has no participant. |
| **C. Creator + assignee(s) + general explicit participant grants** | Add a `TaskParticipant` model for arbitrary grants beyond creator/assignees/manager. | Flexible. | New model, new UI, new revocation surface; not needed for L1b. |
| **D. All members who can read the Task** | Task visibility is Workspace-wide today. | No new rule. | Equivalent to `WORKSPACE`; defeats the scope. |
| **E. Project members / task viewers** | Derive from Project membership. | Broad collaboration. | Project access is Workspace membership (ADR-005); also equivalent to `WORKSPACE`; not task-specific. |

#### Recommendation

**Option A as modified by the Product Owner** for L1b, with the following rules. These rules are a package; the Product Owner approved them with the Task Manager modification.

**Definition**

1. A **qualifying task** is a `ResearchTask` in the resource’s Workspace that:
   - has an active `LibraryResourceTask` reference to the resource (`removedAt IS NULL`);
   - is not archived (`archivedAt IS NULL`);
   - is not hard-deleted (L1 does not hard-delete tasks).
2. A **task participant** for a qualifying task is:
   - the task creator (`ResearchTask.createdById`) while that user is an ACTIVE Workspace member; or
   - a current active assignee: a `TaskAssignment` row with `removedAt IS NULL`, `assigneeMembershipId IS NOT NULL`, an ACTIVE membership, and that membership belongs to the viewer; or
   - the **Task Manager**: the member explicitly designated to manage the task, while that user is an ACTIVE Workspace member. The Task Manager is included even when they are neither the creator nor an assignee.
3. The eligible set is exhaustive: `Creator ∪ Active Assignees ∪ Task Manager`. Workspace `OWNER`/`ADMIN`, reviewers, approvers, project members, task viewers, commenters, and deliverable submitters do **not** gain access merely by role. `OWNER`/`ADMIN` are eligible only if they independently satisfy one of the three roles.
4. The current schema has no first-class `TaskManager` field. L1b must add an explicit Task Manager representation (recommended: a `TaskManager` association with one active manager per Task, soft-removed history, and name snapshots, mirroring `TaskAssignment`). Do not equate Task Manager with reviewer/approver or project membership. If the Product Owner intends multiple managers, treat the manager set as a set; the access semantics do not change.
5. Today the model permits at most one active assignee (P4-T02 implements it; multi-assignee is deferred by D-05b). The resolver must treat assignments as a set so a future approved multi-assignee model does not change the access semantics.
6. The resource owner is always eligible for read access (subject to ACTIVE membership), even if not a task participant.

**Multiple Task associations**

7. Access is the **union** of qualifying tasks, not the intersection. A viewer who qualifies through at least one active referenced task has access. Qualifying through several tasks grants no additional rights.
8. If one reference is removed or one task is archived, access continues through any other qualifying task. If no qualifying task remains, only the owner retains access (see `LIB-L0-04B` clarification: the stored scope remains `TASK_PARTICIPANTS`).
9. Adding a second Task reference to a `TASK_PARTICIPANTS` resource **widens access** to the second task’s participants (creator, active assignees, and Task Manager). This is an access-granting action and must require the resource owner (or an authorized resource editor) plus task edit authority, with an audit event and a clear warning. A task participant who can read the resource cannot unilaterally widen it unless they are also the owner/authorized editor.

**Task lifecycle and changes**

10. `DONE` and `CANCELLED` statuses do **not** by themselves revoke access. The task still exists historically; participants may still need the resource for reports or follow-up.
11. Archiving a task (`archivedAt` set) **does** revoke access through that task, because archive is an explicit retirement signal. The reference row is retained as history and does not grant access. Other qualifying tasks may still grant access.
12. Restoring an archived task restores access through its active reference, provided the reference was not removed and the viewer still qualifies.
13. Reassigning a task is immediate: the previous active assignee loses access at commit; the new active assignee gains it. Historical assignments never grant access.
14. Changing the Task Manager is immediate: the previous manager loses access at commit; the new manager gains it. Historical manager assignments never grant access.
15. Membership removal, disablement, or account deletion is immediate: the user loses all `TASK_PARTICIPANTS` access even if a `TaskAssignment`, `TaskManager`, or `ResearchTask.createdById` still points at them. The existing P4 trigger that closes active assignments remains authoritative; the Task Manager assignment must be closed or invalidated on membership removal as well.
16. Rejoining the Workspace restores access only if the user is again an ACTIVE member and independently qualifies through a current assignment, current Task Manager role, or task-creator role. Rejoining does not restore historical assignment or manager rights.

**Reference removal and revocation**

17. Removing a Task reference is a soft removal (`removedAt`, `removedById`, `removedByNameSnapshot`); it immediately stops granting access through that task and is retained in history. Re-adding creates a new reference row (see `LIB-L0-05C`).
18. Removing the last active reference does **not** change the stored scope or metadata. The resource remains `TASK_PARTICIPANTS` with zero participants; authorization falls back to owner-only. The owner is prompted to archive, change scope, or add a reference. No automatic downgrade to `PRIVATE` or `WORKSPACE`; no metadata rewrite.
19. Creating a resource directly as `TASK_PARTICIPANTS`, or changing scope to it, requires at least one active Task reference at that moment. Otherwise reject with a clear validation error.
20. There is no per-user “revoke participant” action in L1b because the eligible set is derived from task roles. Revocation is derived from membership, assignment, Task Manager, task archive, reference removal, or scope change. A future explicit participant model would add its own revocation.

**Exclusions**

21. Reviewers, approvers, project members, task viewers, task commenters, deliverable submitters, and `OWNER`/`ADMIN` who do not independently hold Creator, Active Assignee, or Task Manager status do **not** grant access. Project references never grant access.
22. No Qdrant payload, cached search result, Agent memory, or client-supplied list may bypass the resolver. PostgreSQL is the authorization source.

#### Advantages and disadvantages of the recommendation

**Advantages:** narrow and explainable; uses existing P4 task/assignment records plus one explicit manager principal; no broad role grant; immediate fail-closed revocation; union is usable for multi-task work; owner never loses access to their own resource.  
**Disadvantages:** requires a new Task Manager representation in L1b; creator/manager may not be actively doing the work; reviewers/commenters are excluded; single-assignee limitation may be too narrow for some teams; archiving a task revokes access even though history remains; a resource can become owner-only after the last reference is removed.

#### Security and tenant-isolation implications

- Every check starts with ACTIVE Workspace membership; a task/reference from another Workspace is impossible via composite FKs and must also be rejected in the resolver.
- The resolver must join `LibraryResourceTask` to `ResearchTask`, `TaskAssignment`, and the Task Manager assignment with `workspaceId` in every predicate. Do not trust a task id supplied by the client.
- Task Manager is an explicit principal, not a role inferred from reviewer/approver/project membership. Do not grant access to `OWNER`/`ADMIN` merely by role.
- Union semantics can widen access when a reference is added. Treat reference creation on a `TASK_PARTICIPANTS` resource as a security-sensitive action with confirmation and audit.
- Task archive/restore, assignment changes, Task Manager changes, and membership changes must not leave stale grants in any cache. Prefer request-time evaluation; if a cache is introduced, invalidate on the same transaction.
- Denial is `404`/empty, not `403` with existence details. Counts, snippets, and suggestions must exclude unauthorized resources.

#### Data-model implications

- L1b adds an explicit Task Manager representation. Recommended: `TaskManager` (or `TaskManagerAssignment`) with `workspaceId`, `taskId`, `managerId?`, `managerMembershipId?`, `managerNameSnapshot`, `assignedById?`, `assignedByNameSnapshot`, `createdAt`, `removedAt?`, `removedById?`, `removedByNameSnapshot?`; one active manager per Task via partial unique index, history preserved. If the Product Owner intends multiple managers, the partial unique index is removed and the resolver reads a set.
- The resolver reads:
  - `LibraryResource.ownerId`, `workspaceId`, `accessScope`, `state`;
  - `LibraryResourceTask` active rows;
  - `ResearchTask.createdById`, `archivedAt`;
  - `TaskAssignment.assigneeId`, `assigneeMembershipId`, `removedAt`;
  - Task Manager `managerId`/`managerMembershipId`, `removedAt`;
  - `WorkspaceMembership.status`.
- Indexes: `LibraryResourceTask(workspaceId, resourceId, removedAt)`, `LibraryResourceTask(workspaceId, taskId, removedAt)`, `TaskAssignment(workspaceId, taskId, removedAt)`, `TaskManager(workspaceId, taskId, removedAt)`, `ResearchTask(workspaceId, id)` (already unique).
- Do not overload `TaskAssignment`, `TaskDeliverable`, or reviewer/approver records as the Task Manager.

#### Migration implications

- L1a: no `TASK_PARTICIPANTS` activation; no Task Manager data required.
- L1b: add the Task Manager table/field with an additive migration; no backfill of participant grants is needed because no `TASK_PARTICIPANTS` resources exist before L1b.
- Tests must cover: creator-only, assignee-only, manager-only, creator+assignee+manager, multiple tasks (union), task archive/restore, reassignment, manager change, membership removal, reference removal, last-reference owner-only fallback with preserved scope, and cross-Workspace denial.

#### Dependencies on approved decisions

- P4-T01 `ResearchTask`, P4-T02 `TaskAssignment`; single-active assignment is implemented, and multi-assignee is `DEFERRED` by `D-05b` (do not invent it here).
- Task Manager representation is an L1b technical design; it must be approved by engineering before L1b implementation.
- `D-11` attribution and departure.
- `D-47` server-side authorization direction.
- `LIB-L0-05A`/`05C` references.
- No dependency on T3-2/T3-3 or Agent/Qdrant.

#### Product Owner approval required?

**No further Product Owner approval** for the access set: it is approved with the Task Manager modification recorded above. The Task Manager *representation* (explicit assignment table vs another model) is an engineering design within L1b; if it changes the eligible set, that would require a new Product Owner decision. `TASK_PARTICIPANTS` remains unavailable until L1b is implemented and verified.

---

### LIB-L0-03D — Scope transitions and revocation

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

Scope changes can widen or narrow access. References, annotations, citations, and cached views may exist. The product must define transitions, warnings, and revocation behavior without silently deleting history.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Owner-only, audited, allow narrowing with confirmation and neutral “unavailable” rendering** | Flexible owner control. | Owner can respond to privacy needs immediately; history retained. | Requires careful access-filtered UI; a reference’s existence may be inferable. |
| **B. Block narrowing while active references exist** | Require references removed first. | No stranded references or existence hints. | Owner cannot urgently privatize; depends on task/project editors to remove references. |
| **C. Admin approval for narrowing** | Governance gate. | Oversight. | Slow; admin may see private metadata; not needed for L1. |
| **D. Auto-remove references on narrowing** | Cleanup. | No stranded refs. | Destroys history; violates reference independence; surprising. |

#### Recommendation

**Option A**, with these rules:

1. Only the owner (or `OWNER`/`ADMIN` for an unowned `WORKSPACE` resource) may change scope. Every transition is audited with actor, timestamp, from/to, and a reason/confirmation flag.
2. Any transition to `TASK_PARTICIPANTS` requires at least one active Task reference at that moment; otherwise reject.
3. `WORKSPACE` → `PRIVATE` or `TASK_PARTICIPANTS` is a narrowing action. The UI must list the impact: who loses access, which active Task/Project references exist, and that already-copied citations/report text cannot be retracted. The owner must confirm.
4. Active Task/Project references are **retained** on narrowing. They do not grant access to the narrowed resource. Task/Project views must render a neutral “resource unavailable” state to viewers who cannot read it, without title, category, owner, snippet, or count. Do not show a placeholder to viewers who never had access; hide the row entirely for them.
5. `PRIVATE` → `WORKSPACE` or `TASK_PARTICIPANTS` is a widening action. It requires explicit confirmation and audit. It does not automatically expose personal annotations whose own visibility is `PERSONAL`; those remain author-only.
6. `TASK_PARTICIPANTS` → `WORKSPACE` widens to all active members. `TASK_PARTICIPANTS` → `PRIVATE` narrows to the owner. Both require confirmation/audit.
7. Removing a reference immediately re-evaluates access. If the last active Task reference to a `TASK_PARTICIPANTS` resource is removed, authorization falls back to the owner only; the stored `accessScope` remains `TASK_PARTICIPANTS` and metadata is unchanged. No automatic `PRIVATE` transition. The owner sees a prompt to archive, change scope, or add a reference. `WORKSPACE`/`PRIVATE` access is unaffected by reference removal.
8. Archiving a resource does not revoke read access; it makes the resource read-only and hides it from default lists. Restoring re-enables writes for the owner/authorized editors.
9. Archiving a Workspace makes all scopes read-only; it does not delete resources or change scope.
10. No transition deletes references, annotations, comments, reading state, citations, reports, findings, or historical versions. D-26 applies.
11. Denial after narrowing is `404`/empty. No existence oracle through counts, search suggestions, or error differences.

#### Advantages and disadvantages of the recommendation

**Advantages:** owner can privatize immediately; history is retained; no silent deletion; no auto-scope surprises.  
**Disadvantages:** active references can become inaccessible; authorized viewers may see an “unavailable” placeholder (a limited existence hint); UI must carefully filter metadata; owner must understand the impact warning.

#### Security and tenant-isolation implications

- Narrowing is a security boundary change; audit and cache invalidation are mandatory.
- A neutral placeholder must not include the resource title, category, owner, snippet, or reference counts. If even existence is unacceptable, choose Option B.
- Already-copied content is outside the boundary; the warning must be explicit so users do not overestimate privacy.
- No cross-Workspace transition.

#### Data-model implications

- `accessScope`, `state`, `archivedAt`.
- Audit event table/record; no per-user ACL.
- Reference rows remain; access filtering is read-time.

#### Migration implications

- Existing resources are `WORKSPACE`; no transition history exists before L1.
- New audit history starts at implementation.

#### Dependencies on approved decisions

- `LIB-L0-03A`/`03B`/`03C`.
- `D-02a`, `D-08`, `D-26`.
- `LIB-L0-05C` reference history.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-03D`). Option A was selected; Option B was not adopted.

---

### LIB-L0-04A — Archive versus delete

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

The Library needs a retirement action. Hard deletion can destroy documents, versions, annotations, references, and citations. The product must decide what is offered in L1 and what an archived resource means.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Archive only in L1; hard delete blocked** | Archive hides from default lists, keeps data, read-only per scope. | Safe; reversible; preserves provenance; aligns with D-20/D-26. | Storage grows; no way to remove mistakes permanently. |
| **B. Archive plus hard delete when no references** | Delete truly unreferenced resources. | Cleanup. | Still risks annotations/citations/versions not counted as references; requires a dependency audit and lifecycle policy. |
| **C. Hard delete with cascade** | Delete resource and children. | Simple cleanup. | Violates D-26; destroys collaboration history; unacceptable. |
| **D. No retirement at all** | Only hide via filters. | No data loss. | Clutter; no explicit lifecycle. |

#### Recommendation

**Option A.** Archive is the only user-facing retirement in L1.

- Archive sets `state = ARCHIVED` and `archivedAt`. It is hidden from default library lists/search but remains readable according to its scope, read-only, and restorable by the owner or `OWNER`/`ADMIN` (for `WORKSPACE`).
- For paper-backed resources, archive must be synchronized with `WorkspacePaper.state = archived` in the same transaction, so the old paper library and the new Library do not disagree. Restore synchronizes back to `visible`. This is a technical consistency rule, not a second lifecycle.
- No hard-delete API/UI in L1. Hard delete, legal erasure, Workspace deletion, and purge remain future lifecycle-policy decisions under D-26. Do not cascade-delete `Paper`, `WorkspacePaper`, `Document`, `DocumentVersion`, `PaperFile`, extraction, annotations, or citations.
- Removing a paper from the library through the existing remove flow archives it; it does not hard-delete the resource.

#### Advantages and disadvantages of the recommendation

**Advantages:** no irreversible loss; simple mental model; preserves D-26 dependencies; matches D-20’s “archive is completion, not deletion.”  
**Disadvantages:** storage grows; users cannot permanently remove a mistaken upload in L1; “archive” may be mistaken for “delete” in the UI unless labeled clearly.

#### Security and tenant-isolation implications

- Archived resources remain subject to the same access scope; archive is not a privacy change.
- Archiving a Workspace remains read-only; no cross-tenant cascade.
- No public archive URL or unauthenticated file route.

#### Data-model implications

- `LibraryResource.state` (`ACTIVE`/`ARCHIVED`) and `archivedAt`.
- No delete cascade on resource-related FKs.
- For paper-backed resources, keep `WorkspacePaper.state` synchronized; do not create a second independent archive flag that can drift.

#### Migration implications

- Backfill `state` from `WorkspacePaper.state`: visible → `ACTIVE`, archived → `ARCHIVED`.
- No delete migration.
- Restore/archive behavior must be tested for paper-backed synchronization.

#### Dependencies on approved decisions

- `D-20` archived Project semantics (by analogy; not automatic extension).
- `D-26` retention.
- `LIB-L0-04B` reference interactions.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-04A`).

---

### LIB-L0-04B — References and lifecycle interactions

**Status:** **APPROVED WITH CLARIFICATION (Product Owner, 2026-11-30).** Last-reference removal preserves stored scope/metadata and applies an owner-only authorization fallback; it does not transition to `PRIVATE`. See the clarification block below.
**Authority:** Product Owner
**Required for L1:** Yes

> **Product Owner clarification (2026-11-30).** Removing the last valid Task/Project reference must **not** automatically change the Resource's stored Scope or metadata. Apply the owner-only access fallback while preserving the original Scope value. This must not trigger an automatic transition to `PRIVATE`.
>
> Precise scope: the fallback applies to access that is reference-derived — currently only `TASK_PARTICIPANTS`. When its last active Task reference is removed, authorization falls back to the owner only, while `accessScope` remains `TASK_PARTICIPANTS`. `WORKSPACE` and `PRIVATE` are not reference-derived and are unaffected by reference removal. Project references never grant access and cannot keep `TASK_PARTICIPANTS` access alive.

#### Problem

What happens when a resource has active Task/Project references and is archived, when references are removed, or when a task/project is archived? The product must avoid implicit deletion and implicit access changes.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. References never block archive; removing references never deletes/archives; last reference leaves owner-only authorization with stored scope preserved** | Independent lifecycle. | Predictable; preserves work; no surprise deletion; no silent scope/metadata rewrite. | Can leave archived/stale references; owner must clean up; UI must distinguish stored scope from effective access. |
| **B. Block archive while references exist** | Require cleanup. | Forces intentional references. | Archive is often used for cleanup; blocking is annoying. |
| **C. Auto-remove references on archive** | Clean association. | Tidy. | Destroys history and attribution. |
| **D. Auto-archive resource when last reference removed** | Cleanup. | No orphan. | Resource may still be valuable independently; violates independence. |

#### Recommendation

**Option A**, with these rules:

1. Archiving a resource is allowed with active Task/Project references. References remain and are marked with the archived state. Referenced resources are hidden from default lists but remain readable according to scope; task/project views show an “archived” badge.
2. Removing a reference never archives or deletes the resource. The resource remains active and independently useful.
3. Removing the last active Task reference from a `TASK_PARTICIPANTS` resource does **not** change the stored `accessScope` or metadata. Authorization falls back to the owner only (owner must be an ACTIVE member); the stored value remains `TASK_PARTICIPANTS`. If the owner is null/departed, no one is eligible; apply `LIB-L0-02D`. The owner is prompted to archive/change scope/add a reference. Do not auto-transition to `PRIVATE`, do not rewrite metadata, and do not display the resource as `PRIVATE` merely because no participant remains. Project references never grant access and cannot keep the scope active.
4. `WORKSPACE` and `PRIVATE` resources are not reference-derived. Removing a Task/Project reference from them has no effect on their access scope; `WORKSPACE` remains workspace-readable and `PRIVATE` remains owner-only.
5. Archiving a Task does not archive or delete the referenced resource. It does revoke `TASK_PARTICIPANTS` access through that task per `LIB-L0-03C`; the reference history remains.
6. Archiving a Project does not archive or delete the referenced resource. Project references never grant access. D-20's archived-Project retrieval semantics continue to apply to the Project itself; they do not automatically define Library resource access.
7. Task/Project hard deletion is not part of L1. If it is later introduced, it must not silently erase reference history; a separate retention decision is required.
8. No implicit `WORKSPACE` widening when a Task/Project is created, archived, or shared.

#### Advantages and disadvantages of the recommendation

**Advantages:** independent lifecycle; no surprise data loss; clear separation of archive from deletion; preserves attribution.  
**Disadvantages:** stale references can accumulate; archived resources may clutter task/project views; owner must act on zero-participant resources.

#### Security and tenant-isolation implications

- Archiving a resource must not widen access; it remains scoped.
- Task archive revocation must be immediate for that task; other references may still grant.
- Last-reference fallback is an authorization result, not a stored scope change. Do not rewrite `accessScope` or metadata; do not create a `PRIVATE` transition implicitly.
- Reference views must be access-filtered; a reference to a private/task-scoped resource must not expose metadata to unauthorized project/task viewers.
- The fallback must be evaluated at request time; no cached grant may keep a former participant authorized.

#### Data-model implications

- Reference rows retained on archive.
- Resource `state`/`archivedAt`.
- No auto-delete/auto-archive triggers.
- No trigger or service action may update `accessScope` on reference removal. If a UI needs to show “no active participants,” derive it from active references at read time; do not persist a derived scope.
- If a task/project hard delete is later allowed, use `ON DELETE RESTRICT` or a soft-delete/snapshot design; do not cascade history silently.

#### Migration implications

- No data migration; reference tables start empty.
- Existing `WorkspacePaper.projectId` filings are not converted into references (`LIB-L0-05B`).
- Tests must verify stored scope is unchanged after last-reference removal and that effective access is owner-only for `TASK_PARTICIPANTS`.

#### Dependencies on approved decisions

- `LIB-L0-03C`, `LIB-L0-05A`, `LIB-L0-05C`.
- `D-20`, `D-26`.
- Task/Project independence requirement.

#### Product Owner approval required?

**No further approval** — approved with the clarification recorded above. Implementation must preserve the stored scope and apply the owner-only fallback exactly as stated.

---

### LIB-L0-04C — Historical attribution

**Status:** **ENGINEERING SIGNED OFF (2026-11-30)** — implements approved D-11. No new Product Owner policy.
**Authority:** Engineering architecture; implements approved D-11
**Required for L1:** Yes

#### Problem

Owner, creator, and reference-history attribution must survive membership departure and user deletion without reassigning history or cascading deletes.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Immutable name snapshots + nullable user FKs (`SET NULL`)** | Follow D-11/P4-T07. | History survives; no impersonation; simple. | Duplicated names; no live profile updates. |
| **B. Live user join only** | Derive names from `User`. | Always current. | Breaks on deletion; loses attribution; violates D-11. |
| **C. Cascade delete rows** | Remove on user deletion. | Clean. | Destroys history; unacceptable. |

#### Recommendation

**Option A.**

- `LibraryResource.ownerNameSnapshot` is written once at assignment/backfill and never re-derived.
- Reference rows store `createdByNameSnapshot`, `removedByNameSnapshot` (and optional actor ids with `SET NULL`).
- Display “Former member” (localized) when the identity FK is null and no snapshot is available; never display an email.
- Do not reassign historical ownership or reference authorship to an active member.
- No cascade deletion of resources or references when a user is deleted.

#### Advantages and disadvantages

**Advantages:** consistent with D-11 and P4-T07; no data loss; no identity confusion.  
**Disadvantages:** names can become stale; storage duplication; no live profile link after deletion.

#### Security and tenant-isolation implications

- Snapshots are Workspace-scoped data; do not expose a former member’s current profile or email.
- No cross-Workspace identity resolution.

#### Data-model implications

- Name snapshot columns; nullable actor FKs with `SET NULL`.
- No cascade delete on resource/reference rows.

#### Migration implications

- Backfill owner snapshot from the importing member when available; otherwise a neutral label.
- No reference history exists before L1.

#### Dependencies on approved decisions

- `D-11` (approved) and the P4-T07 implementation pattern.

#### Product Owner approval required?

**No new Product Owner approval.** This implements D-11. Engineering sign-off is required; any departure policy change is `LIB-L0-02D` and does require Product Owner approval.

---

### LIB-L0-04D — Interaction with D-26 historical retention

**Status:** **ENGINEERING SIGNED OFF (2026-11-30)** — preserves approved D-26; no purge or deletion of retained dependencies. No new Product Owner policy.
**Authority:** Engineering architecture; implements approved D-26
**Required for L1:** Yes

#### Problem

A Library resource archive/delete must not destroy document versions, extraction outputs, chunks, citations, or other dependencies protected by D-26. The relationship between resource references and version dependencies must be stated.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Resource lifecycle is independent of version retention; hard delete blocked until dependencies removed; no purge** | Conservative D-26 alignment. | Protects provenance; no accidental loss. | Storage growth; no cleanup in L1. |
| **B. Cascade-delete versions with resource** | Cleanup. | Simple. | Violates D-26; destroys citations. |
| **C. Time-based purge** | Retention window. | Bounded storage. | Can delete live citations; D-26 forbids inventing a duration. |

#### Recommendation

**Option A.**

- Archiving or removing a Library resource must not delete `Paper`, `WorkspacePaper`, `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract`, extraction runs/pages/blocks, chunks, embeddings metadata, or citations.
- For Library resource hard deletion (future), active and historical Task/Project references, citations, reports, findings, notes, and other persisted artifacts are treated as dependencies. They must be explicitly removed before the resource becomes eligible for any lifecycle cleanup. This is consistent with D-26’s “include but not limited to” wording; it does not invent a purge policy.
- DocumentVersion retention remains governed separately by D-26 and pinned citation semantics (`D-25`, `D-32`). A resource archive does not make a version eligible for cleanup.
- No purge job, no retention duration, no legal-erasure workflow, and no Workspace-deletion mechanics are authorized by L1.

#### Advantages and disadvantages of the recommendation

**Advantages:** preserves provenance and live citations; no conflict with D-26; no destructive surprise.  
**Disadvantages:** storage growth; no deletion path in L1; future lifecycle work remains.

#### Security and tenant-isolation implications

- No cross-Workspace cleanup; all retention operations are Workspace-scoped.
- Deleting a resource must never orphan private bytes or allow another Workspace to claim them.
- Qdrant is not involved in L1; future derived-index deletion must follow PostgreSQL canonical state.

#### Data-model implications

- No changes to document/version/citation tables in L1.
- Reference rows are dependencies for resource deletion; their removal is soft and audited.
- No new purge flags.

#### Migration implications

- None in L1.
- Future hard-delete/erasure is a separate migration and policy gate.

#### Dependencies on approved decisions

- `D-25`, `D-26`, `D-32`.
- `D-06c`, `D-22`.

#### Product Owner approval required?

**No new Product Owner approval.** This is a D-26 alignment. Any actual purge/erasure policy would require a new Product Owner/legal decision.

---

### LIB-L0-05A — Reference cardinality

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

Can a resource be referenced by multiple Tasks and Projects? Can a Task/Project reference multiple resources? The answer determines the association schema and whether references can become ownership-like.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Many-to-many** | Any resource ↔ many Tasks/Projects; any Task/Project ↔ many resources; unique active pair. | Natural for research work; reusable resources; no duplication. | More rows; UI needs counts and filtering; access widening for `TASK_PARTICIPANTS` must be explicit. |
| **B. One Task/Project per resource** | A resource belongs to one context. | Simple. | Contradicts independent resource and reusable library; forces duplication. |
| **C. One resource per Task/Project** | A task has one working resource. | Simple. | Unrealistic; tasks often need several sources. |

#### Recommendation

**Option A.** Many-to-many references:

- `LibraryResourceTask` and `LibraryResourceProject` are association tables only.
- A resource may be referenced by any number of Tasks and Projects in its Workspace.
- A Task/Project may reference any number of resources.
- At most one **active** reference per `(workspace, resource, task)` and `(workspace, resource, project)` pair; historical removed rows may repeat (see `LIB-L0-05C`).
- References never copy content, create a `DocumentVersion`, transfer ownership, or change access by themselves. Only `TASK_PARTICIPANTS` derives access from Task references, and only under `LIB-L0-03C`.
- Project references never grant access.
- **Who may add/remove:** a Task reference may be added/removed by a task editor (task creator, `OWNER`/`ADMIN`, or current active assignee) who can read the resource. For a `TASK_PARTICIPANTS` resource, adding a reference is access-granting and additionally requires the resource owner or an authorized resource editor (see `LIB-L0-03C` rule 7). A Project reference may be added/removed by any active member who can read the resource, consistent with existing project curation; for `TASK_PARTICIPANTS`, the actor must be the owner or a qualifying participant. `PRIVATE` resources cannot receive new references; pre-existing references retained after a narrowing transition are non-granting history.
- Do not add new references to an archived Task or archived Project (consistent with D-20 and task-archive behavior); existing historical references remain.

#### Advantages and disadvantages of the recommendation

**Advantages:** matches independent Library resources; no duplicate documents; one resource can support several workstreams; simple association tables.  
**Disadvantages:** access widening on `TASK_PARTICIPANTS`; many-to-many UI complexity; reference cleanup discipline.

#### Security and tenant-isolation implications

- Composite FKs must include `workspaceId` on both sides; a cross-Workspace reference is impossible at the database boundary.
- References are not an authorization grant, except the explicit `TASK_PARTICIPANTS` derivation. Do not treat “referenced by my project” as read access.
- Reference counts and lists must be access-filtered.

#### Data-model implications

- `LibraryResourceTask(workspaceId, resourceId, taskId, ...)`.
- `LibraryResourceProject(workspaceId, resourceId, projectId, ...)`.
- Composite FKs to `LibraryResource(workspaceId, id)`, `ResearchTask(workspaceId, id)`, `Project(workspaceId, id)`.
- No content columns.

#### Migration implications

- New tables start empty.
- Do not backfill references from `WorkspacePaper.projectId` (`LIB-L0-05B`).
- Do not create references from `TaskDeliverable`; a deliverable is an output, not a working-context reference.

#### Dependencies on approved decisions

- Resource independence; Task/Project independence.
- `TaskDeliverable` remains output-only.
- `D-07` composite tenancy.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-05A`).

---

### LIB-L0-05B — `WorkspacePaper.projectId` relationship

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner
**Required for L1:** Yes

#### Problem

`WorkspacePaper.projectId` already files a paper into at most one Project (Phase 2 / T2-2). The new `LibraryResourceProject` reference is many-to-many. If both exist without clear semantics, the product has two competing project relationships.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Retain as distinct in L1: `projectId` = single home filing; `LibraryResourceProject` = many working references** | No data migration; clear labels. | Preserves approved Phase 2 behavior; low risk; no dual-write. | Two concepts to explain; potential confusion. |
| **B. Unify now: migrate `projectId` into `LibraryResourceProject` and retire the column** | One relationship. | Clean long-term model. | High-risk migration; changes Phase 2 pickers/retrieval/D-20; not needed for L1. |
| **C. Deprecate `projectId` now but keep reading it** | Stop new filings. | Gradual. | Two states; users lose existing filing behavior; unclear. |

#### Recommendation

**Option A.** Retain `WorkspacePaper.projectId` as the **single home-project filing** for paper-backed resources and keep the new `LibraryResourceProject` as **many working references**. Do not dual-write, auto-create references from filings, or auto-file from references.

- UI labels: “Filed in project” for `projectId`; “Referenced by projects” for `LibraryResourceProject`.
- A paper may be filed in Project A and referenced by Projects A and B; this is intentional but must be explained.
- `LibraryResourceProject` never changes `WorkspacePaper.projectId`.
- Project retrieval and project paper lists must apply the Library access predicate, because a filed paper may be `PRIVATE` or `TASK_PARTICIPANTS`.
- Revisit unification at L2 or later with an explicit migration: if approved, convert filings to references with a `kind`/`isPrimary` marker, preserve history, and retire `projectId` in one migration. Do not maintain two writable project relationships indefinitely.

#### Advantages and disadvantages of the recommendation

**Advantages:** preserves approved Phase 2 behavior; no risky migration; clear separation of “home filing” and “working reference”; L1 can ship sooner.  
**Disadvantages:** two project concepts; UI must educate; a paper can appear in different project contexts; future unification remains.

#### Security and tenant-isolation implications

- Existing `projectId` filing is not an access grant; but it is a discovery path. If a resource is `PRIVATE`/`TASK_PARTICIPANTS`, project views and retrieval must filter it.
- `LibraryResourceProject` must not leak metadata to project viewers who cannot read the resource.
- Composite FKs enforce same-Workspace Project/Resource.

#### Data-model implications

- Keep `WorkspacePaper.projectId`.
- Add `LibraryResourceProject`.
- No `projectId` column on `LibraryResource` in L1; the paper filing remains on `WorkspacePaper`.
- Future unification would add a reference kind/primary flag and migrate, not dual-write.

#### Migration implications

- No data migration in L1.
- Backfill resource rows without touching `projectId`.
- Project retrieval must be updated to filter by resource access.

#### Dependencies on approved decisions

- `D-20` archived Project semantics.
- Phase 2 / T2-2 project filing.
- `LIB-L0-03A`–`03C`.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 as recommended (`LIB-L0-05B`). The project-filing model is settled for L1.

---

### LIB-L0-05C — Reference removal history

**Status:** **ENGINEERING SIGNED OFF (2026-11-30)** — append-only soft reference history. No new Product Owner policy.
**Authority:** Engineering architecture
**Required for L1:** Yes

#### Problem

References can be added and removed repeatedly. The product needs history for attribution and audit, without duplicate active references and without destroying the ability to re-add.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Append-only soft removal; partial unique active pair; re-add creates a new row** | Full interval history. | Audit-friendly; re-add works; no lost attribution. | More rows; queries filter `removedAt IS NULL`. |
| **B. Hard delete; unique pair** | Simple. | Minimal rows. | Loses history; re-add indistinguishable; conflicts with D-11. |
| **C. Reactivate the same row** | Clear `removedAt` on re-add. | One row per pair. | Loses removal intervals and actor history. |

#### Recommendation

**Option A.**

- Columns: `createdAt`, `createdById?`, `createdByNameSnapshot`, `removedAt?`, `removedById?`, `removedByNameSnapshot?`.
- Partial unique index on `(workspaceId, resourceId, taskId) WHERE removedAt IS NULL`; same for project.
- Removing a reference sets `removedAt`/actor snapshot; it never hard-deletes the row through the application.
- Re-adding creates a new row, preserving the previous interval.
- Task/Project hard deletion is not supported in L1. If later introduced, use `RESTRICT` or a soft-delete/snapshot design so reference history is not silently cascaded.
- Reference history is visible to authorized users; it must not expose a resource title/metadata to someone who cannot read the resource.

#### Advantages and disadvantages

**Advantages:** complete history; re-add works; supports audit and attribution; no duplicate active references.  
**Disadvantages:** more rows; queries need partial indexes; “current references” require `removedAt IS NULL`.

#### Security and tenant-isolation implications

- History rows are Workspace-scoped; no cross-tenant reference.
- Access-filtered history: a user who cannot read the resource must not see its title in a removal log.
- Actor snapshots follow D-11.

#### Data-model implications

- Two association tables with history columns and partial unique indexes.
- No hard-delete cascade from Task/Project by default.

#### Migration implications

- New tables start empty.
- No backfill from `projectId` or `TaskDeliverable`.

#### Dependencies on approved decisions

- `D-11`, `D-08` audit.
- `LIB-L0-05A`.

#### Product Owner approval required?

**No new Product Owner approval.** This is the implementation of reference history. If the Product Owner wants hard-deleted reference history, that is a different product decision.

---

### LIB-L0-06 — Supported formats in L1

**Status:** **APPROVED (Product Owner, 2026-11-30) — as recommended.**
**Authority:** Product Owner for product scope; engineering for validation
**Required for L1:** Yes

#### Problem

The Library must state which formats L1 supports and which wait for the generalized document pipeline. Supporting non-paper formats now would require the L2 anchor and format-specific extraction/readers, which the assessment explicitly rejects as a parallel pipeline.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. PDF paper-backed only** | Existing upload/URL import; `PAPER` category only. | Reuses the existing pipeline; smallest attack surface; no new reader/extractor; unblocks L1. | No books/reports/datasets/documentation yet; no link-only records. |
| **B. PDF + external-link-only non-paper stubs** | Catalog records without bytes. | Early cataloging. | Dead-end UX; category/content inconsistency; still needs non-paper semantics; not a real document. |
| **C. PDF + EPUB/DOCX** | Add common document formats. | More useful. | Requires L2 anchor, extraction, reader, security review; blocks L1. |
| **D. All formats** | Broad import. | Maximum scope. | High risk; parallel pipeline; not authorized. |

#### Recommendation

**Option A — PDF paper-backed resources only in L1.**

**Supported in L1**

- `application/pdf` (validated by content, not only filename).
- Paper-backed upload and URL import through the existing path.
- Existing private byte storage and PDF reader/annotator.
- Scanned/image-only PDFs remain PDFs; OCR/page-aware extraction is Phase 3, not L1.

**Deferred to L2 (after the generalized `Document`/`DocumentVersion`/`PaperFile` anchor exists)**

- EPUB/MOBI and other e-book formats.
- DOCX/ODT/PPTX/XLSX/CSV and office documents.
- HTML, Markdown, plain text.
- Images (TIFF/PNG/JPEG) and image-only non-PDF documents.
- Audio/video.
- Archives/ZIP and dataset formats (Parquet/JSON/CSV bundles).
- Link-only catalog records with no bytes.
- Any non-paper category (`BOOK`, `TECHNICAL_REPORT`, `DATASET`, `DOCUMENTATION`, `OTHER`).

A non-PDF upload in L1 is rejected with a clear error. Do not create a global `Paper` just to hold a non-paper file, and do not create a `LibraryDocument`/`LibraryFile`.

#### Advantages and disadvantages of the recommendation

**Advantages:** no new parser/reader attack surface; reuses existing storage and reader; no L2 dependency; keeps L1 focused on paper-backed catalog/access/references.  
**Disadvantages:** the Library is not yet a general repository; users cannot catalog books/reports/datasets; link-only resources wait.

#### Security and tenant-isolation implications

- Fewer file parsers and previewers in L1; lower attack surface.
- Private bytes remain behind authenticated application routes; no public object URL.
- File-type validation must not trust the extension; use content sniffing and size limits.
- URL import retains existing SSRF protections.

#### Data-model implications

- No change to `PaperFile`/`Document` in L1.
- `PaperFile.contentType` remains paper PDF.
- L2 generalizes the anchor; L1 must not pre-create non-paper columns.

#### Migration implications

- None; existing PDFs remain valid.
- No format backfill.

#### Dependencies on approved decisions

- `D-06c` private bytes; `D-22` Workspace-owned representations.
- T3-1 schema; T3-2/T3-3 extraction substrate for L2.
- No second pipeline requirement.

#### Product Owner approval required?

**No further approval** — approved 2026-11-30 for the L1 format scope (`LIB-L0-06`). Engineering approves validation and storage details.

---

### LIB-L0-07 — Topic integration

**Status:** **ENGINEERING SIGNED OFF (2026-11-30)** — reuse `WorkspacePaperTopic` in L1; defer `LibraryResourceTopic` to L2. No new Product Owner policy.
**Authority:** Engineering architecture / data architecture
**Required for L1:** Yes

#### Problem

Papers already have canonical `Topic` links through `WorkspacePaperTopic`. The Library target needs Topic discovery for resources. Introducing `LibraryResourceTopic` in L1 would create a second taxonomy and a dual-write/backfill problem. The product must avoid a permanent second taxonomy.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Reuse `WorkspacePaperTopic` in L1; defer `LibraryResourceTopic` to L2** | Paper-backed resources read the existing links via `paperId`. | No second taxonomy; no migration; no dual-write; simplest L1. | Non-paper resources have no Topic links until L2; the target resource-generic link table is deferred. |
| **B. Introduce `LibraryResourceTopic` in L1 and dual-write** | New table plus old table. | Resource-generic early. | Permanent dual taxonomy risk; backfill; two writers; violates the requirement. |
| **C. Replace `WorkspacePaperTopic` in L1** | Migrate paper links to resource links now. | One target model. | High-risk migration during L1; changes existing Topic behavior; not needed for paper-backed. |

#### Recommendation

**Option A.** In L1:

- `LibraryResource` does not get its own Topic link table.
- Paper-backed Topic discovery joins `LibraryResource.paperId` → `WorkspacePaperTopic` → `Topic`.
- Topic filters, counts, and paper lists must apply the Library access predicate; a `PRIVATE`/`TASK_PARTICIPANTS` paper must not appear to unauthorized viewers.
- `Category` remains separate; do not use Topic as category.
- Legacy `WorkspacePaper.tags` remains legacy and is not expanded as a second taxonomy. Do not use `Label` as category.

At L2, when non-paper resources exist, introduce `LibraryResourceTopic` as the target and **replace** the paper link path with a one-time backfill and a single writer/read path. Do not dual-write. The L2 design must decide whether `WorkspacePaperTopic` is retired or retained as a compatibility view. Until then, no permanent second taxonomy.

#### Advantages and disadvantages of the recommendation

**Advantages:** one taxonomy in L1; no migration risk; no dual-write; preserves existing Topic behavior; access filtering is the only change.  
**Disadvantages:** `LibraryResourceTopic` is deferred; non-paper resources cannot be classified by Topic in L1 (they are deferred anyway); L2 carries the convergence work.

#### Security and tenant-isolation implications

- Topic links are Workspace-scoped; no cross-Workspace Topic.
- Access filtering on Topic pages is mandatory; otherwise a Topic page leaks a private paper’s existence.
- Counts and suggestions must exclude unauthorized resources.

#### Data-model implications

- No new Topic table in L1.
- `LibraryResource.paperId` is the join key for paper-backed resources.
- L2 adds `LibraryResourceTopic` and a migration/convergence plan.

#### Migration implications

- None in L1.
- L2 backfills existing paper Topic links into the resource link model; no dual-write period.

#### Dependencies on approved decisions

- Topic is canonical (R-05 naming).
- Category ≠ Topic.
- Resource independence.
- No permanent dual taxonomy requirement.

#### Product Owner approval required?

**No new Product Owner approval** for the technical reuse of the existing taxonomy. If the Product Owner wants Workspace-custom Topics or a different taxonomy behavior, that is a separate product decision and is not proposed here.

---

### LIB-L0-08 — L1 implementation boundary

**Status:** **APPROVED (Product Owner, 2026-11-30) for L1a planning; L1b approved in principle and remains unavailable until implemented and verified.** Implementation must not start until this updated gate is presented for final review.
**Authority:** Product Owner for launch scope and behavior; engineering for design
**Required for L1:** Yes

#### Problem

The Library needs an exact first implementation slice that (a) delivers paper-backed catalog, access, and references, (b) uses existing infrastructure, (c) does not create a non-paper parallel pipeline, (d) does not block T3-2/T3-3, and (e) does not begin Agent integration.

#### Options

| Option | Description | Advantages | Disadvantages |
|---|---|---|---|
| **A. Paper-backed L1 with all three scopes and references; non-paper deferred** | Recommended. | Delivers the product capability; reuses infrastructure; no extraction dependency; can run in parallel with T3-2. | Cross-cutting access composition effort; no non-paper content. |
| **B. L1 catalog only (`WORKSPACE`), scopes/references later** | Smallest slice. | Fast. | Does not deliver access control or references; fails the L0 objective. |
| **C. L1 plus non-paper formats** | Broad slice. | General repository sooner. | Requires L2 anchor; blocks on T3-2/T3-3; high risk. |
| **D. Wait for T3-2/T3-3** | Sequence after extraction. | One pipeline at a time. | Unnecessary delay; L1 does not need extraction. |

#### Recommendation

**Option A.** Split L1 into two internal stages; both are L1, and L1 is complete only when both are done.

**L1a — Catalog, access foundation, references (can start after L0 approval; parallel to T3-2/T3-3)**

1. Add `LibraryResource` with:
   - `workspaceId`, required `category` (only `PAPER` creatable), required `paperId` in L1;
   - `title`/`description` catalog fields;
   - `ownerId?` + `ownerNameSnapshot`;
   - `accessScope` (`WORKSPACE` default);
   - `state`/`archivedAt`;
   - timestamps and composite tenant keys.
2. Add `LibraryResourceTask` and `LibraryResourceProject` association tables with soft-remove history; no content copy.
3. Backfill one resource per existing `WorkspacePaper` (idempotent): `PAPER`, `WORKSPACE`, owner from active `importedById` or null, state from `WorkspacePaper.state`.
4. Ensure every new save/upload creates the resource transactionally with the `WorkspacePaper`; no duplicate paper/resource.
5. Implement the authoritative access resolver (`WORKSPACE`, `PRIVATE`; `TASK_PARTICIPANTS` can be schema-ready but enforced in L1b).
6. Compose the resolver across saved-paper read/write surfaces (§3): library, paper page, file/proxy/download, annotations/comments/labels/reading state, chat/analyze, retrieval, Topics, Projects, Tasks, activities. Use `404`/empty for denial.
7. Update `/library` to list resources with server-side access filtering, category/scope/owner/Topic filters; add `/library/[resourceId]` as a thin resolver to the existing paper workspace (no second reader) or a detail view for paper-backed resources.
8. Implement archive/restore and `PRIVATE`/`WORKSPACE` scope changes with audit and warnings.
9. Implement Task/Project reference add/remove/list with access filtering and no content copy.
10. Tests: backfill, tenant isolation, access matrix, denial, scope transitions, archive/restore, reference cardinality/history, owner departure, project filing/topic/retrieval filtering, no duplicate documents.

**L1b — `TASK_PARTICIPANTS` activation (after L1a; still before L2)**

1. Enable `TASK_PARTICIPANTS` creation/scope changes only when at least one active Task reference exists. `TASK_PARTICIPANTS` remains unavailable until all L1b items below are implemented and verified.
2. Add the explicit Task Manager representation (recommended: `TaskManager` association with one active manager per Task, soft-removed history, name snapshots; extend to a set only if the Product Owner confirms multiple managers). Add manager assignment/removal authorization and UI.
3. Implement the resolver rules in `LIB-L0-03C`: creator ∪ active assignee(s) ∪ Task Manager; union across qualifying tasks; task archive/restore; reassignment; manager change; membership removal; reference removal; last-reference owner-only fallback with preserved scope.
4. Enforce the rule that adding a reference to a `TASK_PARTICIPANTS` resource widens access and requires owner/authorized editor plus task edit authority; audit.
5. Tests for all grant/revoke paths, manager-only access, manager changes, cross-Workspace denial, and stored-scope preservation on last-reference removal.

**Explicitly out of L1**

- Non-paper resources and categories other than `PAPER`.
- Non-PDF formats; link-only records.
- Generalizing `Document`, `DocumentVersion`, `PaperFile`, or `PaperFileExtract` (L2).
- `LibraryResourceTopic` and Topic migration (L2).
- First-page cover generation (L1.5 or later).
- Page-aware/full-text search beyond the existing `PaperFileExtract` retrieval; hierarchy; citations.
- Qdrant, embeddings, Agent tools, Agent memory, Hermes.
- Hard delete, purge, legal erasure, Workspace deletion.
- Unifying `WorkspacePaper.projectId` with `LibraryResourceProject`.
- A second PDF reader, a second document store, or a second extraction pipeline.
- Cross-Workspace sharing or public Library links.

**T3-2/T3-3 non-blocking contract**

- L1 does not modify `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract`, extraction/chunk tables, the worker, or the chunker.
- L1 does not create `Document` rows; T3-2 owns extraction persistence.
- L1 adds catalog/access/reference tables and application-level access predicates only.
- Access composition is applied at route/query boundaries, not inside extraction/chunking modules, to avoid coupling to T3-2/T3-3 internals.
- Future T3-2/T3-3 read surfaces must call the Library access predicate; this is a shared contract, not a blocker.
- If T3-2 changes the upload/reprocess path, the L1 integration point is the `WorkspacePaper` creation transaction: add resource creation there as an idempotent, additive step. L1 must not take over extraction or version creation.
- No Qdrant or `D-38` dependency.

#### Advantages and disadvantages of the recommendation

**Advantages:** delivers the approved Library capability now; reuses existing paper/document infrastructure; no non-paper pipeline; no Phase 3 extraction dependency; can run in parallel with T3-2; scopes are real, not cosmetic.  
**Disadvantages:** cross-cutting access composition is significant; L1b adds task-participant edge cases; no non-paper content; no covers/search upgrade; owner/admin workflows need UI care.

#### Security and tenant-isolation implications

- The access predicate is the single authorization source for Library reads; Qdrant/Agent/caches must not bypass it.
- Every new table uses composite Workspace FKs; every resolver query includes `workspaceId`.
- The access-composition audit is an L1 acceptance criterion; a single missed `WorkspacePaper` path defeats `PRIVATE`.
- Denial is `404`/empty; no counts, snippets, or suggestions leak.

#### Data-model implications

- L1a new: `LibraryResource`, `LibraryResourceTask`, `LibraryResourceProject`, enums.
- L1b new: Task Manager representation (recommended `TaskManager` association).
- Changed: none of `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract`.
- Backfill: one resource per `WorkspacePaper`; no content migration.
- Indexes for access, category/state, owner, paper uniqueness, reference lookup.

#### Migration implications

- Additive migration; idempotent backfill; no destructive change.
- Existing `WorkspacePaper` rows remain; `/papers` compatibility preserved.
- No projectId migration; no topic-link migration; no document/file migration.
- Rollback: dropping the new tables restores the pre-L1 schema; but access composition is application code and must be reverted with the feature.

#### Dependencies on approved decisions

- All L0 product approvals in §12.
- T3-1 tenancy (implemented).
- T3-2/T3-3 are independent; L1 must not modify their scope.
- D-26; no Qdrant; no Agent.

#### Product Owner approval required?

**No further Product Owner approval for L1a scope** — approved 2026-11-30 (`LIB-L0-08`) for implementation planning. L1b is approved in principle but remains unavailable until implemented and verified. Engineering approval is still required for the technical design, access-composition checklist, and migration plan. Implementation must not start until this updated gate is presented for final review.

---

## 6. Consolidated access-control matrix (approved)

This matrix is a summary of the recommendations above. It is **not approved** until the referenced decisions are recorded.

| Capability | `WORKSPACE` | `PRIVATE` | `TASK_PARTICIPANTS` | Non-member |
|---|---|---|---|---|
| List/search metadata | Any ACTIVE member | Owner only | Owner + qualifying participants; access-filtered | Deny / empty |
| Read document/bytes | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Search within content | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Ask about resource (future) | Any ACTIVE member | Owner only | Owner + qualifying participants | Deny |
| Edit description | Owner or `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Edit title | Paper-derived in L1; no divergent override | N/A | N/A | Deny |
| Edit Topic links | Any ACTIVE member | Owner only | Owner only | Deny |
| Change category | Not offered in L1 | Not offered | Not offered | Deny |
| Change access scope | Owner; unowned `WORKSPACE` by `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Archive/restore | Owner or `OWNER`/`ADMIN` | Owner only | Owner only | Deny |
| Transfer owner | Owner; `OWNER`/`ADMIN` for unowned `WORKSPACE` | Owner only | Owner; `OWNER`/`ADMIN` only to qualifying participant if orphaned | Deny |
| Attach to Task | Task editor who can read | New references prohibited; historical refs non-granting | Owner/authorized editor + task editor; access-granting | Deny |
| Attach to Project | Any member who can read; project curation | New references prohibited; historical refs non-granting | Owner/qualifying participant; no access grant; access-filtered | Deny |
| Remove reference | Task/project editor or owner | N/A | Task/project editor or owner | Deny |
| Hard delete | Not in L1 | Not in L1 | Not in L1 | Deny |

**Task editor** for reference purposes: task creator, `OWNER`/`ADMIN`, or current active assignee. This is a new reference permission; it does not change existing task transition rights.

**`TASK_PARTICIPANTS` eligible set:** task creator ∪ current active assignees ∪ Task Manager. Reviewers, approvers, project members, task viewers, commenters, and `OWNER`/`ADMIN` acting only by role are excluded. When the last active Task reference is removed, the stored scope remains `TASK_PARTICIPANTS` and authorization falls back to the owner only; no `PRIVATE` transition occurs.

---

## 7. Data-model and migration summary

### 7.1 Proposed L1 entities (illustrative, not migration-ready until approvals)

```prisma
enum LibraryResourceCategory {
  PAPER
  BOOK
  TECHNICAL_REPORT
  DATASET
  DOCUMENTATION
  OTHER
}

enum LibraryAccessScope {
  WORKSPACE
  PRIVATE
  TASK_PARTICIPANTS
}

enum LibraryResourceState {
  ACTIVE
  ARCHIVED
}

model LibraryResource {
  id                String                  @id @default(cuid())
  workspaceId       String
  category          LibraryResourceCategory
  title             String
  description       String?
  ownerId           String?
  ownerNameSnapshot String
  accessScope       LibraryAccessScope      @default(WORKSPACE)
  state             LibraryResourceState    @default(ACTIVE)
  archivedAt        DateTime?
  paperId           String                  // L1: required; L2 relaxes for non-paper
  createdAt         DateTime                @default(now())
  updatedAt         DateTime                @updatedAt

  workspace         Workspace               @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  owner             User?                   @relation(fields: [ownerId], references: [id], onDelete: SetNull)
  workspacePaper    WorkspacePaper         @relation(fields: [workspaceId, paperId], references: [workspaceId, paperId], onDelete: Restrict)
  taskRefs          LibraryResourceTask[]
  projectRefs       LibraryResourceProject[]

  @@unique([workspaceId, id])
  @@unique([workspaceId, paperId])
  @@index([workspaceId, category, state])
  @@index([workspaceId, accessScope, state])
  @@index([workspaceId, ownerId])
}

model LibraryResourceTask {
  id                    String    @id @default(cuid())
  workspaceId           String
  resourceId            String
  taskId                String
  createdById           String?
  createdByNameSnapshot String
  createdAt             DateTime  @default(now())
  removedById           String?
  removedByNameSnapshot String?
  removedAt             DateTime?

  resource              LibraryResource @relation(fields: [workspaceId, resourceId], references: [workspaceId, id], onDelete: Cascade)
  task                  ResearchTask    @relation(fields: [workspaceId, taskId], references: [workspaceId, id], onDelete: Restrict)
  createdBy             User?           @relation(fields: [createdById], references: [id], onDelete: SetNull)
  removedBy             User?           @relation(fields: [removedById], references: [id], onDelete: SetNull)

  @@index([workspaceId, resourceId, removedAt])
  @@index([workspaceId, taskId, removedAt])
}

model LibraryResourceProject {
  id                    String    @id @default(cuid())
  workspaceId           String
  resourceId            String
  projectId             String
  createdById           String?
  createdByNameSnapshot String
  createdAt             DateTime  @default(now())
  removedById           String?
  removedByNameSnapshot String?
  removedAt             DateTime?

  resource              LibraryResource @relation(fields: [workspaceId, resourceId], references: [workspaceId, id], onDelete: Cascade)
  project               Project         @relation(fields: [workspaceId, projectId], references: [workspaceId, id], onDelete: Restrict)
  createdBy             User?           @relation(fields: [createdById], references: [id], onDelete: SetNull)
  removedBy             User?           @relation(fields: [removedById], references: [id], onDelete: SetNull)

  @@index([workspaceId, resourceId, removedAt])
  @@index([workspaceId, projectId, removedAt])
}
```

**Partial unique indexes** (not expressible in the illustrative Prisma above) enforce one active reference per pair:

```sql
CREATE UNIQUE INDEX library_resource_task_active_unique
  ON "LibraryResourceTask" ("workspaceId", "resourceId", "taskId")
  WHERE "removedAt" IS NULL;

CREATE UNIQUE INDEX library_resource_project_active_unique
  ON "LibraryResourceProject" ("workspaceId", "resourceId", "projectId")
  WHERE "removedAt" IS NULL;
```

**L1 CHECK:** `category = 'PAPER'` and `paperId IS NOT NULL` for every row; L2 relaxes this with an explicit category/paper consistency rule.

> **Illustrative only.** The field list above is a design sketch, not migration-ready. Final FK actions must be reconciled with the no-hard-delete rule, Workspace deletion (`Workspace` is soft-deleted today), and the existing `WorkspacePaper` lifecycle. In particular, the resource → `WorkspacePaper` action and the Workspace cascade must not create a delete-order conflict; the migration review must settle this before implementation.

#### 7.1.1 L1b-only Task Manager (not part of L1a)

`LIB-L0-03C` requires an explicit Task Manager principal. The current schema has no such field. L1b should add one; this is **not** an L1a migration.

Illustrative shape (final design requires engineering review):

```prisma
model TaskManager {
  id                    String    @id @default(cuid())
  workspaceId           String
  taskId                String
  managerId             String?
  managerMembershipId   String?
  managerNameSnapshot   String
  assignedById          String?
  assignedByNameSnapshot String
  createdAt             DateTime  @default(now())
  removedAt             DateTime?
  removedById           String?
  removedByNameSnapshot String?

  workspace             Workspace   @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  task                  ResearchTask @relation(fields: [workspaceId, taskId], references: [workspaceId, id], onDelete: Restrict)
  manager               User?       @relation(fields: [managerId], references: [id], onDelete: SetNull)
  managerMembership     WorkspaceMembership? @relation(fields: [managerMembershipId], references: [id], onDelete: SetNull)
  assignedBy            User?       @relation(fields: [assignedById], references: [id], onDelete: SetNull)
  removedBy             User?       @relation(fields: [removedById], references: [id], onDelete: SetNull)

  @@index([workspaceId, taskId, removedAt])
  @@index([workspaceId, managerId, removedAt])
  @@index([managerMembershipId])
}
```

- Enforce one active manager per Task with a partial unique index on `(workspaceId, taskId) WHERE removedAt IS NULL`, unless the Product Owner confirms multiple managers.
- Manager membership must be ACTIVE and in the same Workspace; membership removal/disablement closes or invalidates the active manager row and immediately revokes access.
- Manager assignment changes are audited and take effect at commit.
- Do not use reviewer/approver records or Project membership as the manager.

### 7.2 What L1 must not change

- `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract`.
- `WorkspacePaper.projectId` (retained, not migrated).
- `WorkspacePaperTopic` / `Topic` (reused, not migrated).
- `Annotation`, `Comment`, `ReadingStateRecord`, `Label`, `PaperChatMessage`.
- `ResearchTask`, `TaskAssignment`, `TaskDeliverable` (referenced, not redefined).
- `Project` (referenced, not redefined).
- Extraction/chunk/embedding/Qdrant/Agent tables (none in L1).

### 7.3 Backfill rules (technical)

1. One `LibraryResource` per `WorkspacePaper`, idempotent.
2. `category = PAPER`, `accessScope = WORKSPACE`, `state` from `WorkspacePaper.state`.
3. `ownerId = WorkspacePaper.importedById` only if that user has an ACTIVE membership; otherwise null.
4. `ownerNameSnapshot`: last known name of the importer if available; otherwise a neutral “Unassigned”/“Former member” label. Do not infer from `Paper.authors`.
5. `title`: copy `Paper.title` as the catalog display value; do not allow divergent edits for paper-backed resources in L1.
6. No changes to existing annotations/comments/topics/reading state/project filing.
7. Backfill must be transaction-safe and rerunnable; a failed backfill must not leave duplicate resources.
8. New save/upload must create the resource in the same transaction as the `WorkspacePaper` (or a compensating idempotent step) so there is no window with a paper but no resource.

---

## 8. Dependencies, blockers, and sequencing

### 8.1 Hard blockers for L1

- Product Owner approval of the decisions marked **Yes** in §12. **These approvals are recorded (2026-11-30) except where §12 says otherwise.**
- Engineering sign-off on the technical decisions (`LIB-L0-04C`, `04D`, `05C`, `07`) and the L1 design. **These are signed off; the L1a implementation plan and access-composition checklist still require final engineering review.**
- A completed saved-paper access-composition checklist (§3); without it, `PRIVATE`/`TASK_PARTICIPANTS` must not be activated.
- **L1b only:** an approved Task Manager representation. The access set is approved, but the current schema has no Task Manager field. L1b cannot start until engineering finalizes and reviews the explicit manager assignment model. `TASK_PARTICIPANTS` remains unavailable until then.

### 8.2 Explicit non-blockers

- **T3-2/T3-3:** L1 does not need extraction, chunking, embeddings, workers, or Qdrant. It can run in parallel. L1 must not modify the T3-2/T3-3 schema or contracts.
- **D-38/Qdrant:** not needed for L1.
- **Phase 3H / T3-7 / T3-8 / Phase 4 citations:** not needed for L1.
- **Agent runtime / D-39–D-47:** not needed; no Agent integration in L1.
- **Non-paper formats:** deferred, not a blocker for paper-backed L1.
- **Cover generation:** deferred; not a blocker for catalog/access/references.

### 8.3 Sequential dependencies

| Work | Depends on | Can run in parallel with |
|---|---|---|
| L1a catalog/access/references | L0 approvals (recorded); T3-1 (done); engineering sign-off on access-composition plan | T3-2, T3-3 |
| L1b `TASK_PARTICIPANTS` activation | L1a; `LIB-L0-03C` (approved with modification); approved Task Manager representation; implemented and verified | T3-2, T3-3 |
| L2 non-paper anchor/formats | T3-2/T3-3 frozen; L2 design; this gate’s category/format decisions | — |
| Library Topic convergence | L2 | — |
| Agent Library tools | T3-7/T3-8, Phase 3H, Phase 4 citations, D-38, D-47 | — |
| Hard delete/purge/legal erasure | Future lifecycle policy under D-26 | — |

### 8.4 Risks if decisions are deferred

- If the Task Manager representation is unresolved, L1b remains blocked; L1a can still ship `WORKSPACE`/`PRIVATE` only, and `TASK_PARTICIPANTS` stays unavailable.
- Without access composition, `PRIVATE`/`TASK_PARTICIPANTS` are cosmetic and must not ship; restrict to `WORKSPACE`-only.
- Without a project-filing decision, `WorkspacePaper.projectId` and `LibraryResourceProject` coexist without semantics, causing duplicate/conflicting project views.
- Without a format decision, non-paper uploads either fail inconsistently or invite a parallel pipeline.
- Without a Topic decision, a second taxonomy is likely and will be expensive to unwind.

---

## 9. What is intentionally not decided here

- Cover image generation/storage (`LIB-09`).
- Exact search ranking, pagination, and full-text UI (L1.5).
- Non-paper extraction/reader behavior (L2).
- Qdrant collection/payload/sync (`D-38`).
- Agent tool contracts, memory promotion, and search-before-upload (`LIB-13`–`15`).
- Hard delete, legal erasure, Workspace deletion, purge.
- Workspace-custom categories (Option B/C for `LIB-L0-01`).
- Per-user sharing/delegates or a fourth access scope.
- Cross-Workspace sharing or public Library links.
- Unifying `WorkspacePaper.projectId` with the reference model.
- **L1b Task Manager representation:** the access set is approved, but the schema/model (explicit manager assignment; one vs multiple managers) is an engineering design requiring final review. This is not a Product Owner policy change unless it alters the approved eligible set.

These remain **DEFERRED** or **DECISION REQUIRED**; none is approved by being mentioned.

---

## 10. Assessment cross-reference

The assessment remains the architecture source. This gate refines its L1 proposal in four places:

1. **L1 is paper-backed only**; non-paper content waits for L2.
2. **`LibraryResourceTopic` is deferred to L2**; L1 reuses `WorkspacePaperTopic` to avoid a second taxonomy.
3. **`TASK_PARTICIPANTS` is approved for L1b** with Creator + Active Assignees + Task Manager, rather than deferred to L4, because its product semantics are now resolved and it does not depend on extraction/Agent work. It remains unavailable until L1b is implemented and verified.
4. **Access composition across saved-paper surfaces is a mandatory L1a prerequisite**; a scope enforced only on `/library` is not a security boundary.

No approved constraint from the assessment is reopened. The L0 gate approval record (2026-11-30) is authoritative for the decisions it records.

---

## 11. Decision status summary

| ID | Recommendation / approved outcome | Status | Approval authority |
|---|---|---|---|
| `LIB-L0-01` | Fixed system category enum; `PAPER` only in L1 | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-02A` | Creator/importer is owner; unowned backfill allowed | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-02B` | Owner + `OWNER`/`ADMIN` for `WORKSPACE` metadata; owner only otherwise; shared Topic curation for `WORKSPACE` | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-02C` | Owner-only scope changes; no admin override | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-02D` | Per-scope owner-departure policy | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-03A` | `WORKSPACE`: all active members read; narrow curation | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-03B` | `PRIVATE`: owner-only; no admin; no new shared references | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-03C` | `TASK_PARTICIPANTS`: Creator ∪ Active Assignees ∪ **Task Manager**; union; immediate revocation | **APPROVED WITH MODIFICATION** | Product Owner, 2026-11-30 |
| `LIB-L0-03D` | Owner-only audited transitions; narrow with warning; no auto-scope | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-04A` | Archive only in L1; no hard delete | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-04B` | References don't block archive; no auto-delete/archive; last reference owner-only fallback with stored scope preserved | **APPROVED WITH CLARIFICATION** | Product Owner, 2026-11-30 |
| `LIB-L0-04C` | Immutable attribution snapshots (D-11) | **ENGINEERING SIGNED OFF** | Engineering, 2026-11-30 |
| `LIB-L0-04D` | D-26 retention preserved; no purge | **ENGINEERING SIGNED OFF** | Engineering, 2026-11-30 |
| `LIB-L0-05A` | Many-to-many references; explicit add/remove authority | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-05B` | Retain `projectId` as distinct filing; no unification in L1 | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-05C` | Append-only soft reference history | **ENGINEERING SIGNED OFF** | Engineering, 2026-11-30 |
| `LIB-L0-06` | PDF paper-backed only; defer all other formats | **APPROVED** | Product Owner, 2026-11-30 |
| `LIB-L0-07` | Reuse `WorkspacePaperTopic` in L1; defer `LibraryResourceTopic` | **ENGINEERING SIGNED OFF** | Engineering, 2026-11-30 |
| `LIB-L0-08` | Paper-backed L1a + L1b; non-paper/Agent/Qdrant out | **APPROVED for L1a planning; L1b approved in principle** | Product Owner, 2026-11-30 |

---

## 12. Approval record (2026-11-30)

**Product Owner approval recorded 2026-11-30.** Technical decisions were signed off by engineering on the same date. No approval extends beyond the notes below.

| Decision | Approved outcome | PO decision | Date | Notes |
|---|---|---|---|---|
| `LIB-L0-01` Category taxonomy | Fixed system enum; `PAPER` only in L1 | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-02A` Owner identity | Creator/importer; unowned backfill allowed | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-02B` Metadata/Topic authority | Owner + admin for `WORKSPACE`; owner otherwise | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-02C` Scope-change authority | Owner only; no admin override | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-02D` Owner departure | Per-scope policy; private archives | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-03A` `WORKSPACE` | All active members read; narrow curation | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-03B` `PRIVATE` | Owner-only; no admin; no new shared refs | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-03C` `TASK_PARTICIPANTS` | Creator ∪ Active Assignees ∪ **Task Manager**; union; immediate revocation | **APPROVED WITH MODIFICATION** | 2026-11-30 | Task Manager added; reviewers/approvers/project members excluded; L1b only; unavailable until implemented and verified. Task Manager representation remains an engineering design. |
| `LIB-L0-03D` Scope transitions | Owner-only; audited; allow narrowing with warning | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-04A` Lifecycle | Archive only; no hard delete | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-04B` Reference lifecycle | No auto-delete/archive; last reference owner-only fallback with stored scope preserved | **APPROVED WITH CLARIFICATION** | 2026-11-30 | Must not change stored scope/metadata or auto-transition to `PRIVATE`. Fallback applies to reference-derived `TASK_PARTICIPANTS`; `WORKSPACE`/`PRIVATE` unaffected. |
| `LIB-L0-05A` Cardinality | Many-to-many; explicit reference authority | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-05B` Project filing | Retain `projectId` as distinct | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-06` Formats | PDF paper-backed only | **APPROVED** | 2026-11-30 | As recommended. |
| `LIB-L0-08` L1 scope | Paper-backed L1a + L1b | **APPROVED for L1a planning; L1b approved in principle** | 2026-11-30 | L1b `TASK_PARTICIPANTS` remains unavailable until implemented and verified. Implementation must not start until this updated gate is presented for final review. |

**Engineering sign-off (technical decisions, no Product Owner policy):**

| Decision | Signed-off outcome | Date |
|---|---|---|
| `LIB-L0-04C` | Immutable attribution snapshots, consistent with D-11 | 2026-11-30 |
| `LIB-L0-04D` | Preserve D-26; no purge or deletion of retained dependencies | 2026-11-30 |
| `LIB-L0-05C` | Append-only soft reference history | 2026-11-30 |
| `LIB-L0-07` | Reuse `WorkspacePaperTopic` in L1; defer `LibraryResourceTopic` to L2 | 2026-11-30 |

**Engineering follow-up (not a product decision):** finalize the L1a access-composition checklist and the L1b Task Manager representation. Both require final engineering review before the corresponding implementation starts. `TASK_PARTICIPANTS` remains unavailable until L1b is complete and verified.

---

## 13. L1a implementation plan and task breakdown (approved for planning)

> **Execution gate:** do not start implementation until this updated gate is presented for final review. The tasks below are planning units, not authorization to code today.

### 13.1 Preconditions

1. Final review of this updated gate and the access-composition checklist.
2. Engineering sign-off on the L1a design and migration.
3. Confirmation that T3-2/T3-3 remain independent; L1a adds no extraction, chunking, worker, Qdrant, or Agent work.
4. A feature flag or release boundary that prevents `PRIVATE` from being exposed until access composition is verified. If composition is incomplete, ship `WORKSPACE` only.

### 13.2 Work breakdown

| ID | Task | Depends on | Primary deliverables | Acceptance |
|---|---|---|---|---|
| **L1A-01** | Schema and migration | Final review | `LibraryResource`, `LibraryResourceTask`, `LibraryResourceProject`, enums, indexes, partial unique indexes, `paperId`/category CHECK; no `Document`/`PaperFile` change | Additive migration; cross-tenant constraints; one resource per `(workspaceId, paperId)`; no duplicate active reference; no changes to T3-1 tables. |
| **L1A-02** | Backfill and write-path integration | L1A-01 | Idempotent backfill of every `WorkspacePaper`; create resource transactionally on save/upload; archive-state sync; owner from active `importedById` or null | Backfill reruns safely; zero papers without a resource; zero duplicate resources; owner snapshot correct; no paper content copied/moved. |
| **L1A-03** | Access resolver | L1A-01 | One server-side `canReadLibraryResource`/`canManageLibraryResource` service; `WORKSPACE`/`PRIVATE`; `TASK_PARTICIPANTS` fail-closed in L1a; owner/membership checks; 404 semantics; archived Workspace/resource rules | Unit matrix passes for owner/member/non-member, WORKSPACE/PRIVATE, archived, missing, cross-Workspace; TASK is never allowed in L1a. |
| **L1A-04** | Access composition | L1A-03 | Apply the resolver to every saved-paper surface in §13.3; central query predicates; no client-only filtering; counts/snippets filtered | Path-by-path tests pass; no alternative saved-paper surface leaks a `PRIVATE` resource; no existence oracle. **This is a hard gate for exposing `PRIVATE`.** |
| **L1A-05** | Library listing and resource detail | L1A-02, L1A-03 | `/library` resource list with category/scope/owner/Topic filters; access badges; `/library/[resourceId]` thin resolver to the existing paper workspace; no second reader; no covers | Only authorized rows/counts; category `PAPER`; archived hidden by default; deep link uses existing reader; filters server-side. |
| **L1A-06** | Ownership, metadata, scope transitions | L1A-03 | Owner/admin metadata rules; owner-only scope changes; audit; confirmation/impact warning; `PRIVATE` reference prohibition; no auto scope transition | Authorization matrix passes; audit rows emitted; narrowing warning includes copied-citation caveat; no admin access to `PRIVATE`; no auto `PRIVATE` transition. |
| **L1A-07** | Archive and restore | L1A-01, L1A-02 | Resource archive/restore; `WorkspacePaper.state` synchronization for paper-backed; read-only archived resource; no hard delete | Archive hides from default lists, keeps read per scope, is reversible, retains references/citations/annotations; no destructive cascade. |
| **L1A-08** | Task/Project references | L1A-01, L1A-03 | Reference add/remove/list APIs and UI; append-only soft removal; actor snapshots; access-filtered views; no content copy; no new refs on archived Task/Project; `PRIVATE` prohibited | Cardinality, history, and cross-tenant tests pass; reference does not create/duplicate a document; unauthorized viewers see no title/metadata/count. |
| **L1A-09** | Security and acceptance suite | L1A-03–08 | Unit/DB/API/E2E tests for the matrix in §14; seeded cross-Workspace fixtures; denied-path assertions | All invariants in §14 pass; no `PRIVATE` leak through Papers, Annotations, Topics, Projects, Retrieval, Activity, Tasks, or Files. |
| **L1A-10** | Migration verification and rollback | L1A-01–09 | Dry-run backfill on a production-like snapshot; row counts; rollback plan; feature-flag plan | Counts reconcile; rollback drops only additive objects and reverts access composition; no data loss. |
| **L1A-11** | Documentation and closure | L1A-01–10 | L1a implementation report; access-composition checklist evidence; known limitations; L1b readiness note | Report explicitly states `TASK_PARTICIPANTS` is unavailable and lists any remaining L1b blocker. |

### 13.3 Access-composition checklist (L1a hard gate)

Every row must be implemented and tested before `PRIVATE` is exposed. The resolver must be applied server-side, before metadata, counts, snippets, or bytes are returned.

| Surface | Required enforcement | Minimum acceptance |
|---|---|---|
| `/library` list and search | Filter `LibraryResource` by resolver; counts and facets filtered | `PRIVATE` visible only to owner; no count leak. |
| `/library/[resourceId]` | Resolve resource, then delegate to existing paper workspace | 404 for unauthorized; no second reader. |
| `/papers/[paperId]` and reader | Compose resource access for saved papers; unsaved catalog preview unchanged | `PRIVATE` paper 404 for non-owner; public preview does not expose private representation. |
| File/proxy/download/arXiv routes | Gate before private bytes or proxy fetch | No private bytes or public fallback for unauthorized resource. |
| Annotations, comments, area images, labels, reading state | Gate read/write; filter lists/counts | No annotation/comment leakage on `PRIVATE` paper. |
| Paper chat and analysis | Gate before text/LLM context; no cross-resource context | 404/empty for unauthorized; no title/abstract leak. |
| Retrieval (`paper`, `workspace`, `project`) | Apply resolver to candidates; paper scope 404; project/workspace filter | No chunks/snippets from unauthorized resources; no count leak. |
| Topic pages and Topic paper lists | Filter paper links/counts by resolver | `PRIVATE` paper absent for non-owner. |
| Project pages, filings, and project retrieval | Filter `WorkspacePaper.projectId` and `LibraryResourceProject` by resolver | Filed private paper absent; project refs do not grant access. |
| Tasks, deliverables, and task references | Gate referenced resources and deliverable anchors; no metadata leak | Unauthorized reference hidden/neutral; no title leak. |
| Activities, contributions, notifications | Filter or omit resource-linked events | No `PRIVATE` title/metadata in feed or notification. |
| Save/remove/upload | Enforce ownership/workspace rules; no bypass | Cannot save/remove another member's `PRIVATE` resource; archive not delete. |
| Search suggestions/autocomplete | Filter by resolver | No unauthorized suggestions or existence hints. |

**Release rule:** if any row is incomplete, do not expose `PRIVATE`/`TASK_PARTICIPANTS`; ship `WORKSPACE` only.

### 13.4 L1b deferred work (not in L1a)

- Add the explicit Task Manager representation and its assignment/removal authorization.
- Activate `TASK_PARTICIPANTS` only after L1a is complete and verified.
- Implement Creator ∪ Active Assignees ∪ Task Manager resolution, union across tasks, and request-time revocation on membership/assignment/manager/reference/task-archive changes.
- Test manager-only access, manager changes, last-reference owner-only fallback with stored scope preserved, and cross-Workspace denial.

---

## 14. Security invariants and acceptance tests

### 14.1 Invariants

| ID | Invariant |
|---|---|
| **SI-01** | Every Library read requires an ACTIVE membership in the resource's Workspace. No cross-Workspace read, public route, or signed public object URL. |
| **SI-02** | `accessScope` is server-side state. A client cannot supply, override, or infer a scope for authorization. |
| **SI-03** | `PRIVATE` is owner-only. `OWNER`/`ADMIN` get no automatic read, metadata, count, or search access. |
| **SI-04** | `TASK_PARTICIPANTS` is unavailable in L1a. Any attempt to create, list, read, or retrieve such a resource fails closed until L1b is verified. |
| **SI-05** | In L1b, the eligible set is exactly Creator ∪ Current Active Assignees ∪ Task Manager, unioned across qualifying active referenced Tasks. Reviewers, approvers, project members, task viewers, commenters, deliverable submitters, and role-only `OWNER`/`ADMIN` are excluded. |
| **SI-06** | Access is evaluated at request time. Membership removal/disablement, assignment change, Task Manager change, reference removal, task archive, or scope change revokes/grants immediately; no stale cache or derived stored scope. |
| **SI-07** | Removing the last valid reference does not change stored `accessScope` or metadata. For reference-derived `TASK_PARTICIPANTS`, authorization falls back to owner-only; no automatic `PRIVATE` transition. |
| **SI-08** | Every saved-paper surface in §13.3 composes the resolver. A single missed `WorkspacePaper` path is a release blocker. |
| **SI-09** | Denial is `404`/empty. No existence oracle through counts, suggestions, error differences, snippets, or reference placeholders. |
| **SI-10** | Reference rows never copy content, create a `DocumentVersion`, or change ownership. Project references never grant access. |
| **SI-11** | Archived Workspaces are read-only; archived resources are read-only, remain readable per scope, and are hidden from default lists. Archive never deletes documents, versions, annotations, references, or citations. |
| **SI-12** | `PRIVATE` resources cannot receive new Task/Project references; historical references retained after narrowing are non-granting and metadata-filtered. |
| **SI-13** | No Qdrant payload, Agent memory, search cache, or client-provided list bypasses PostgreSQL authorization. Qdrant/Agent are out of L1. |
| **SI-14** | D-26 retention is preserved: no purge, hard delete, or cascade of retained versions/citations in L1. |
| **SI-15** | Attribution uses immutable snapshots; a departed user's identity FK cannot grant access after membership removal. |

### 14.2 Access-composition acceptance tests (L1a)

| ID | Test | Expected |
|---|---|---|
| **AC-01** | Owner lists/searches/opens a `PRIVATE` resource | Allowed; only owner sees it. |
| **AC-02** | Non-owner member lists/searches/opens the same `PRIVATE` resource | Absent from list/counts; direct paper/file/API returns `404`. |
| **AC-03** | `OWNER`/`ADMIN` who is not the owner attempts read | Denied; no metadata/title/count. |
| **AC-04** | Non-member/cross-Workspace id attempts read | `404`; indistinguishable from missing. |
| **AC-05** | `PRIVATE` paper accessed through `/papers`, file, download, annotations, comments, labels, reading state, chat, analyze | All denied consistently; no title/abstract/snippet leak. |
| **AC-06** | `PRIVATE` paper appears in a Topic page/list/count | Absent for non-owner; owner sees it. |
| **AC-07** | `PRIVATE` paper is filed in a Project (`projectId`) or referenced by a Project | Project page/list/retrieval filters it for non-owner; no title/count leak. |
| **AC-08** | `PRIVATE` paper is in workspace/project retrieval scope | No chunks/snippets/paper refs for non-owner; paper scope returns `404`. |
| **AC-09** | Activity/contribution/notification references the `PRIVATE` paper | No title/metadata for non-owner. |
| **AC-10** | Save/remove/upload attempts on another member's `PRIVATE` resource | Denied; no scope bypass. |
| **AC-11** | `WORKSPACE` resource read by any active member | Allowed; `PRIVATE` behavior unchanged. |
| **AC-12** | Archived resource read by authorized viewer | Read-only; visible only where archive rules allow; no write. |
| **AC-13** | Archived Workspace | Reads per scope; all writes denied. |
| **AC-14** | Scope change `WORKSPACE` → `PRIVATE` | Immediate denial for non-owner across all surfaces; audit; references retained non-granting; no metadata rewrite. |
| **AC-15** | Scope change `PRIVATE` → `WORKSPACE` | Immediate access for active members; audit; personal annotations remain governed by their own visibility. |
| **AC-16** | Search suggestions/autocomplete/count facets | No unauthorized resource or count. |
| **AC-17** | Feature-flag off / composition incomplete | `PRIVATE` not exposed; release restricted to `WORKSPACE`. |

### 14.3 Request-time revocation tests (L1b, not L1a)

| ID | Test | Expected |
|---|---|---|
| **RT-01** | Task creator accesses referenced `TASK_PARTICIPANTS` resource | Allowed. |
| **RT-02** | Current active assignee accesses | Allowed. |
| **RT-03** | Task Manager accesses while neither creator nor assignee | Allowed. |
| **RT-04** | Reviewer/approver attempts access | Denied. |
| **RT-05** | Project member attempts access | Denied. |
| **RT-06** | Role-only `OWNER`/`ADMIN` who is not creator/assignee/manager attempts access | Denied. |
| **RT-07** | Reassignment: old assignee → new assignee | Old denied at commit; new allowed. |
| **RT-08** | Task Manager change | Old manager denied at commit; new manager allowed. |
| **RT-09** | Membership removal/disablement | Immediate denial for creator/assignee/manager. |
| **RT-10** | Task archive | Access through that task revoked; other qualifying tasks may still grant. |
| **RT-11** | Task restore | Access through active reference restored if still qualifying. |
| **RT-12** | Reference removal | Immediate denial through that task; history retained. |
| **RT-13** | Last reference removal | Stored `accessScope` remains `TASK_PARTICIPANTS`; effective access owner-only; no `PRIVATE` transition; metadata unchanged. |
| **RT-14** | Multiple tasks (union) | Access via any qualifying task; removing/archiving one does not revoke if another qualifies. |
| **RT-15** | Cross-Workspace task/reference id | `404`; no resolution. |
| **RT-16** | Cache/derived-index attempt after revocation | No stale grant; resolver re-evaluated. |

### 14.4 Additional acceptance tests

- **Backfill:** rerunnable, one resource per `WorkspacePaper`, no duplicates, owner/state correct, no content moved.
- **Reference history:** add/remove/re-add preserves intervals, actor snapshots, and access filtering.
- **Archive:** no delete of `Document`/`DocumentVersion`/`PaperFile`/annotations/citations; restore works; paper state synchronized.
- **Scope transitions:** audit rows, confirmation required, no silent widening/narrowing, no auto `PRIVATE` on last-reference removal.
- **Tenant isolation:** composite-FK tests for resource, references, and owner; cross-Workspace ids return `404`.
- **No second pipeline:** assert no new `LibraryDocument`/`LibraryFile`, no extraction/worker/Qdrant changes, no `Document` creation in L1a.
- **No Agent:** no Library tools, memory writes, or Agent calls in L1a.

---

## 15. Verification statement

This gate and its 2026-11-30 approval update are documentation only. They make **no** runtime, Prisma schema, migration, API, UI, worker, Qdrant, or Agent change. Implementation has **not** started. No staging, commit, push, reset, clean, stash, rebase, or discard was performed. Existing work is preserved. The repository changes are this document and the reference/approval notes in the existing assessment; no implementation file is touched.
