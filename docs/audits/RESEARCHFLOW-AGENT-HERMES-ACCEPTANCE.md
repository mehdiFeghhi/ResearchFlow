# ResearchFlow — Agent and Hermes Acceptance Report

**Date:** 2026-12-15
**Scope:** Agent architecture, website tool integration, real local Hermes validation, limitations.

## 1. Architecture checks

- Canonical Agent entities retained: `Agent`, conversations, messages, runs, steps, tool calls, run events, approvals, artifacts, evidence, sandboxes, workspace settings; no parallel storage.
- Agent remains disabled by default; enabled deployments require named driver, internal secret, allowlist and egress policy. OCI/external drivers remain production path; process driver is explicitly dev-only (`AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true`, refused in production).
- Tool Gateway authenticates sandbox tokens, resolves identity server-side, validates strict schemas, enforces approval policy and workspace isolation.
- LLM proxy strips provider overrides, preserves tool-call conversation fields, records usage/cache metrics, and never sends provider keys into sandbox.

## 2. Defects fixed in this pass

1. Hermes plugin did not register website tools although gateway policy/catalog had them. Added six tools (`research_list_websites`, `research_read_website`, `research_search_website`, `research_compare_website_versions`, `research_refresh_website_snapshot`, `research_annotate_website`) to schemas and `plugin.yaml`; plugin v1.4.0 exposes 36 tools.
2. `research.create_report_draft` advertised `websiteId`/`websiteSnapshotVersion` but ignored them during execution. Implemented canonical website/snapshot validation and subject binding, plus `create_note` schema parity.
3. `ProcessSandboxDriver` always generated Hermes config with memory/skills enabled, ignoring `AGENT_MEMORY_ENABLED`/`AGENT_SKILLS_ENABLED` and write-approval settings; now forwards config values like OCI driver.
4. Agent console did not map website tool names to localized labels; added all six labels in six locales.

## 3. Automated tests

- Plugin contract tests: 11/11 (1 skipped because pinned Hermes runtime is not in default Python path), including manifest/registration parity and bounded website schemas.
- DB-backed Agent action test: **14/14 passed** (`lib/agent/actions/agent-actions.db.test.ts` against fresh disposable DB), including new website report/note binding and cross-workspace denial.
- Website tool DB test: **2/2 passed** (`lib/agent/tools/website-tools.db.test.ts`).
- Registry/policy/website unit tests: pass; website tools untrusted delimiters, marker escaping, secret-query rejection and provenance assertions verified.

## 4. Real local Hermes + Ollama validation (disposable DB, separate port)

Environment: isolated disposable PostgreSQL (`rf_agent_verify_*`) with all 80 migrations, local Next dev server + task worker, real Hermes Agent v1.0.0 (commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) from the pinned source tree, local Ollama `qwen2.5:7b-instruct`, process driver in development mode, memory/skills disabled for deterministic tool focus.

### Successful website workflow run

- Run: `cmxoxrlef0008i02gqf8hdp1c`; conversation: `cmxoxrkio0003i02gwohvn7on`; Hermes session: `dcb19ce4-5bd4-460f-b0bd-e6407442b792`; status **SUCCEEDED**; **9 events** persisted.
- Real tool calls through gateway: `research.list_websites` (200), `research.read_website` (200), `research.create_report_draft` (200); **4 tool calls total**, all succeeded.
- Canonical result created: `ReadingReport` id `cmxoxs4x3000hi02g6fax31cx`, title `Agent Website Findings`, status `DRAFT`, `subjectType=WEBSITE`, `subjectId=cmxoxr1qu0009i0xwaab6a299`, `subjectSnapshotId=cmxoxr1r0000bi0xw04tu61qx`; audit rows `AGENT_TOOL_CALLED` ×3/4 + `AGENT_ARTIFACT_CREATED` + `AGENT_RUN_COMPLETED` all SUCCESS.
- Evidence: `docs/audits/validation/agent-hermes-website-report.json`.

### Streaming cancellation run

- Run: `cmxoxu8x60018i02g8awznzbw`; cancel API returned 200 (CANCELLING); final status **CANCELLED**; **67 events** streamed/persisted including 65 `message.delta` frames; assistant message persisted as PARTIAL with streamed content.
- Evidence: `docs/audits/validation/agent-hermes-cancellation.json`.

### Honest local-model note

The local 7B model selected and executed website tools correctly, but after tool-only turns it returned an empty final message; Hermes surfaced its honest "No reply" warning and ResearchFlow persisted that status rather than fabricating an answer. Full Hermes OCI sandbox E2E, production tenant isolation and hosted-provider tool/answer quality remain deployment/credential-gated. Full Hermes Agent website research approval-driven workflow is covered by gateway DB tests, not claimed as a complete hosted-model run.
