# P5 — Phase 5 Closure Audit

**Status:** `CLOSURE AUDIT COMPLETE — PHASE 5 PARTIAL`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** Independent P5-T05 closure audit only. No new feature was implemented. One deletion-privacy defect found during the audit was fixed (Discussion tombstone retained `quotedText`/`pageNumber`); no historical implementation report was modified.

---

## 1. Closure decision

**Verdict: PARTIAL.**

The implemented P5 slice (`T5-1` through `T5-4`) is internally consistent, tenant-safe and verified. However, the authoritative roadmap’s Phase 5 acceptance criteria explicitly require citation attachment/resolution and explicit AI-answer publishing with `provenance=ai_assisted`. Neither exists in this repository because the Phase 4 citation/conversation substrate has not been implemented. Those are mandatory Phase 5 criteria, not merely optional polish, and there is no approved product-owner decision removing them from Phase 5 scope.

Consequently:

- `T5-1` — **PASS**
- `T5-2` — **PASS for the editor; citation attachment remains blocked**
- `T5-3` — **PASS for Discussion/report/finding publish; AI-answer publishing remains blocked**
- `T5-4` — **PASS**
- `T5-5` — **PARTIAL closure** because the roadmap’s citation/AI acceptance criterion is unmet.

This is not `FAIL`: no Phase 5 tenant-isolation breach, authorization bypass, data-loss regression or failing targeted Phase 5 test was found. It is not `PASS`: a mandatory roadmap criterion remains unimplemented.

---

## 2. Authoritative Phase 5 scope

`DEVELOPMENT_ROADMAP.md` Phase 5 defines:

- models: `ReadingReport`, `Finding`, `Citation` (owner), `Discussion`;
- Markdown editor;
- publish flow;
- permissions;
- APIs: report/finding/discussion CRUD, publish (AI answer → finding/discussion), citation attach;
- frontend: report editor, finding cards with citations, discussion threads, publish button;
- tests: CRUD + RBAC + citation-resolution + E2E publish answer with working citation;
- acceptance: a finding can cite an annotation, chunk or paper and the citation resolves; only explicit publish makes AI output shared; `provenance=ai_assisted` shown.

`IMPLEMENTATION_PLAN.md` gives the task sequence `T5-1 schema → T5-2 editor → T5-3 Discussion + publish → T5-4 permissions/audit → E2E`, with Phase 4 supplying the citation/conversation substrate.

### Documented conflict

The implementation reports treat Citation/AI-answer publishing as blocked by the absent Phase 4 substrate. That is technically correct, but the reports are implementation decisions, not an approved product-owner deferral. The roadmap still lists these as Phase 5 acceptance criteria. The audit therefore records the conflict rather than silently redefining Phase 5.

---

## 3. Phase 5 completion matrix

| Task | Required scope | Actual implementation | Evidence | Status |
|---|---|---|---|---|
| **T5-1** ReadingReport / ResearchFinding / FindingRelation | Additive schema, tenant-safe anchors, CRUD, publish, archive, D-02 sharing, D-11 attribution | Implemented | `packages/db/prisma/migrations/20261129180000_p5t01_reading_outputs/`, `packages/core/src/research-outputs.ts`, `apps/web/lib/research-outputs.ts`, report/finding routes, `research-outputs.db.test.ts`, Playwright | **PASS** |
| **T5-2** Markdown editor | Reusable safe editor with preview, bounds, report/finding integration | Implemented; citation attach absent | `apps/web/components/markdown-editor.tsx`, `markdown-editor.test.tsx`, `research-outputs-panel.tsx`, `markdown-renderer.tsx` | **PASS for editor; citation portion blocked** |
| **T5-3** Discussion + publish | Threaded Discussion, one anchor, reply integrity, visibility inheritance, publish flow | Discussion implemented; report/finding publish implemented; AI-answer publish absent | `migration 20261129190000`, `packages/core/src/discussions.ts`, `apps/web/lib/discussions.ts`, discussion API/UI, `discussions.db.test.ts` | **PASS for implemented scope; AI-answer publishing blocked** |
| **T5-4** Permissions & audit | Permission hardening, D-02-safe projections, contribution Activity, audit gaps | Implemented | `migration 20261129200000`, `research-outputs.ts`, `research-outputs-permissions.db.test.ts`, Activity API | **PASS** |
| **T5-5** Closure audit | Independent verification, deferred-work classification, closure report | This report; one tombstone privacy defect fixed | This document, full test/build/migration runs | **PARTIAL — full Phase 5 acceptance unmet** |
| Roadmap citation criterion | Finding can cite annotation/chunk/paper; resolution | No `Citation`, `DocumentChunk`, `Conversation`/`ConversationMessage` model or UI exists | Schema inspection; no migration | **BLOCKED — mandatory Phase 5 criterion** |
| Roadmap AI-answer publishing | Explicit publish of AI answer to finding/discussion with copied citations and `provenance=ai_assisted` | No Conversation/Citation substrate or publish path | ADR-014; schema inspection | **BLOCKED — mandatory Phase 5 criterion** |

