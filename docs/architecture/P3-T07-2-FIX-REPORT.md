# P3-T07-2 — Contribution Filter Option Retention and Workspace Isolation: Fix Report

**Status:** `FIXED` — T07-2 retention and the C4-R Workspace-isolation defect are both corrected; targeted and full regression are green.
**Date:** 2026-11-29 (original T07-2) · 2026-12-02 (C4-R update)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD at C4-R:** `feat/llm-api-key-encryption` / `2007ca2b51293177af4e1d2105e8ffecb4be5a8e`
**Scope:** P3 residual finding T07-2 and its C4-R Workspace-isolation follow-up. No P3 API contract, schema, migration, visibility rule, authorization policy, cookie or server-side contract was changed.

> **Status discipline.** “Verified” means checked in code, tests or executed commands. “Inferred” means a reasoned conclusion from framework behaviour. This report does **not** claim that T06-1, T07-3, T07-4 or the whole P3-T07 delivery is complete.

---

## 1. Original finding (T07-2)

`docs/architecture/P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md:60-68`:

> T07-2 — MEDIUM — filter option lists are rebuilt from the (cleared) loaded page during every filter change. During a reset fetch `items` is `[]`, so paper/contributor `<option>` lists collapse while the select's `value` still holds the previous filter. A zero-result filter can make the selected option disappear.

The audit correctly distinguished this from the **authorized product limitation** that options are derived from already-visible results (Decision D, `P3-T07-IMPLEMENTATION-REPORT.md:121`). Incomplete enumeration remains a limitation; transiently destroying the visible choices is the defect fixed here.

---

## 2. Original root cause

Before the first fix:

- `apps/web/components/contribution-panel.tsx` called `setItems([])` at the start of every reset fetch.
- `paperOptions` and `contributorOptions` were `useMemo` values derived directly from `items`.
- Clearing `items` therefore emptied both dropdowns while the current `filters` values were still selected, and a zero-result response kept them empty.

No security boundary was involved: the options contain only artifacts/authors already returned by the visibility-filtered API.

---

## 3. Original implementation (T07-2)

### 3.1 Pure merge helpers

`apps/web/lib/contribution-ui.ts`:

- `mergePaperOptions(existing, incoming)` keeps every known `{id,title}`, adds newly loaded papers, de-duplicates by id and sorts by title.
- `mergeContributorOptions(existing, incoming)` does the same for `{id,name}` contributors, never adding email/role/snapshot fields.

The previous `derivePaperOptions`/`deriveContributorOptions` helpers remain exported and unchanged for their existing contract/tests.

### 3.2 Panel state

`apps/web/components/contribution-panel.tsx` adds state for the accumulated choices and merges them on each successful page:

```ts
setPaperOptions((previous) => mergePaperOptions(previous, page.items));
setContributorOptions((previous) => mergeContributorOptions(previous, page.items));
```

The reset path still clears `items` and the cursor and shows the loading state, but no longer clears the known filter choices. A zero-result page leaves the previous choices selectable. Topic options remain derived from the separately fetched topic list plus the current items.

### 3.3 Limitation of the first fix (verified)

The accumulated options were **only ever merged, never reset**. The panel had no dependency on `workspaceId` for that state and no remount key. That is harmless while the Workspace is constant, but it leaves a Workspace-transition defect, documented as C4-R below.

---

## 4. C4-R — Workspace-transition state-retention defect

### 4.1 What happens on a Workspace switch (verified)

`apps/web/components/workspace-switcher.tsx:53-70` changes the session Workspace with:

```ts
const response = await fetch("/api/workspaces/switch", { ... });
...
router.refresh();
```

`router.refresh()` re-fetches the Server Component payload and updates the page’s props. It does **not** unmount the existing client component tree when the route and component identity stay the same. **Inferred:** therefore `ContributionPanel` received a new `workspaceId` prop while retaining its React state.

### 4.2 Consequence before C4-R (inferred from verified code)

Because `filters`, `paperOptions` and `contributorOptions` were not keyed or reset by `workspaceId`:

- Workspace A’s paper titles and contributor names could remain visible after switching to Workspace B and would then be merged with Workspace B’s choices.
- A selected `paperId` or `memberId` from Workspace A could remain selected in Workspace B.
- The effect would issue a Workspace-B request carrying a Workspace-A filter id. The server remains authoritative (it would filter or return empty), so this is a client-side stale-metadata/UX defect, not an authorization bypass. It is still incorrect because Workspace-specific UI state must not survive a tenant transition.

**Verified:** before C4-R there was no `key={workspaceId}` and no reset effect in `contribution-panel.tsx`; `filters` was initialized once with `useState<ContributionFilters>({})`; option state was append-only.

---

## 5. C4-R implementation

`apps/web/components/contribution-panel.tsx:34-38` now splits the component into a state-free outer boundary and a keyed stateful panel:

```tsx
export function ContributionPanel({ workspaceId }: { workspaceId: string }) {
  return <WorkspaceContributionPanel key={workspaceId} workspaceId={workspaceId} />;
}

function WorkspaceContributionPanel({ workspaceId }: { workspaceId: string }) {
  // filters, items, cursor, status, topics, paperOptions, contributorOptions ...
}
```

### Why this satisfies the requirement

- The outer component owns no state. Its child key is the authoritative `workspaceId`.
- A Workspace transition changes the key, so React unmounts the old panel and mounts a fresh one. **Every** Workspace-specific client value is destroyed: `filters`, `paperOptions`, `contributorOptions`, `items`, `cursor`, `topics`, `status`, `loadingMore`, and the in-flight `requestId` guard.
- The fresh mount cannot render or submit the previous Workspace’s selections because its initial `filters` is `{}` and its initial option arrays are empty.
- Within one Workspace the key is stable across filter changes, cursor changes and empty/reset fetches, so the intended T07-2 retention still works.
- No API, schema, migration, visibility predicate, cookie or authorization code changed. The server remains the authority for every request.

