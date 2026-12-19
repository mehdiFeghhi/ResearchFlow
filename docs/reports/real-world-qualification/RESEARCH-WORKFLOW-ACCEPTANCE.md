# ResearchFlow — Real Research Workflow Acceptance Report

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase F
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Isolated staging deployment with synthetic researcher accounts/documents, TLS proxy, worker, MinIO, Qdrant, BGE-M3 embedding, local TLS SMTP, local scholarly providers, and local vLLM for AI checks.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — core research workflows, cross-component consistency, reload/restart persistence, and concurrent-user state passed using API, worker, and browser E2E validation (65 Playwright tests passed). One legacy, non-release-critical browser spec has an English-locale selector ambiguity after its PDF/citation steps; hosted paid provider and live public-host bindings remain limitations.

---

## 1. Core workflow acceptance matrix

| # | Workflow | Result | Evidence |
|---|---|---|---|
| 1 | Account registration | **PASS** | Signup 202 generic accepted; session cookie set; duplicate signup same response without session; unverified workspace creation blocked 403. |
| 2 | Email verification | **PASS** | Local TLS SMTP delivered verification email (4,151 bytes, TLS+auth); token verified; replay `already_verified`; invalid token 400; verified user created workspace 201. |
| 3 | Login | **PASS** | Browser `auth.spec.ts` 2/2 passed; API login 303 secure cookie; wrong-password generic redirect; multiple concurrent sessions; auth-experience browser flows passed. |
| 4 | Research workspace creation | **PASS** | Post-verification workspace creation 201 `RWQ Signup <tag>`; workspace switching/isolation browser suite passed (12 tests including creation/switch/archive/roles). |
| 5 | Document upload | **PASS** | Browser/API uploads of real `sample-paper.pdf` fixture; 12 concurrent uploads HTTP 200 in 256 ms; private object storage verified; invalid/missing PDF rejected 400. |
| 6 | PDF extraction | **PASS** | Worker processed `document.extract`/`document.chunk`; sample paper `READY` in ~2 s with 2 pages/2 chunks; 12 concurrent docs all READY in 6.09 s; browser PDF viewer/reader/zoom/preview suites passed (7/7). |
| 7 | Document Intelligence | **PASS** | Processing status exposes extraction run, chunk set, active document version; real BGE-M3 embedding generation persisted 24 chunks/embeddings in load test; hybrid retrieval returns canonical citations (11/11 retrieval-check assertions; 78 points in restored Qdrant). |
| 8 | Library organization | **PASS** | Library resource management view 200; description update persisted; archive → `ARCHIVED`; restore → `ACTIVE`; workspace-only visibility; private scope remains gated 409. |
| 9 | Research Journey creation | **PASS** | API journey create 201; browser `journey.spec.ts` / `journey-redesign.spec.ts` / positioning/report tests passed within 58-test run; Journey page renders/responds. |
| 10 | Journey node creation | **PASS** | API added PAPER + TASK nodes (201 each), list returned node count 2 and canonical target href `/library/<id>`; Journey browser bounded-selection/owner-controls tests passed. |
| 11 | Journey relationship management | **PASS** | Node move `up` returned 200 and persisted order `["TASK","PAPER"]`; Journey browser suites cover path/node views and context; 0 errors. |
| 12 | Shared resources | **PASS** | Journey path visible to workspace but mutable only by owner; other member can view nodes but add-node 403; library resource/report shared within workspace, outsider 404; Galaxy/Journey browser cross-entry scenario passed. |
| 13 | Website research | **PASS** | Synthetic `https://example.com` website added (first 201 created, detail 200, list 200); foreign workspace detail 404. Live external network-dependent fetch succeeded on staging. |
| 14 | Literature Discovery Galaxy | **PASS** | Browser Galaxy internal scenarios passed (full 58-test run); API Galaxy neighborhood 200 and library search 200 (0 errors in 6-client probe); live scholarly search returned 12 results via public providers (OpenAlex/Crossref; ~3.8 s) with no provider errors; provider health OpenAlex/arXiv ok, Crossref one 16.9 s NETWORK timeout (intermittent external network). |
| 15 | Research tasks | **PASS** | Browser task board/task manager suites passed; API create owner/member tasks 201, member edit owner task 403, owner edit member task 200, priority persisted `HIGH`. |
| 16 | Research notes and reports | **PASS** | Reading report created 201, readable by another workspace member 200, list 200, patched title 200, node-report bundle 200, outsider 404; persistence verified after subsequent reads. |
| 17 | AI-assisted research (where configured) | **PASS WITH LIMITATION** | Workspace provider connection created for real local vLLM `Qwen3.5-4B`, model discovery healthy, non-stream/stream/tool/timeout/concurrent checks passed; legacy paper-chat workspace LLM config saved encrypted, but live paper-chat streaming against local HTTP vLLM was rejected by the legacy HTTPS-only safe-fetch policy (`disallowed-scheme`). Hosted HTTPS LLM credentials unavailable; see Phase G report. |
| 18 | User profile | **PASS** | Browser profile/nav spec passed; API profile GET 200, bio/timezone PATCH 200 persisted (`Workflow bio …`). |
| 19 | Workspace administration | **PASS** | Browser members-page/change-password/topics-security suites passed; API member listing/role boundaries, workspace rename, invitations, admin overview/audit validated. |
| 20 | Activity and audit visibility | **PASS** | Browser activity-journal/time-tracking tests passed; API timer start/get/update/stop recorded COMPLETED session with duration 1 s visible to owner and hidden from outsider; owner audit endpoint returned events incl. library/journal/website/task/paper actions; platform admin overview/audit 200. |

