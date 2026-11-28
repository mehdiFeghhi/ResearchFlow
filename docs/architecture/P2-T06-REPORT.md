# P2-T06 Report — Validation, Security & P2 Closure

**Task:** P2-T06 (final task of Phase P2)
**Date:** 2026-11-26
**Status:** **COMPLETE WITH DOCUMENTED LIMITATIONS**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

P2-T07 was not started. No schema or application behavior change was required for closure.

---

## 1. Executive summary

P2 is closed with the canonical Topic hierarchy, typed semantic relations, topic UI, paper-topic dual-write/filtering/classification and the legacy compatibility path intact. P2-T06 adds the closure evidence: migration inventory/rehearsal, route-level authorization/isolation E2E, a static guard against destructive legacy removal, and the explicit legacy-array retention decision.

The P2 migration chain is three additive migrations inside the 35-migration history. Fresh apply, re-apply and schema drift checks are clean. Core P2 unit/DB suites, targeted topic/library Playwright flows and the P2-T06 security matrix pass. The full browser suite still has 19 environment-dependent failures and 2 unrun tests, documented below; none are P2 authorization/isolation failures.

---

## 2. Implementation scope

P2-T06 scope from `P2-knowledge-hierarchy-plan.md`:

- full regression and disposable-DB migration rehearsal;
- zero schema drift;
- Playwright workspace-isolation + hierarchy coverage;
- Topic API authorization matrix;
- idempotent migration re-run;
- paper save/ingest/daily-digest regressions;
- explicit legacy-array deprecation decision;
- explicit boundary note that P2 is not the P5 knowledge graph;
- P2 exit documentation.

Delivered:

- `docs/architecture/P2-TOPIC-HIERARCHY.md` — model, authorization, migration runbook, legacy decision, P5 boundary.
- `apps/web/tests/topics-security.spec.ts` — real-route owner/admin/member/outsider/cross-workspace/archived-workspace matrix.
- `packages/db/tests/p2-closure-migrations.test.ts` — migration inventory and legacy-preservation guard.
- P2-T06 section/status updates in the plan and data-model docs.
- This report.

No P2-T07, no new product feature, no schema change.

---

## 3. Architecture and design decisions

### 3.1 P2 boundary

P2 owns canonical workspace Topic nodes, the adjacency-list hierarchy, typed `TopicRelation` edges, paper-topic links and bounded graph retrieval. It is **not** the P5 knowledge graph. There is no generic `KnowledgeRelation`, graph database, AI relationship inference or graph builder in P2.

### 3.2 Legacy-array decision

**Decision: keep `ResearchPreferences.topics`, `ResearchPreferences.keywords` and `WorkspacePaper.tags` as compatibility projections. Do not remove or deprecate them in P2.**

Rationale:

- not every deployment is guaranteed backfilled;
- `?tag=` and legacy chip fallback remain compatibility contracts;
- P2-T05 dual-write projects canonical names into tags but does not make the arrays safe to drop;
- removal requires a separately approved, backed-up cutover after a successful all-workspace backfill and a full dual-write release cycle.

P2-T06 does not authorize a destructive migration.

### 3.3 Migration policy

The P2 topic chain is:

- `20261124150000_topic_hierarchy`
- `20261125120000_topic_graph_relations`
- `20261125160000_topic_archive_batch`

They are additive and remain part of the 35-migration history. No completed migration was modified.

---

## 4. Changed files and responsibilities

### Added

- `apps/web/tests/topics-security.spec.ts` — P2-T06 authorization/isolation matrix.
- `packages/db/tests/p2-closure-migrations.test.ts` — migration history and legacy/non-destructive static guards.
- `docs/architecture/P2-TOPIC-HIERARCHY.md` — P2 model/operations/closure reference.
- `docs/architecture/P2-T06-REPORT.md` — this report.

### Modified documentation

- `docs/architecture/P2-knowledge-hierarchy-plan.md` — P2 complete status and T06 closure decisions.
- `docs/architecture/DATA_MODEL.md` — P2-T06 completion and legacy-array decision.

No application source, schema, API route or UI file was changed for P2-T06.

---

## 5. Database and schema changes

**None.** The schema and all migrations are unchanged. P2-T06 verifies the existing state rather than modifying it.

Migration evidence:

- fresh database `paper_viewer_p2t06_closure`: **35 migrations applied**;
- re-running `prisma migrate deploy`: “No pending migrations to apply.”;
- `prisma migrate status`: 35 migrations, database up to date;
- `prisma migrate diff` live DB → datamodel: **empty migration**;
- `prisma migrate diff` migrations → datamodel with shadow DB: **empty migration**.

---

## 6. API and frontend changes

None. P2-T06 tests existing behavior only. The security matrix exercises the real `/api/w/[workspaceId]/topics`, hierarchy, graph, relation and archived-workspace paths without changing their contracts.

---

## 7. Authorization and workspace isolation

P2-T06 adds an API-level Playwright matrix over real routes:

- MEMBER: can read topics, create a topic, create a relation, and is forbidden from rename/move/archive and non-owned relation updates.
- ADMIN: can rename and move topics.
- OWNER: can archive and restore.
- OUTSIDER: `404` on another workspace's topic list/detail/graph.
- Cross-workspace relation endpoint: `404 TOPIC_RELATION_ENDPOINT_NOT_FOUND`.
- Archived workspace: read returns 200, create/patch/relation writes return 403.

This complements the existing route-unit matrix in `apps/web/lib/topic-api.test.ts` and the P2-T03/P2-T05 service tests. The server remains the enforcement point; UI hiding is not treated as authorization.

No cross-workspace leak or unauthorized write was found.

---

## 8. Tests added

| Test file | Coverage |
|---|---|
| `apps/web/tests/topics-security.spec.ts` | Real-route role matrix, cross-workspace isolation, archived workspace write rejection |
| `packages/db/tests/p2-closure-migrations.test.ts` | 35+ migration inventory, PostgreSQL provider, no destructive legacy/topic drops, canonical model presence |

Existing P2 test suites were not weakened or rewritten.

---

## 9. Exact validation results

### Unit/API

| Suite | Result |
|---|---|
| `apps/web` | **68 files / 694 tests passed** |
| `packages/core` | **10 files / 70 tests passed** |
| `packages/db` unit | **25 passed**, 69 real-DB tests skipped without URLs |
| `packages/storage` | **2/2 passed** |

### Real PostgreSQL (fresh `paper_viewer_p2t06_test`, 35 migrations)

| Suite | Result |
|---|---|
| P2-T01 hierarchy | **17/17 passed** |
| P2-T02 backfill | **15/15 passed** |
| P2-T03 graph | **29/29 passed** |
| P2-T05 paper-topics | **8/8 passed** |

### Browser

| Suite | Result |
|---|---|
| `topics-security.spec.ts` | **4/4 passed** |
| P2-T04 `topics.spec.ts` | **3/3 passed** |
| P2-T05 `library-topics.spec.ts` | **3/3 passed** |
| Library filters/archived regression slice | **11/11 passed** |
| Combined targeted run | **21/21 passed** |

### Full browser suite

- **117 tests: 96 passed, 19 failed, 2 did not run.**
- All P2-T06 security tests and both P2-T05 library-topic tests passed in the full run.
- One P2-T04 hierarchy test timed out under load waiting for a success toast and passed in the 21/21 targeted rerun.
- The other failures are the previously documented environment/tooling failures:
  - PDF canvas/annotation/zoom/area tests (system Chromium cannot render the PDF canvas);
  - Markdown clipboard assertion;
  - password-reset flow with `RESEND_API_KEY` intentionally absent;
  - researchers new-tab timing.
- No test was changed to hide a failure.

### Build/static

| Check | Result |
|---|---|
| `pnpm -r lint` / typecheck | All workspaces passed |
| Next production build | Passed |
| `git diff --check` | Exit 0 |
| Fresh migration apply | 35/35 applied |
| Migration re-apply | No pending migrations |
| Live→schema diff | Empty |
| Migrations→schema shadow diff | Empty |

---

## 10. Known limitations and unresolved issues

1. Legacy arrays are intentionally retained; deprecation is deferred to a separately approved future cutover.
2. Full Playwright is not green in this environment because the bundled browser cannot be downloaded; system Chromium has PDF, clipboard and popup limitations unrelated to P2.
3. One P2-T04 browser flow is timing-sensitive under full-suite parallel load, though it passes targeted and did not indicate a product defect.
4. Application-level cycle/cached-depth invariants remain subject to direct-SQL bypass, as documented since P2-T01/T03.
5. P2 is not the P5 knowledge graph; P5 remains a later projection/feature.

---

## 11. Regression risks

- No application/schema changes were made in P2-T06, so runtime regression risk is minimal.
- The new route E2E assumes the current role predicates and archived-workspace resolver; future auth changes must update the matrix.
- The migration guard intentionally fails if a future migration drops the legacy arrays or canonical topic tables without updating the P2-T06 decision.

---

## 12. Git state at completion

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged files | 0 |
| Tracked modified files | 64 |
| Tracked deleted files | 3 (67 paths in `git diff`) |
| Untracked entries | 86 |
| Untracked files expanded | 176 |
| `git diff --check` | Clean (exit 0) |

No reset, clean, stash, checkout, branch switch, stage, commit or push was performed. All pre-existing user changes and untracked files remain preserved.

---

## 13. Completion verdict

**COMPLETE WITH DOCUMENTED LIMITATIONS**

P2-T06 closure evidence is implemented and validated: the P2 migration chain is idempotent and drift-free, the Topic authorization/isolation matrix passes at the real route layer, the legacy-array decision is explicit and protected, and the P2 architecture/exit documentation is complete. The full browser suite’s remaining failures are documented environment/tooling issues plus one targeted-passing timing-sensitive P2-T04 flow.