---

## 4. Cross-task integration results

### ReadingReport — **PASS**

- Create/read/update/archive/publish/share implemented.
- WORKSPACE readable by active members; PERSONAL author-only.
- OWNER/ADMIN cannot read another author’s PERSONAL report.
- Hidden PERSONAL mutations return `404`; archived mutations return `409`.
- Archive is soft; no application hard delete.
- Author deletion retains row and snapshot; `formerMember` is attribution only.
- Publication and sharing remain separate; publication does not change visibility.
- Viewer-aware `findingCount` excludes invisible findings.

### ResearchFinding — **PASS**

- Create/read/update/archive/publish/share implemented.
- Report/paper anchors are same-Workspace; report anchor is visibility-checked.
- A WORKSPACE finding linked to the author’s PERSONAL report hides that report projection from other members.
- `reportId` filters against an inaccessible PERSONAL report return an empty page.
- `FindingRelation` has composite tenant FKs, self-loop check and unique edge key.
- D-11 author deletion retention verified.

### Discussion — **PASS for implemented anchors; task UI deferred**

- Exactly one anchor enforced by CHECK.
- Composite tenant FKs for report, finding and task anchors.
- Parent/reply anchor consistency enforced by composite self-FK, trigger and service.
- Visibility inherited from anchor; hidden PERSONAL anchor returns `404`.
- Tombstone clears body; audit found and fixed retained `quotedText`/`pageNumber`.
- Replies survive; D-11 author snapshot survives deletion.
- Report/finding discussion UI exists; task-anchored Discussion is schema/API-only.

### Activity and AuditEvent — **PASS**

- Report/finding CRUD/archive emit WORKSPACE-only contribution Activity with id-only metadata.
- PERSONAL mutations emit no shared Activity.
- Share/publish emit the two-log `CONTENT_SHARED`/`CONTENT_PUBLISHED` rows.
- Publication/share are transactional with their events.
- Discussion events are WORKSPACE-anchor-only.
- Audit metadata is id-only and actor/workspace snapshots survive deletion.
- Audit read route is OWNER-only and bounded.

### FindingRelation — **PASS for schema; graph API deferred**

- Table, composite FKs, self-loop CHECK and unique edge key are present.
- No mutation/traversal API or graph UI exists, as planned for the later graph phase.

### Citation integration — **BLOCKED**

- No `Citation` model, `DocumentChunk`, retrieval, citation resolution, finding citation UI or `provenance=ai_assisted` AI publish path exists.
- This is the principal reason Phase 5 cannot be closed as PASS.

---

## 5. Security audit results

