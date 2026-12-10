# M1 Final Verification — Audit Record

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `0729a5a33ccb9c6894f760d00282d608d9ab78bc`
**Scope:** Focused final audit of M1 only. No M2 work; no implementation changes; no commit or push.

> **Reconstruction note.** This record was written after the audit completed. No contemporaneous audit log was maintained. Commands, outputs, and decisions below are reconstructed from the actual shell session, captured command outputs, and the OpenCode session database. Reconstructed material is identified where it is not a direct capture. The recovered original test source in §5 is an exact extraction from the session database, not a reconstruction.

---

## 1. Final verdict

**`PASS WITH DOCUMENTED LIMITATIONS`**

Implementation correctness is **PASS**. Verification completeness is **PASS WITH DOCUMENTED LIMITATIONS**:

- The original V2 route test was recovered from the OpenCode session database and compared with the recreated test.
- The recreated test was augmented with the original test's missing assertions and now passes 7/7.
- The relevant Playwright project-filing suite passed 6/6 against the V2 route using an isolated database.
- The remaining limitations are E2E depth (no canonical chunk-ranking E2E) and no full-suite rerun after the test-only augmentation.

No implementation code was changed during this audit. No M2 work was started. No commit or push occurred.

---

## 2. Boundaries observed

- No source implementation changes.
- No schema or migration file changes.
- No dependency changes.
- No M2 work.
- No commit, push, merge, rebase, reset, clean, stash, or branch switch.
- No destructive operation against the shared development database.
- The recreated V2 route test was augmented, not overwritten with the recovered original.
- No unrelated pre-existing work was reverted.

---

## 3. Baseline and final Git state

### 3.1 Baseline at audit start

Captured with:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
git rev-parse HEAD
git rev-parse --abbrev-ref HEAD
git status --porcelain=v1 -uall | wc -l
git diff --cached --name-only | wc -l
```

Result:

```text
HEAD=0729a5a33ccb9c6894f760d00282d608d9ab78bc
BRANCH=feat/t3-3-chunk-persistence
STAGED=0
STATUS_COLLAPSED=37
STATUS_ALL=75
```

### 3.2 Final state

Captured after the audit:

```text
HEAD=0729a5a33ccb9c6894f760d00282d608d9ab78bc
BRANCH=feat/t3-3-chunk-persistence
STAGED=0
STATUS_COLLAPSED=37
STATUS_ALL=75
```

The `STATUS_ALL=75` value was captured before this audit record was created. After adding this untracked document, the corresponding value is `STATUS_ALL=76`; the collapsed status remains 37 and staged remains 0.

`git diff --check` completed with no output and exit status 0.

The V2 route and test are present:

```text
apps/web/app/api/w/[workspaceId]/retrieval/v2/route.ts
apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts
```

The recreated route test is the only existing implementation/test file changed by this audit (5,785 bytes before augmentation; 7,022 bytes after); this audit record was also created. The route implementation was not changed during the audit.

---

## 4. Audit execution history

### 4.1 Verify the current state and route files

Command:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
echo "HEAD=$(git rev-parse HEAD)"
echo "BRANCH=$(git rev-parse --abbrev-ref HEAD)"
echo "STAGED=$(git diff --cached --name-only | wc -l)"
echo "STATUS_COLLAPSED=$(git status --porcelain=v1 | wc -l)"
echo "STATUS_ALL=$(git status --porcelain=v1 -uall | wc -l)"
git status --porcelain=v1 -uall
ls -la "apps/web/app/api/w/[workspaceId]/retrieval/v2"
ls -la "apps/web/app/api/w/[workspaceId]/retrieval"
```

Observed:

- HEAD and branch matched the M1 baseline.
- No staged changes.
- V2 route and test were present.
- The legacy `retrieval/` directory contained only the `v2/` subdirectory, confirming the legacy route files were absent.

### 4.2 Search editor local history

Command:

```bash
grep -RIl --exclude='*.pyc' \
  "retrieval/v2\|retrieveCanonicalV2\|POST /api/w/\[workspaceId\]/retrieval" \
  "$HOME/.config/Code/User/History" 2>/dev/null
```

Result: no matches.

Interpretation: the original file was not present in VS Code local history.

### 4.3 Search the OpenCode snapshot store

Command:

```bash
grep -RIl --exclude='*.pyc' \
  "retrieveCanonicalV2\|POST /api/w/\[workspaceId\]/retrieval/v2\|retrieval/v2/route.test" \
  "$HOME/.local/share/opencode" 2>/dev/null
```