---

## 6. Regression tests

### 6.1 New component-level test

**File:** `apps/web/components/contribution-panel.test.tsx` (new; `// @vitest-environment jsdom`).

**Test 1 — “discards the previous Workspace’s options and selections and never submits them”** (`:91`):

1. Renders `ContributionPanel workspaceId="ws-a"`.
2. Waits for Workspace A’s paper option “Alpha Paper” and contributor option “Alice”.
3. Selects `paper-a` and `user-a`.
4. Confirms Workspace A issued a request containing both `paperId=paper-a` and `memberId=user-a` (baseline).
5. Clears the fetch mock and rerenders **the same component** with `workspaceId="ws-b"`, mirroring the prop update performed by `router.refresh()`.
6. Asserts the transition render itself has empty paper/contributor select values and no Workspace A options (`:117-120`).
7. Waits for Workspace B’s “Beta Paper” and “Bob”; asserts no “Alpha Paper”/“Alice” option or text remains.
8. Asserts every contribution request made while viewing Workspace B contains neither `paper-a`, `paperId=`, nor `memberId=` (`:145-147`).

**Test 2 — “retains known options within the same Workspace when a reset fetch returns no rows”** (`:151`):

1. Loads Workspace A and “Alpha Paper”.
2. Selects `paper-a`, whose filtered response is empty.
3. Asserts the empty state appears while the already-authorized “Alpha Paper” option and the selected value remain.

**Test-scope limitation:** this is a jsdom component test that simulates the prop transition on one React root. It does not drive a real Next.js router refresh or a browser session. The router behavior is evidenced by `workspace-switcher.tsx`; the test verifies the component contract that the page relies on.

### 6.2 Existing tests preserved

`apps/web/lib/contribution-ui.test.ts` remains the helper contract suite (including the three original T07-2 retention cases). `apps/web/components/contribution-ui.test.tsx` remains the presentational component suite. No assertion was weakened.

---

## 7. Verification results (executed 2026-12-02)

| Check | Command | Result |
|---|---|---|
| Targeted contribution suites | `CI=1 pnpm --filter @paper-viewer/web exec vitest run lib/contribution-ui.test.ts components/contribution-ui.test.tsx components/contribution-panel.test.tsx` | **3 files passed; 23 tests passed** (14 helper + 7 presentational + 2 new panel) |
| Full web unit suite | `CI=1 pnpm --filter @paper-viewer/web exec vitest run` | **121 files passed, 21 skipped; 1,034 tests passed, 193 skipped, 0 failed** |
| Web typecheck | `pnpm --filter @paper-viewer/web lint` (`tsc --noEmit`) | **PASS, exit 0** |
| Whitespace | `git diff --check` | **clean** |

Skipped tests remain the existing gated database/environment suites; they are not counted as passed.

---

## 8. Test-infrastructure change (approved for C4-R)

The component test requires a DOM environment, which the repository did not previously have.

`apps/web/package.json` devDependencies added:

| Package | Spec | Installed |
|---|---|---|
| `jsdom` | `^31.0.1` | `31.0.1` |
| `@testing-library/react` | `^16.3.3` | `16.3.3` |
| `@testing-library/dom` | `^10.4.2` | `10.4.2` |

`pnpm-lock.yaml` was updated accordingly. **Lockfile note (verified side effect):** re-resolution also normalized `unpdf@1.6.2`’s optional `@napi-rs/canvas` peer snapshot. The application uses only `extractText`/`getDocumentProxy` from `unpdf` (`apps/web/lib/pdf-extract.ts:1`); no `@napi-rs/canvas` or page-rendering path is used, so this lockfile-only normalization does not alter an exercised runtime path. It is recorded here rather than hidden.

---

## 9. Remaining P3 findings (unchanged)

| ID | Status after C4-R | Notes |
|---|---|---|
| T06-1 | **OPEN** | Documentation claim at `P3-T06-IMPLEMENTATION-REPORT.md:34` still says “≤ 7”; not changed. |
| T07-3 | **OPEN** | `visibility-badge.tsx:23-27` still relies on `aria-label` on a generic `<span>`; unrelated. |
| T07-4 | **OPEN** | HTTP PDF fixture vs HTTPS-only `safeFetchUrl`; test infrastructure only; do not weaken the guard. |

**P3 delivery status:** T07-2 and its C4-R Workspace-isolation follow-up are resolved. The prior P3 delivery can be described as stabilized with documented LOW/INFORMATIONAL limitations (T06-1, T07-3, T07-4). It is not claimed that those findings are fixed, and this report does not declare broader P3-T07 completion.

---

## 10. Final acceptance status

| Criterion | Result |
|---|---|
| Same Workspace + empty/reset fetch retains intended options | **PASS** (new component test + existing helper tests) |
| Different Workspace discards every previous option and selection | **PASS** (keyed remount; transition assertions) |
| No stale Workspace-A filter id submitted while viewing Workspace B | **PASS** (request assertions) |
| Existing contribution helper/presentational tests preserved | **PASS** (23 targeted tests) |
| Typecheck and whitespace | **PASS** |
| No API/schema/authorization change | **PASS** (diff inspection) |

**C4-R status: PASS.** This report is delivered in the isolated C4-R commit with subject `fix(contributions): isolate filter state across workspaces`. No push was performed.