| Check | Result |
|---|---|
| Active Workspace membership required | **PASS** — every P5 route uses the authoritative resolver |
| Former members revoked | **PASS** — live ACTIVE membership re-read per request; historical ids never authorize |
| PERSONAL author-only | **PASS** — central visibility predicate on reads and pre-mutation loads |
| OWNER/ADMIN no automatic PERSONAL access | **PASS** — hidden rows return `404`, not `403` |
| Cross-Workspace isolation | **PASS** — composite FKs + service scoping; DB tests |
| Parent-first authorization | **PASS** — find anchors, Discussion anchors and report anchors resolved first |
| Hidden PERSONAL behavior | **PASS** — `404` across report/finding/discussion mutations |
| Archived mutation behavior | **PASS** — update/publish/share reject; archive is idempotent |
| Publication vs sharing | **PASS** — publication does not alter visibility; sharing is author-only |
| Finding projection/count leakage | **PASS** — viewer-aware report projection and filtered count/filter |
| Discussion anchor leakage | **PASS** — inherited visibility and hidden-anchor `404` |
| Activity PERSONAL isolation | **PASS** — no PERSONAL contribution events |
| Audit metadata content | **PASS** — id-only sanitized metadata |
| Historical attribution authorization | **PASS** — snapshots are display-only |
| Discussion tombstone content retention | **FIXED during audit** — `quotedText`/`pageNumber` now cleared and serialized as null |

One residual privacy note remains: PERSONAL publication writes an id-only `AuditEvent` (established in P5-T03). It is OWNER-only and contains no content, but it reveals that a personal output id exists. This is documented as a limitation, not a closure blocker.

---

## 6. Database and migration audit

- P5 migrations are additive:
  - `20261129180000_p5t01_reading_outputs` — tables/enums/checks/FKs.
  - `20261129190000_p5t03_discussions` — Discussion table/checks/trigger/FKs.
  - `20261129200000_p5t04_permissions_audit` — six ActivityType enum values.
- T5-2 adds no migration.
- No applied migration was edited.
- Fresh disposable database `paper_viewer_p5_closure` applied all **46 migrations** cleanly.
- `prisma migrate status`: up to date on both the fresh closure DB and `paper_viewer_p4t08_test`.
- `prisma migrate diff`: **No difference detected** on both.
- Verified in PostgreSQL:
  - `Discussion_exactly_one_anchor` CHECK;
  - `Discussion_no_self_parent` CHECK;
  - `Discussion_body_not_blank_when_live` CHECK;
  - composite report/finding/task/self FKs;
  - `Discussion_enforce_thread_anchor_trigger`;
  - anchor/createdAt/id indexes and parent index;
  - `FindingRelation` self-loop/unique constraints and composite endpoints.
- D-11: nullable author/actor FKs and immutable snapshots retained; no cascade-delete of authored research history.
- Discussion deletion remains a tombstone; no hard-delete route.

No migration drift or integrity gap was found.

---

## 7. Test and build verification

### Full Vitest suite

Run with all P4/P5 database gates pointed at `paper_viewer_p4t08_test`:

| Package | Result |
|---|---|
| `packages/core` | **14 files, 105 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 skipped** |
| `apps/web` | **111 files, 1001 passed; 3 files / 38 skipped** |
| **Total** | **1145 passed, 125 skipped, 0 failed** |

Skipped tests are pre-existing P1/P3 database/environment gates; they are **not** counted as passing.

### Playwright

**Targeted Phase 5/P4 run:**

| Spec | Result |
|---|---|
| `tests/research-outputs.spec.ts` | **4 passed** |
| `tests/research-tasks.spec.ts` | **4 passed** |
| `tests/research-task-board.spec.ts` | **4 passed** |
| **Total** | **12 passed, 0 failed, 0 skipped** |

**Full Playwright attempt:** **106 passed, 25 failed, 8 did not run** (5.2 minutes, default parallel workers). Failures were dominated by unrelated PDF/annotation/topic/environment specs; one P5 Discussion spec and one P4 task spec hit the 30-second timeout under full parallel load, then passed in the targeted rerun. The full suite is therefore **not clean** and is reported as an environment/parallel-load limitation, not as a targeted Phase 5 functional failure.

### Static / database checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **succeeded**, 50 static pages |
| `prisma migrate status` | **46 migrations, up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 8. Deferred-work matrix