Result: matches in OpenCode shell-output files, but not a source copy of the route test.

The only snapshot repository found was:

```text
/home/mehd/.local/share/opencode/snapshot/accc58b6ff86890b478e16ee209a355a7cbd5d90/...
```

Its `config` recorded:

```text
worktree = /home/mehd/GamingSite-frontend
```

Interpretation: that snapshot was for a different project; it was not a snapshot of this repository.

### 4.4 Search shell history

Command:

```bash
grep -n "retrieval/v2/route.test\|retrieveCanonicalV2\|retrieval/v2" \
  "$HOME/.zsh_history" "$HOME/.bash_history" 2>/dev/null
```

Result: no matches.

Interpretation: the original file content was not recoverable from shell history.

### 4.5 Broad local search and discovery of candidate copies

Command (run in the background after the 180-second foreground timeout):

```bash
grep -RIl --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.next --exclude='*.pyc' \
  "mocks.retrieveCanonicalV2\|retrieval/v2/route.test.ts\|passes supported filters through to the service" \
  "$HOME" 2>/dev/null
```

Relevant matches:

```text
/home/mehd/.local/share/pnpm/store/v10/projects/44eeb1f25f4b39b757e19f910b9198c8/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts
/home/mehd/.local/share/opencode/opencode.db
```

Other matches were session shell outputs, the current recreated file, or documentation/tsbuildinfo files.

### 4.6 Check the pnpm store copy

Commands:

```bash
ORIG="/home/mehd/.local/share/pnpm/store/v10/projects/44eeb1f25f4b39b757e19f910b9198c8/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts"
NEW="/home/mehd/Researcher_Lab/paper-viewer/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts"
stat -c '%n inode=%i size=%s mtime=%y' "$ORIG"
stat -c '%n inode=%i size=%s mtime=%y' "$NEW"
diff -u "$ORIG" "$NEW"
```

Observed:

```text
inode=1236050 size=5785 mtime=2026-12-10 12:59:07
inode=1236050 size=5785 mtime=2026-12-10 12:59:07
```

The pnpm store file and the recreated file had the same inode and timestamp. They were the same hardlinked file, not an earlier original copy. `diff` produced no output.

Interpretation: the pnpm store was not a recovery source.

### 4.7 Recover from the OpenCode session database

The OpenCode database was found at:

```text
/home/mehd/.local/share/opencode/opencode.db
```

The relevant session was:

```text
ses_da3662448ffe3kCPTybSVchyRK  T3-7 canonical hybrid retrieval implementation
```

Query used to find the original write:

```bash
sqlite3 "$DB" "
SELECT m.id,
       json_extract(j.value,'\$.name'),
       json_extract(j.value,'\$.state.input.path'),
       length(json_extract(j.value,'\$.state.input.content'))
FROM session_message m, json_each(json_extract(m.data,'\$.content')) j
WHERE m.session_id='ses_da3662448ffe3kCPTybSVchyRK'
  AND json_extract(j.value,'\$.state.input.path') LIKE '%retrieval/v2/route.test.ts'
ORDER BY m.time_created;"
```

Result:

```text
msg_25ca51f69001zE9LsGH2nfkUOX|write|/home/mehd/Researcher_Lab/paper-viewer/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts|5600
msg_25cb90415001iMkSnRdy2PM5zD|read|/home/mehd/Researcher_Lab/paper-viewer/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts|
```

Extraction command:

```bash
DB=/home/mehd/.local/share/opencode/opencode.db
OUT=/tmp/opencode/original-v2-route.test.ts
mkdir -p /tmp/opencode
sqlite3 -noheader "$DB" "
SELECT json_extract(j.value,'\$.state.input.content')
FROM session_message m, json_each(json_extract(m.data,'\$.content')) j
WHERE m.id='msg_25ca51f69001zE9LsGH2nfkUOX'
  AND json_extract(j.value,'\$.state.input.path') LIKE '%retrieval/v2/route.test.ts';" > "$OUT"
```

Observed:

```text
recovered bytes=5601 lines=174
```

The extraction is one byte larger than the stored query length because the SQLite output included a trailing newline. The file content in §5 is the exact recovered content.

### 4.8 Compare original and recreated tests

Command:

```bash
diff -u /tmp/opencode/original-v2-route.test.ts \
  "/home/mehd/Researcher_Lab/paper-viewer/apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts"
```

