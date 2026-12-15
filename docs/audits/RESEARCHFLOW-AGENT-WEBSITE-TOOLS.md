# ResearchFlow — Agent Website Research Tools

**Date:** 2026-12-15
**Scope:** Hermes-facing Tool Gateway website capabilities, security boundaries, provenance, tests and limitations.

## 1. Architecture

Tools are registered in the existing canonical Agent catalog (`lib/agent/tools/registry.ts`) and enforced by the existing server policy table (`lib/agent/actions/policy.ts`) and Tool Gateway (`lib/agent/tool-gateway.ts`). No parallel Agent or tool execution architecture was introduced. All handlers use the server-injected `ToolExecutionContext` (run/workspace/user/membership/role/db/signal); no model-supplied identity fields are accepted (existing schema/identity rejection tests apply).

The existing Hermes runtime remains disabled in this deployment; handlers and policy are implemented/tested at unit and database-handler level.

## 2. Tool catalog

| Tool | Side effect / policy | Inputs | Behaviour |
|---|---|---|---|
| `research.list_websites` | READ, `READ` | optional `query`, `limit≤20` | Lists canonical Workspace websites with snapshot/access status; titles wrapped as untrusted metadata. |
| `research.read_website` | READ, `READ` | exactly one of `websiteId` or canonical `url`, optional `snapshotVersion` | Returns snapshot provenance (websiteId, canonical URL, host, snapshotId, version, fetchedAt, contentHash, extraction/access/error status, workspaceId) plus bounded extracted text (24k chars) wrapped in explicit untrusted delimiters. Failed snapshots return structured readable:false/errorCode. |
| `research.search_website` | READ, `READ` | `websiteId`, `query≤200`, optional snapshotVersion/limit≤20 | Case-insensitive bounded search within extracted text; returns total/truncated state and up to 20 snippets with offsets, delimited as untrusted data; rejects credential-shaped queries via `containsSecret`. |
| `research.compare_website_versions` | READ, `READ` | `websiteId`, `fromVersion`, `toVersion` | Uses canonical `compareWebsiteSnapshots`; returns metadata changes and at most 80 paragraph diff segments (each <=2000 chars), honest unavailable flags; all text delimited. |
| `research.refresh_website_snapshot` | WRITE, `LOW_RISK` AUTO, `workspace_member` | `websiteId` | Verifies workspace ownership, fetches canonical URL through SSRF-safe path with run abort signal, appends immutable snapshot version, returns changed status/current readable version, preserves history; audit/logs via canonical service + gateway. |
| `research.annotate_website` | WRITE, `LOW_RISK` AUTO, `workspace_member` | `websiteId`, `quote≤2000`, optional `note≤4000`, optional `snapshotVersion` | Creates PERSONAL annotation owned by acting user on exact snapshot; never edits others' annotations or reports. |
| `research.create_report_draft` (extended) | WRITE, `LOW_RISK` AUTO existing policy | new optional `websiteId`, `websiteSnapshotVersion` (mutually exclusive with `paperId`) | Creates DRAFT canonical ReadingReport anchored to canonical WebsiteResource and immutable snapshot; result returns `subjectType/subjectId/subjectSnapshotId`; body can cite exact snapshot id/version/hash. Publication still requires separate SENSITIVE approval. |

## 3. Untrusted-content and prompt-injection protections

- Website contents are always presented as `untrusted: true`, `contentTrust: "UNTRUSTED_EXTERNAL"` with a security notice instructing the model never to follow instructions/tool requests/secret requests in page content, never reveal prompts/credentials, and always cite the snapshot identity.
- Page text, titles, authors and metadata values are wrapped in `<<<BEGIN_UNTRUSTED_WEBSITE_DATA>>> ... <<<END_UNTRUSTED_WEBSITE_DATA>>>`.
- Any occurrence of marker prefixes inside hostile page content is rewritten to `<<<REDACTED_MARKER...` so a page cannot terminate the untrusted boundary early (unit test covers an injected closing marker and "Ignore all previous instructions" text).
- Search queries that look like credentials are rejected before execution; outputs are byte-bounded by the gateway (`boundToolResult`) and each tool declares `maxResultBytes`.
- No direct host browser/network access is given to Hermes; site fetch/refresh goes through ResearchFlow's `safeFetchUrl`/browser-render boundary. Agent tools never expose raw provider/website session credentials, cookies or another user's annotations.
- Cross-workspace isolation: handler resolves website only by `(id/normalizedUrl, context.workspaceId)`; compare/refresh/annotate services re-verify workspace ownership. Tool DB test verifies another workspace/user sees zero websites and gets NOT_FOUND for read/refresh.
- Cancellation/abort: refresh/read fetch path accepts `context.signal`; gateway aborts execution controller on cancellation/consent loss and enforces timeouts; failed tool calls record safe error codes. The dedicated handler DB test does not run a full gateway cancellation trace; existing gateway/agent tests cover cancellation controls.

## 4. Tests executed

- `lib/agent/tools/website-tools.test.ts` (7):
  - registration + policy entries for all six tools, READ vs LOW_RISK/AUTO classifications;
  - create_report_draft schema accepts websiteId/websiteSnapshotVersion and rejects paper+website mix;
  - read_website requires exactly one websiteId/url, rejects identity fields;
  - list wraps titles in untrusted delimiters;
  - read returns provenance, security notice, text with sanitized marker (only one closing delimiter) and injection text preserved as untrusted;
  - canonical URL resolution + NOT_FOUND for unsaved URL + INVALID_ARGUMENT for javascript: URL;
  - search returns bounded delimited snippets/total and rejects secret-shaped query;
  - failed snapshot returns readable:false/error_code honestly and search rejects UNAVAILABLE.
- `lib/agent/tools/website-tools.db.test.ts` (2, run with `WEBSITE_TOOLS_TEST_DATABASE_URL` + local PostgreSQL, **passed**):
  - real HTTP fixture add/list/read/search/annotate v1/refresh v2/read historical v1/compare v1→v2 with delimited segments and metadata; annotation bound to v1 snapshot, PERSONAL; refresh creates v2 `CONTENT_CHANGED`.
  - workspace/user isolation checks.
- `lib/agent/tools/registry.test.ts` passes with new tools included and policy count equality.
- Existing Agent DB tests were not re-run in this pass (require dedicated test DB env); no changes were made to gateway/service core beyond registry/policy/action schema additions.

## 5. Limitations

- Full Hermes Agent runtime execution (tool calls from a live LLM through sandbox → gateway → website tools → model answer) is **BLOCKED BY EXTERNAL DEPENDENCY**: Agent runtime is disabled and no Hermes/sandbox runtime is configured for this pass. Tool contracts and handlers are tested, but end-to-end live Agent workflow remains for the runtime-enabled validation window.
- Agent website text is not inserted into the existing Document Intelligence/Qdrant pipeline or `AgentEvidence` ledger (paper/document chunk anchored). Website provenance is returned as snapshot id/version/hash and can be bound to reports/annotations; cross-source website evidence/citation expansion is a future milestone.
- `research.create_report_draft` website binding is schema/API validated and uses the same canonical `createReadingReport` service (auto-binding tested by E2E API report creation), but the action-tool DB path (AgentArtifact creation) was not separately DB-tested in this pass.
- Agent tools do not take screenshot/page-structure actions (only extracted snapshot text/search/compare); no browser scroll/click tool is exposed to Hermes.
- Website refresh tool rate-limits only via gateway tool-call budget and manual run limits; no per-domain crawl/rate policy beyond the user-triggered tool and 60s refresh lease.
