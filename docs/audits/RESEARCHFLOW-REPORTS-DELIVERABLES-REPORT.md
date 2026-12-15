# ResearchFlow — Reports, Deliverables, Journal and Activity Report

**Date:** 2026-12-15
**Scope:** ReadingReport, ResearchFinding, deliverables, discussions, citation/provenance, export, Activity vs AuditEvent.

## Findings and delivered changes

- Reading reports/findings support create/edit/publish/share/archive, discussions, paper anchors, visibility (`PERSONAL`/`WORKSPACE`), finding provenance/relations, and per-node Journey report sections.
- **Closed provenance gap:** human users can now create a report directly from a Website page; report is bound to the selected immutable `WebsiteSnapshot` (validated server-side), appears in website reports list with snapshot version, and Reports page links it back to canonical website. Agent `create_report_draft`/`create_note` website binding was fixed to match.
- **Added export:** report cards expose Copy Markdown and Download Markdown with title/body/author/status/anchor/snapshot metadata; generic tests verified download event and filename.
- Reports page shows website-bound reports and links; `ResearchOutputsPanel` type now carries subject fields.
- Activity (`Activity`/`ActivitySession`) remains distinct from append-only `AuditEvent`; audit trail covers admin/workspace/security events and remains tamper-resistant via append-only triggers (43 triggers verified on fresh DB).
- Localization: report export strings added across all six catalogs; utility/usage/report pages validated in six locales.

## Validation

- `product-completion.spec.ts` creates a snapshot-bound website report, verifies DB subject fields, download event, website backlink, and original marks; category/pdf/task/report flows covered by canonical batch.
- `journey-positioning-report.spec.ts` verifies per-node reports and publication.
- Full unit suite and DB-gated tests pass as reported in final audit.

## Limitations

- Deliverable file/PDF export (beyond Markdown export) is not a separate binary pipeline; deliverables remain text/paper/annotation/topic canonical anchors.
- Historical report specs with outdated fixture assumptions are documented as legacy test debt.