The recreated test differed from the original in these material ways:

| Original assertion/capability | Recreated test before audit |
|---|---|
| Exact success headers (`Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`) | Only a substring check for `no-store` |
| Workspace scope forwarding with `scopeId: null` | Not covered; only paper/project scope |
| Invalid workspace scope with `scopeId`, unknown block kind, unknown filter field | Missing |
| Actual `retrievalErrorResponse` behavior for typed and unexpected errors | Error response was mocked, so the real mapping and leakage behavior were not exercised |

The original test also used a workspace-scope result fixture and a filter case with multiple block kinds. The recreated test retained its paper/project filter, signal propagation, authentication, and route-workspace assertions.

### 4.9 Add missing assertions

The recreated test was edited, not replaced. The additions were:

1. Exact success cache headers:

```ts
expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
expect(response.headers.get("Pragma")).toBe("no-cache");
```

2. Workspace-scope forwarding:

```ts
it("forwards workspace scope with a null scope id", async () => {
  const response = await POST(post({ scope: "workspace", query: " graph " }), PARAMS);
  expect(response.status).toBe(200);
  expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
    workspaceId: "ws-1",
    viewerId: "user-a",
    scope: "workspace",
    scopeId: null,
    query: "graph",
    signal: expect.any(AbortSignal)
  });
});
```

3. Additional invalid-body cases:

```ts
{ scope: "workspace", scopeId: "ws-1", query: "x" }
{ scope: "paper", scopeId: "p", query: "x", filters: { blockKinds: ["UNKNOWN"] } }
{ scope: "paper", scopeId: "p", query: "x", filters: { unknown: true } }
```

4. Real safe-error mapping instead of a mocked error response:

```ts
it("maps a typed retrieval error without leaking internal details", async () => {
  mocks.retrieveCanonicalV2.mockRejectedValue(
    new RetrievalV2Error("PROJECT_NOT_FOUND", "Project not found", 404)
  );
  const response = await POST(
    post({ scope: "project", scopeId: "project-1", query: "x" }),
    PARAMS
  );
  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
  await expect(response.json()).resolves.toEqual({
    error: "Project not found",
    code: "PROJECT_NOT_FOUND"
  });
});

it("maps an unexpected service failure to a generic 503 without internal details", async () => {
  mocks.retrieveCanonicalV2.mockRejectedValue(
    new Error("secret internal host qdrant.internal")
  );
  const response = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
  expect(response.status).toBe(503);
  const body = await response.json();
  expect(body).toEqual({
    error: "Retrieval is temporarily unavailable.",
    code: "RETRIEVAL_UNAVAILABLE"
  });
  expect(JSON.stringify(body)).not.toContain("qdrant.internal");
});
```

The `retrievalErrorResponse` mock and the module-level `@/lib/retrieval-v2/types` mock were removed so the route exercises the real safe-error implementation.

### 4.10 Route test result

Command:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
corepack pnpm --filter @paper-viewer/web exec vitest run \
  'app/api/w/[workspaceId]/retrieval/v2/route.test.ts'
```

Result:

```text
✓ app/api/w/[workspaceId]/retrieval/v2/route.test.ts (7 tests) 18ms
Test Files  1 passed (1)
Tests       7 passed (7)
```

### 4.11 TypeScript verification

Command:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
corepack pnpm --filter @paper-viewer/web exec tsc -p tsconfig.json --noEmit
```

Result: no output, exit status 0.

### 4.12 Isolated Playwright database setup

A dedicated database was created from the development connection's server and credentials, without using the shared development database for test data:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
set -a; source .env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS t3_7_m1_e2e_test;" \
  -c "CREATE DATABASE t3_7_m1_e2e_test;"
```

Migrations were applied by iterating the repository migration SQL files against the isolated database:

```bash
TEST_URL=$(node -e 'const u=new URL(process.env.DATABASE_URL); u.pathname="/t3_7_m1_e2e_test"; process.stdout.write(u.toString())')
for f in $(find packages/db/prisma/migrations -name migration.sql | sort); do
  psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$f" >> /tmp/t3_7_m1_e2e_migrate.log 2>&1
done
```

Result:

```text
isolated e2e database migrated
```

The shared development database was not used for destructive test operations.

### 4.13 Playwright attempt 1 — environmental failure

Command:

```bash
DATABASE_URL="$TEST_URL" \
AUTH_SECRET="m1-e2e-auth-secret-0123456789" \
INGEST_API_KEY="m1-e2e-ingest-key-0123456789" \
APP_URL="http://127.0.0.1:3000" \
NEXT_TELEMETRY_DISABLED=1 \
corepack pnpm --filter @paper-viewer/web exec playwright test \
  tests/project-filing.spec.ts --reporter=line --workers=1
