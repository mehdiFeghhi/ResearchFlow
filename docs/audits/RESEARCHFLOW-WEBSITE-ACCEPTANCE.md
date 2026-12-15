# ResearchFlow — Website Research Acceptance Report

**Date:** 2026-12-15
**Scope:** canonical Website resource, browser/reader, snapshots, sync, comparison, sessions, JS rendering, reports, security.

## Validated capabilities

1. **Canonical resource** — URL normalization/dedup per Workspace; `WebsiteResource`/`WebsiteSnapshot`/`WebsiteAnnotation`/`WebsiteReadingState`; Website is a canonical Journey node.
2. **Browser/reader** — address bar, tabs, Back/Forward, Reload view, Refresh snapshot, Open source, extracted reading view, progress restore/persist, annotations/delete, links navigation, honest 404/401/402/403/PDF/embed-blocked states (`product-milestone.spec.ts`, `product-completion.spec.ts`).
3. **Synchronization** — immutable versions, change classification, conditional ETag/Last-Modified with 304 unchanged path, lease-based 409 concurrency guard, failure attempt history preserving readable pointer, version history/compare paragraph LCS diff + metadata diff (`website-sync.spec.ts`).
4. **Sessions** — explicit user-owned Cookie/Authorization per workspace/user/host, AES-256-GCM encrypted/destination-bound, masked hint, revocable, 401→session→200→revocation→401; malformed header/archived workspace rejected (`website-session-render.spec.ts`).
5. **JS capture** — optional isolated headless Chromium via `playwright-core`; page requests intercepted through `safeFetchUrl`; metadata fetch to 169.254.169.254 blocked; browser path preserves conditional headers/304 and ETag/Last-Modified/Content-Language/embed-blocking headers; JS content renders safely (`website-session-render.spec.ts`, `website-sync.spec.ts`).
6. **Reports/provenance** — new UI creates ReadingReport bound to selected immutable snapshot; reports list links website source; Agents can create snapshot-bound website reports; annotations bind snapshot IDs; refresh never rewrites provenance (`product-completion.spec.ts`, DB handler test, live Hermes evidence).
7. **Security** — `safeFetchUrl` SSRF/redirect/DNS controls, website content untrusted in Agent tools with delimiters/escaping, personal annotation visibility, workspace isolation.

## Limitations

- Interactive remote authenticated browser login/CAPTCHA not implemented; explicit encrypted header session is the supported path.
- Website content is intentionally not indexed into paper Document Intelligence/Qdrant.
- Real external website testing used local HTTP fixtures/loopback allowance; public-internet site behavior depends on network targets.
- WebKit/Safari verification blocked on host libs.
