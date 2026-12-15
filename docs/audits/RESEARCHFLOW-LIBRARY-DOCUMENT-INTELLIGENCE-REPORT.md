# ResearchFlow — Library and Document Intelligence Report

**Date:** 2026-12-15
**Scope:** document lifecycle, canonical library resources, extraction/retrieval boundaries.

## Findings and final state

- Canonical Library catalog (`LibraryResource` over `WorkspacePaper`) is enforced; saved papers carry catalog rows, visibility/scopes, ownership, archive/restore lifecycle and management controls. Legacy E2E fixtures that predated catalog rows were updated for key workflows; the product correctly fails closed when catalog row is missing.
- Upload/search/filter/topic/project/reference/management/lifecycle/security tests cover workspace isolation, denied scopes, pagination, facets and 390px usability; 70-test canonical browser batch includes all Library/Journey/website/product flows.
- Document pipeline retains FAST_TEXT default, Docling structured extraction optional, OCR/VLM only where policy requires; provenance and failure states preserved; chunk/embedding metadata and Qdrant integration unchanged.
- Retrieval UI/search workflow and source linking are governed by canonical retrieval-v2 with workspace scope; browser retrieval/evidence tests passed after fixture alignment.
- Website snapshots remain a separate canonical resource lane and are not silently inserted into paper `Document`/`Chunk`/Qdrant; Agent website tools expose snapshot provenance directly instead.

## Validation

- Unit/integration suite: storage 2/2, core 246/246, db 110 passed/205 skipped, web 1,744 passed/531 skipped (DB/external-gated suites skipped without env; explicit env-gated runs passed separately).
- `product-completion.spec.ts` combined Journey includes one PDF LibraryResource and one Website resource without duplication.
- Performance/reliability: bounded pagination/query limits, no new heavy server dependency for document/retrieval; S3/MinIO not configured locally so upload/private storage browser workflows remain credential/environment-gated (unit tests cover storage contracts; PDF proxy rejection verified).

## Limitations

- No production MinIO/S3 credentials in local environment for end-to-end private upload/fetch browser verification in final run.
- Original OCR/VLM/Docling services not available; deterministic/manual extraction contracts and unit tests cover behavior without claiming live service validation.
- Large PDF extraction/embedding performance not benchmarked on hardware; Qdrant live indexing not modified.
