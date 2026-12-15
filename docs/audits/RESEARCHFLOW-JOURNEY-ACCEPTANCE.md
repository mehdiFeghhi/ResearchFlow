# ResearchFlow — Research Journey Acceptance Report

**Date:** 2026-12-15
**Scope:** Journey lifecycle, research paths, layouts, PDF + Website combined workflow, report provenance.

## Acceptance results

1. **Create/switch/multi-Journey** — verified by `journey-positioning-report.spec.ts` and `product-completion.spec.ts`; Journeys isolate paths, layouts and node selection; creation and switching persist after refresh.
2. **Rename/edit/archive/restore** — now available in the Journey selector; creator or workspace owner/admin can edit per canonical `canManageJourney`; archived Journey shows read-only notice and can be restored (`product-completion.spec.ts`).
3. **Paths** — each researcher owns/colors an independent path; path rename/recolor now available in Manage view with localized palette; archive/restore retained; owner-only edits enforced.
4. **Canonical shared resources** — same Paper/Website appears once in canonical model and is referenced by paths; Team lens deduplicates canonical nodes; private/hidden resources are filtered and unauthorized deep links do not leak titles (`journey.spec.ts`).
5. **Spatial layout** — drag, keyboard nudge, undo/redo, reset, shared vs personal persistence and optimistic concurrency verified (`journey-positioning-report.spec.ts`); Persian carpet identity preserved; software-GPU/reduced-motion behavior unchanged.
6. **PDF + Website in one Journey** — `product-completion.spec.ts` adds one PDF resource and one Website resource through the Journey manage UI to the same path, verifies both nodes via API, reads/annotates the website, creates a snapshot-bound report, opens it from Reports and links back to the canonical website. PDF reader search/thumbnails/navigation/annotations are covered by `pdf-reader-completion.spec.ts`, `preview-pdf.spec.ts`, `pdf-zoom.spec.ts`.
7. **Per-node reports** — verified by `journey-positioning-report.spec.ts` (create/persist/publish; author-only editing) and website report snapshot binding.
8. **Interaction/responsive** — selector, manage view, inspector and views tested in real browser; Journey responsive at 390 px in `journey.spec.ts` and in responsive matrix; axe/zoom pass.

## Honest limitations

- Full historical Paper Review parity remains unprovable without its source; advanced annotation geometry move/resize and stamp/ink/shape tools are not present.
- Hardware-GPU smoothness is unmeasured (headless SwiftShader); physical touch devices unverified.
- Deleting a Journey is not supported by canonical APIs; archive/restore is the supported lifecycle.