```

Result: failed before app startup with:

```text
[WebServer] ERR_PNPM_BAD_PM_VERSION

This project is configured to use 10.30.3 of pnpm. Your current pnpm is v12.21.0.
Corepack invoked pnpm with this version, and pnpm does not switch versions
when running under corepack.
```

Classification: **environmental**, not an implementation failure. The Playwright `webServer` command (`pnpm dev`) inherited a nested pnpm/corepack version mismatch.

### 4.14 Playwright attempt 2 — successful run

The audit retried with the repository's direct pinned pnpm rather than nested `corepack pnpm`:

```bash
DATABASE_URL="$TEST_URL" \
AUTH_SECRET="m1-e2e-auth-secret-0123456789" \
INGEST_API_KEY="m1-e2e-ingest-key-0123456789" \
APP_URL="http://127.0.0.1:3000" \
NEXT_TELEMETRY_DISABLED=1 \
pnpm --filter @paper-viewer/web exec playwright test \
  tests/project-filing.spec.ts --reporter=line --workers=1
```

Result:

```text
Running 6 tests using 1 worker
...
  6 passed (43.0s)
```

The web server logged expected Next.js development warnings and an initial unauthenticated `/today` render error during login navigation. The Playwright tests passed.

Covered by the passing suite:

- owner creates a project, files a paper, and filters the library;
- ordinary member cannot manage projects or call the management API;
- cross-workspace project IDs are 404 and never enumerated or rendered;
- invalid project scope returns `404 PROJECT_NOT_FOUND` through V2;
- archived project remains readable and V2 retrieval returns `200`;
- disabled former member loses project access.

### 4.15 Isolated database cleanup

After the run:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
set -a; source .env; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS t3_7_m1_e2e_test;"
rm -f /tmp/t3_7_m1_e2e_migrate.log
```

Observed:

```text
DROP DATABASE
isolated e2e database dropped
```

No dev server remained listening on port 3000.

### 4.16 Final preservation and diff checks