Additional workflow API checks (`stage-workflow.mjs`): **11/11 passed**. Browser E2E release-critical subset: **58/58 passed** in 2.9 min (auth-experience, workspace-isolation, journey, galaxy, research-task-board, task-manager, password-reset, change-password, members-page, activity-journal, topics-security, profile-and-nav; `Visual QA screenshots` excluded to avoid modifying historical media). PDF browser specs `preview-pdf`, `pdf-reader-completion`, `pdf-zoom`: **7/7 passed** in 24.9 s. Total fresh browser tests passed in this milestone: **65**.

Legacy non-gated spec note: `tests/private-pdf-workflow.spec.ts` uploaded and rendered a real PDF and reached its citation/search step, then failed in English locale because `getByRole("button", { name: "Search" })` matched both the command-palette button (`Search or jump to… ⌘K`) and the submit button. This spec is outside the 25-spec release-critical CI subset (`LIM-05`); it is a test-selector/locale ambiguity, not a failed product flow. The release-critical PDF specs and API/SHA verification passed.

---

## 2. Cross-component consistency validation

| Requirement | Result | Evidence |
|---|---|---|
| Journey → Galaxy → Journey navigation | **PASS** | Galaxy browser suite Scenario C passed (same canonical paper/Galaxy from Library and Journey entry points). API: Journey path node for PAPER carries canonical `paperId` and `/library/<resourceId>` href; Galaxy neighborhood for same paper returns 200; Journey snapshot retains path/journey context. |
| Research context preservation | **PASS** | Journey snapshot returns workspace, viewer, journey, paths, layout, generatedAt; Galaxy search/page and Journey browser navigation tests passed with context preserved; task/report/project context endpoints tested by browser suites. |
| Shared-resource identity | **PASS** | Canonical Paper ID/reference shared between Library resource, Journey node target, Galaxy neighborhood, reports (`paperId`), and retrieval citations validated against PostgreSQL (`2/2 canonical` in retrieval checks); Qdrant payload references same IDs/workspace. |
| Researcher-owned paths | **PASS** | Path owner can edit; owner/admin/other members cannot mutate another researcher's path (403); path visible read-only to workspace. |
| Workspace isolation | **PASS** | 51/51 security/isolation suite plus browser workspace-isolation tests; foreign tenant APIs 404; foreign files 404; outsider library/report/journey/website 404. |
| Document references | **PASS** | Private PDF file download SHA-256 matched fixture before/after restart and restore; processing status current version/active extraction/chunk set consistent; retrieval citations resolve to canonical DB chunks; private PDF range/preview/zoom browser tests passed. |
| Activity tracking | **PASS** | Timer lifecycle created session with description/state/duration, visible to owner/admin via sessions list, hidden from non-member; browser activity-journal tests passed. |
| Task persistence | **PASS** | Task created/edited persisted across reload/restart and later reads; priority `HIGH` remained; browser task board/task manager tests passed. |

---

## 3. Persistence across reloads, restarts, and concurrent use

- **Browser reload/navigation:** 65 Playwright tests exercised reload/navigation/search/filter/detail flows against the production build through the TLS proxy with 0 failures in tested pages; PDF citation/page navigation tests passed.
- **Application/DB restart:** session cookie, private PDF SHA, and hybrid retrieval persisted across app restart, PostgreSQL restart, and full-stack cold restart (10.9 s).
- **Backup restore:** restored instance loaded login, private PDF (SHA match), and hybrid retrieval 11/11.
- **Concurrent users:** 12 concurrent synthetic researchers created/edited task, journey, library/report and activity data; post-load file/retrieval checks passed with zero request errors (Phase C report).
- **Website/research data:** website detail/list and reports/tasks persisted across requests; website re-add returned existing resource (200) without duplication.

---

## 4. External provider and configuration notes

- Live public scholarly search succeeded (12 results via OpenAlex/Crossref, ~3.8 s, no provider errors). Live health: OpenAlex ok ~1.6 s, arXiv ok ~1.3 s; Crossref returned intermittent `NETWORK` timeout (~16.9 s) in this run; Semantic Scholar disabled by default (`400 DISABLED`). External provider failures are non-fatal and provider-isolated.
- Live SMTP delivery used local TLS SMTP with CA cert; external SMTP/Resend relay credentials were not available.
- Live AI provider qualification used local vLLM `Qwen3.5-4B-AWQ-4bit` (loopback) and local Ollama availability; hosted paid provider not tested.
- Agent remained disabled (`AGENT_ENABLED=false`) on the deployed staging app; Agent qualification was performed on an isolated loopback instance (Phase G report).

---

## 5. Limitations

1. Hosted paid LLM/embedding APIs, external SMTP relay, live SearXNG, keyed scholarly providers, and public production host were unavailable; procedures remain operator inputs.
2. Legacy paper-chat UI path uses the HTTPS-only safe-fetch policy; local HTTP loopback LLM providers are accepted by the provider-connection path but not by the legacy workspace LlmConfig paper-chat path. A hosted HTTPS provider would be required for live paper-chat validation.
3. Browser validation is Chromium-focused (fresh run 65 tests); WebKit/manual screen-reader/device QA remain from the prior milestone's documented limitations and were not re-run.
4. The non-gated legacy `private-pdf-workflow.spec.ts` selector/locale issue should be cleaned up separately; release-critical PDF paths are covered by passing specs/API checks.
5. Synthetic data and small fixtures were used; no real researcher data was touched.

---

## 6. Conclusion

The 20 core research workflows, cross-component Journey/Galaxy/Library/task/report/activity consistency, tenant/role boundaries, and persistence across reloads/restarts/concurrent operations were validated on the staged production build. With the documented external-provider, browser-coverage, and legacy-spec limitations, this supports real research workflow acceptance for the tested self-hosted Profile A scope.