| Item | In Phase 5 scope? | Approved deferral? | Blocks closure? | Owner |
|---|---|---|---|---|
| Citation attachment / resolution | **Yes** — roadmap acceptance and API/frontend scope | No product-owner deferral; implementation reports call it blocked | **YES** | Phase 4 citation substrate (T4-1/T4-2), then Phase 5 citation slice |
| AI-answer publishing | **Yes** — roadmap/ADR-014 | No product-owner deferral; blocked by absent Conversation/Citation | **YES** | Phase 4 T4-4 Conversation + citation, then Phase 5 publish slice |
| FindingRelation graph API/traversal | No — Phase 7 graph work | Later-phase scope, not a Phase 5 criterion | No | Phase 7 / graph task |
| Knowledge Graph visualization | No — Phase 7 / v2 PROPOSED | Yes, later phase; v2 scope remains proposed | No | Phase 7 / graph task |
| Task-anchored Discussion UI | Schema/API is implemented; UI not required by T5-3’s report/finding scope | N/A — scope split | No | Future Phase 5 UI task or later collaboration task |
| Reactions, mentions, unread counts, moderation | No | Not approved | No | No authoritative owner assigned; do not invent |
| Unshare (D-02d) | No — explicitly deferred | Yes | No | Future deferred product decision |
| Audit read cursor pagination | No — P1 endpoint; T5-4 does not require it | N/A | No | Future audit/API hardening task |
| P4-T06 reviewer workflow | No — P4, gated by D-05b | Yes, decision-gated | No | P4-T06 after product approval |
| P3 annotation/comment retention debt | No — P3-T08/T09 | Yes, P3 debt | No | P3-T08/T09 |

---

## 9. Performance and maintainability findings

- **Potential N+1:** `reportSelect` uses a filtered `_count.findings` per report row. At the current page size (≤100, default 20) this is acceptable, but a future list endpoint should consider a grouped count query if report lists grow.
- **Indexes:** report/finding list order is `(updatedAt desc, id desc)` while indexes are `(workspaceId,status,updatedAt)`, `(workspaceId,archivedAt)` and visibility indexes. No exact `(workspaceId,updatedAt,id)` index exists; current scale does not justify a migration.
- **Activity:** `(workspaceId,createdAt)` supports the feed; the cursor also sorts by `id`, so a future composite `(workspaceId,createdAt,id)` index may help at scale.
- **Audit:** bounded by `limit` (≤200) but lacks cursor pagination; documented as follow-up.
- **Discussion:** anchor+createdAt+id indexes match the cursor order; good.
- **Permission logic:** domain predicates are centralized in `packages/core`; service-level checks remain explicit and domain-specific. Some duplication (e.g. read/create Discussion) is intentional and readable.
- **Transactions:** scoped to the mutation and its events; no unnecessary nested transactions found.

No performance defect was judged blocking for Phase 5 closure.

---

## 10. Blocking findings

1. **Citation attachment/resolution is absent.** The roadmap’s Phase 5 acceptance criterion cannot be met; no `Citation` model, chunk substrate, resolution UI or tests exist.
2. **AI-answer publishing is absent.** ADR-014’s explicit publish-to-finding/discussion path with copied citations and `provenance=ai_assisted` is not implemented.

All other findings are non-blocking deferred items, documented limitations, or the full-Playwright environment limitation.

---

## 11. Documentation and Git state

Created:

```text
docs/architecture/P5-CLOSURE-REPORT.md
```

Updated:

```text
docs/architecture/IMPLEMENTATION_PLAN.md
docs/architecture/DEVELOPMENT_ROADMAP.md
apps/web/lib/discussions.ts                 (audit defect fix: clear quote/page on tombstone)
apps/web/lib/discussions.db.test.ts         (regression coverage for the fix)
```

No historical implementation report was modified.

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged)
- Staged files: **none**
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.
- All prior P3/P4/P5 work remains in the working tree.

---

## 12. Recommended next step

The next authoritative implementation work is the missing **roadmap Phase 4 citation substrate** (`T4-1` retrieval through `T4-4` Conversation/citation persistence), because it is the dependency that blocks the remaining Phase 5 citation/AI-answer acceptance. After that, complete the Phase 5 citation attach/publish slice and the roadmap’s E2E criterion.

Do not start Phase 7 graph work as a substitute; FindingRelation graph APIs remain a later-phase, non-blocking deliverable.