Commands:

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
git rev-parse HEAD
git rev-parse --abbrev-ref HEAD
git diff --cached --name-only | wc -l
git status --porcelain=v1 -uall | wc -l
git diff --check
```

Observed:

```text
HEAD=0729a5a33ccb9c6894f760d00282d608d9ab78bc
BRANCH=feat/t3-3-chunk-persistence
STAGED=0
STATUS_COLLAPSED=37
STATUS_ALL=75
diff-check-ok
```

The count above was taken before this audit record existed. After its creation the working tree has one additional untracked document (`STATUS_ALL=76`); staged changes remain 0 and no tracked source file was changed by this documentation step.

Intentional deletions:

```text
apps/web/app/api/w/[workspaceId]/retrieval/route.test.ts
apps/web/app/api/w/[workspaceId]/retrieval/route.ts
apps/web/lib/documents/ocr/config.test.ts
apps/web/lib/documents/ocr/config.ts
apps/web/lib/documents/ocr/types.ts
```

These are the M1 legacy-route and OCR-scope removals. No other deletions were present.

---

## 5. Recovered original test source

This is the exact content recovered from OpenCode session message `msg_25ca51f69001zE9LsGH2nfkUOX`. It was saved to `/tmp/opencode/original-v2-route.test.ts` and was **not** written over the recreated test.

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveApiWorkspace: vi.fn(),
  retrieveCanonicalV2: vi.fn()
}));

vi.mock("@/lib/api-workspace", () => ({ resolveApiWorkspace: mocks.resolveApiWorkspace }));
vi.mock("@/lib/retrieval-v2/service", () => ({
  retrieveCanonicalV2: mocks.retrieveCanonicalV2
}));

import { POST } from "./route";
import { RetrievalV2Error } from "@/lib/retrieval-v2/types";

const PARAMS = { params: Promise.resolve({ workspaceId: "ws-1" }) };

function allowed() {
  return {
    error: null,
    context: {
      user: { id: "user-a", email: "a@example.test", name: "Alice" },
      workspaceId: "ws-1",
      workspace: { id: "ws-1", name: "Workspace one", status: "ACTIVE", deletedAt: null },
      role: "member",
      writable: true
    }
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/w/ws-1/retrieval/v2", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}

function result() {
  return {
    schemaVersion: 1,
    workspaceId: "ws-1",
    scope: { kind: "workspace", id: null },
    query: "graph",
    retrieval: {
      mode: "lexical",
      degraded: [],
      counts: {
        authorizedPapers: 1,
        eligibleDocuments: 1,
        denseGenerations: 0,
        lexicalCandidates: 1,
        denseCandidates: 0,
        denseValidated: 0,
        staleDenseHitsDropped: 0,
        invalidCandidatesDropped: 0
      }
    },
    limit: 10,
    items: []
  };
}

describe("POST /api/w/[workspaceId]/retrieval/v2", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveApiWorkspace.mockResolvedValue(allowed());
    mocks.retrieveCanonicalV2.mockResolvedValue(result());
  });

  it("uses the authoritative route workspace and viewer and sets no-store headers", async () => {
    const response = await POST(
      post({ scope: "workspace", query: " graph ", limit: 5 }),
      PARAMS
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("Pragma")).toBe("no-cache");
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "workspace",
      scopeId: null,
      query: "graph",
      limit: 5
    });
  });

  it("forwards a bounded filter set and rejects an injected workspace id", async () => {
    await POST(
      post({
        scope: "paper",
        scopeId: "paper-1",
        query: "graph",
        filters: {
          paperIds: ["paper-1"],
          pageRange: { from: 1, to: 4 },
          blockKinds: ["PARAGRAPH", "TABLE"]
        }
      }),
      PARAMS
    );
    expect(mocks.retrieveCanonicalV2).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      viewerId: "user-a",
      scope: "paper",
      scopeId: "paper-1",
      query: "graph",
      filters: {
        paperIds: ["paper-1"],
        pageRange: { from: 1, to: 4 },
        blockKinds: ["PARAGRAPH", "TABLE"]
      }
    });

    mocks.retrieveCanonicalV2.mockClear();
    const injected = await POST(
      post({ scope: "workspace", query: "graph", workspaceId: "ws-2" }),
      PARAMS
    );
    expect(injected.status).toBe(400);
    expect(mocks.retrieveCanonicalV2).not.toHaveBeenCalled();
  });

  it("rejects invalid queries, scopes, limits and filters", async () => {
    const cases: unknown[] = [
      { scope: "workspace", query: "" },
      { scope: "workspace", query: "x".repeat(2_001) },
      { scope: "workspace", query: "x", limit: 51 },
      { scope: "paper", query: "x" },
      { scope: "project", query: "x" },
      { scope: "universe", query: "x" },
      { scope: "workspace", scopeId: "ws-1", query: "x" },
      { scope: "workspace", query: "x", filters: { pageRange: { from: 4, to: 2 } } },
      { scope: "workspace", query: "x", filters: { blockKinds: ["UNKNOWN"] } },
      { scope: "workspace", query: "x", filters: { unknown: true } }
    ];
    for (const body of cases) {
      const response = await POST(post(body), PARAMS);
      expect(response.status).toBe(400);
    }
    expect(mocks.retrieveCanonicalV2).not.toHaveBeenCalled();
  });

  it("returns stable error codes without leaking internal details", async () => {
    mocks.retrieveCanonicalV2.mockRejectedValue(
      new RetrievalV2Error("RETRIEVAL_UNAVAILABLE", "Retrieval is temporarily unavailable.", 503)
    );
    const unavailable = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
    expect(unavailable.status).toBe(503);
    await expect(unavailable.json()).resolves.toEqual({
      error: "Retrieval is temporarily unavailable.",
      code: "RETRIEVAL_UNAVAILABLE"
    });

    mocks.retrieveCanonicalV2.mockRejectedValue(new Error("secret internal host qdrant.internal"));
    const unexpected = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
    expect(unexpected.status).toBe(503);
    const body = await unexpected.json();
    expect(body.code).toBe("RETRIEVAL_UNAVAILABLE");
    expect(JSON.stringify(body)).not.toContain("qdrant.internal");
  });

  it("propagates unauthenticated and non-member resolver failures", async () => {
    mocks.resolveApiWorkspace.mockResolvedValue({
      context: null,
      error: Response.json({ error: "denied" }, { status: 404 })
    });
    const response = await POST(post({ scope: "workspace", query: "x" }), PARAMS);
    expect(response.status).toBe(404);
    expect(mocks.retrieveCanonicalV2).not.toHaveBeenCalled();
  });
});
```

