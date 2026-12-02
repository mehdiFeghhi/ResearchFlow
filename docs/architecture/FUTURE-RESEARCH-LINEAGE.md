# Future Capability — Derived Research Projects / Research Lineage

**Status:** `DEFERRED` — registered for future design. **Not approved for implementation.**
**Decision register:** P0 `D-21` (`P0-product-decisions.md` §2, §15).
**Architecture direction:** ADR-021 (`ARCHITECTURAL_DECISIONS.md`) — `REGISTERED — NOT APPROVED`.
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Related:** `DEVELOPMENT_ROADMAP.md` (future capability register), `IMPLEMENTATION_PLAN.md` (future capability note), `PHASE-2-CLOSURE-AUDIT.md` §5.5 (D-20 archived-Project semantics), `DATA_MODEL.md` §3.2/§3.7.

> **This document registers a capability.** It does not authorize schema, API, UI, migration, relation, versioning or Knowledge Graph work. Everything below is design input for a separate design and approval phase. No decision here is `APPROVED` except the already-recorded D-20 archival semantics it depends on.

---

## 1. Product intent

A user should be able to start a new research project based on a previously completed or archived project.

Example:

- Original: **Mechanistic Interpretability in Transformers — 2026**
- Derived: **Mechanistic Interpretability — New Developments 2027**

The new project is independently managed while retaining explicit provenance linking it to its research origin. The source project and its historical research outputs remain intact.

This matters because research does not end when a Project is archived. D-20 defines archive as completion of active project work, not removal from the Workspace's searchable research knowledge. A follow-on Project should be able to build on that knowledge without silently duplicating it or losing the record of what came before.

## 2. Potential capabilities

- Create a new Project derived from an archived Project.
- Preserve the original Project and its historical research outputs.
- Reference prior ReadingReports, ResearchFindings, Discussions and Papers.
- Introduce new Papers and research findings.
- Revisit and reassess previous findings using newer evidence.
- Record confirmation, refinement, contradiction or supersession of earlier findings.
- Maintain traceable research lineage across successive projects.

## 3. Architectural direction (not yet approved for implementation)

Prefer explicit lineage relationships such as:

```text
DerivedProject --DERIVED_FROM--> SourceProject
```

Avoid silently copying all source-project records into the new Project. A clone makes two divergent copies of the same evidence, loses the explicit provenance edge, and makes later corrections ambiguous. An explicit relationship keeps the source canonical and lets the derived Project reference it deliberately.

This direction does **not** select a storage shape, a relation table, a graph model or an API. It only states the preferred conceptual model.

## 4. Design questions that must be investigated

1. **Granularity.** Is lineage between Projects, research outputs (reports/findings/discussions/papers), or both? A Project-level edge is simple; output-level edges may be needed to explain which prior finding a new one confirms or contradicts.
2. **Snapshot vs live references.** Does the derived Project freeze the source state at derivation time, follow the live source, or both (a snapshot plus optional live links)? Each choice changes what a citation means after the source changes.
3. **Authorization.** How do source artifacts remain accessible under Workspace authorization? A reference must not become an access grant or leak the existence of an artifact the reader cannot see.
4. **Cross-Workspace references.** Can a derived Project reference artifacts from another Workspace? If yes, under what explicit authorization? **Cross-Workspace lineage must not bypass tenant isolation.**
5. **Source lifecycle.** How do deleted, archived or modified source artifacts affect derived Projects? Archival (D-20) keeps data; hard deletion of an empty Project is already restricted, but output-level deletion/archival still needs a policy.
6. **Finding revision.** How can findings be revised without destroying historical provenance? Confirmation/refinement/contradiction/supersession need a representation that preserves the earlier claim, its author/time, and the newer evidence.
7. **Ancestry.** Does lineage support multiple ancestors (a synthesis of several prior Projects) or only one source Project? If multiple, the model and UI need cycle/depth rules.
8. **Project management.** Is the derived Project a normal Project with one extra relationship, and does it inherit or deliberately re-select topics, members and papers?

## 5. Constraints and guardrails

- **No silent copy.** Do not copy all source records into the derived Project as the default.
- **Preserve the source.** The original Project, its filings, reports, findings, discussions and historical links remain intact.
- **Authorization first.** Every lineage read is filtered by the reader's Workspace membership and the source artifact's visibility (D-02/D-07/D-09).
- **Tenant isolation is absolute.** Cross-Workspace lineage, if ever approved, requires an explicit authorization design and must not widen access.
- **No generic graph dependency.** Do not introduce a generic graph model or a Knowledge Graph dependency merely to support this feature. Reuse explicit typed relationships in the existing relational model if and when the design is approved (consistent with ADR-016/ADR-006's no-generic-node principle).
- **Preserve provenance.** Any revision/supersession must keep the prior finding and its attribution auditable.

## 6. Explicitly out of scope

Do not implement, and do not infer authorization for:

- Project cloning.
- Project lineage database schema.
- `DERIVED_FROM` relations.
- Finding versioning or supersession.
- Research lineage UI.
- Cross-Workspace references.
- Knowledge Graph changes.

The capability requires a separate design and approval phase.

## 7. Dependencies and entry criteria for a design phase

The design phase may begin only when explicitly requested. It should start from the following settled inputs:

- Phase 2 Project model and D-20 archival semantics (`DATA_MODEL.md` §3.2/§3.7; `PHASE-2-CLOSURE-AUDIT.md` §5.5).
- Phase 5 `ReadingReport` / `ResearchFinding` / `Discussion` semantics as implemented (`P5-T01`–`P5-T04`) and their remaining citation limitations (`P5-CLOSURE-REPORT.md`).
- The approved visibility/tenant rules (D-02, D-07, D-09) and the P3 attribution policy (D-11/D-15).
- An explicit decision on whether the Knowledge Graph / `KnowledgeRelation` work (D-12/D-13) is a prerequisite or an independent concern. This document does **not** make it a prerequisite.

## 8. Approval gate

A future design document must answer the questions in §4 and obtain explicit Product Owner approval before any implementation. Until then:

- `D-21` remains `DEFERRED`.
- ADR-021 remains `REGISTERED — NOT APPROVED`.
- No schema, migration, API, UI, relation, versioning or Knowledge Graph change may cite this document as authorization.

## 9. Traceability

| Claim | Source |
|---|---|
| Archived Projects remain readable/retrievable and preserve records | `PHASE-2-CLOSURE-AUDIT.md` §5.5; P0 `D-20` |
| Project is flat; workspace membership is access; no ProjectMember | `ARCHITECTURAL_DECISIONS.md` ADR-004/ADR-005; `DATA_MODEL.md` §3.2 |
| Reports/findings/discussions exist as canonical outputs | `DATA_MODEL.md` P5 sections; `P5-T01`–`P5-T04` reports |
| Research lineage is registered, not approved | P0 `D-21`; ADR-021; this document |