---

## 6. Additional assertions now present in the recreated test

The recreated test now contains seven tests:

1. `uses the authoritative route workspace and viewer`
2. `forwards workspace scope with a null scope id`
3. `passes supported filters through to the service`
4. `rejects malformed bodies and unknown fields`
5. `propagates unauthenticated and non-member resolver failures`
6. `maps a typed retrieval error without leaking internal details`
7. `maps an unexpected service failure to a generic 503 without internal details`

The additions from the recovered original are:

- exact `Cache-Control` and `Pragma` header assertions;
- workspace-scope forwarding with `scopeId: null`;
- workspace scope with a forbidden `scopeId`;
- unknown block kind rejection;
- unknown filter field rejection;
- real safe-error mapping for typed and unexpected failures;
- explicit no-leak assertion for an internal host string.

The recreated test also retains assertions not present in the recovered original:

- paper-scope forwarding;
- project-scope filter forwarding;
- `request.signal` propagation;
- no-store assertion on resolver failure;
- no-store assertion on typed service error.

---

## 7. Test evidence summary

| Check | Result | Notes |
|---|---|---|
| V2 route unit test | **7 passed** | `vitest run app/api/w/[workspaceId]/retrieval/v2/route.test.ts` |
| TypeScript | **PASS** | `tsc -p tsconfig.json --noEmit`, no output |
| Playwright project-filing E2E | **6 passed (43.0s)** | Isolated `t3_7_m1_e2e_test` database |
| Playwright attempt 1 | **Environmental failure** | `ERR_PNPM_BAD_PM_VERSION`; app never started |
| `git diff --check` | **PASS** | No output |
| Full web suite (prior M1 run, not rerun here) | **1,380 passed / 331 skipped** | Prior execution; not re-executed during this audit |
| Canonical retrieval DB suites (prior M1 run) | **44 passed** | 25 retrieval + 19 document-handler tests; not rerun here |

The E2E suite does not exercise canonical chunk ranking with seeded documents. That behavior remains covered by the PostgreSQL integration suites, not Playwright.

---

## 8. Preservation verification

### 8.1 V2 route implementation

`apps/web/app/api/w/[workspaceId]/retrieval/v2/route.ts` was present and unchanged during the audit. It contains the final M1 implementation: strict validation, filter forwarding, `request.signal`, no-store responses, and safe error mapping.

### 8.2 V2 route test

`apps/web/app/api/w/[workspaceId]/retrieval/v2/route.test.ts` is present. It was not overwritten by the recovered original; it was augmented with the missing assertions.

### 8.3 Deletions

The only deletions are the intentional M1 removals:

- legacy retrieval route and its test;
- the OCR config/types/test module.

No other tracked deletion was present. The legacy `retrieval/` directory now contains only `v2/`.

### 8.4 Unrelated work

Pre-existing modified and untracked files outside M1 remain present. No unrelated source file was modified during this audit. No implementation code was changed.

### 8.5 Git

- HEAD: `0729a5a33ccb9c6894f760d00282d608d9ab78bc`
- Branch: `feat/t3-3-chunk-persistence`
- Staged: `0`
- Working tree: 37 collapsed / 75 `-uall` entries
- No commit, push, merge, rebase, reset, clean, stash, or branch switch
- No M2 work started

---

## 9. Documented limitations

1. **E2E depth.** The Playwright project-filing suite validates V2 route behavior, scope handling, authorization, and error mapping, but it does not seed canonical documents or assert chunk ranking/evidence output.
2. **Full suite not rerun after test-only augmentation.** The full web suite result is from the prior M1 implementation run. This audit reran the affected route test and TypeScript check, not the entire suite.
3. **E2E attempt 1 environmental failure.** The first Playwright invocation failed on nested pnpm/corepack version selection; the retry with direct pinned pnpm passed. This is recorded as environmental, not implementation failure.
4. **Recovery source.** The original test was recovered from the OpenCode session database, not from editor history, shell history, or a filesystem backup. The exact extracted source is included in §5.
5. **No M2.** Multilingual retrieval, Qdrant payload v2, pagination, typed citation DTO, evaluation, and operational readiness remain outside this audit.

---

## 10. Final statement

M1 implementation correctness is **PASS**. Verification is complete for the route test, TypeScript, and relevant Playwright E2E, with the documented limits above.

**Final M1 verdict: `PASS WITH DOCUMENTED LIMITATIONS`.**
