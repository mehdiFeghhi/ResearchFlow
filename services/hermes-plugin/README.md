# researchflow_hermes — ResearchFlow plugin for Hermes Agent

M9-C plugin package (version 1.2.0). It uses only the published Hermes plugin
API and never imports ResearchFlow application code.

## What it registers

| Surface | M9-B |
|---|---|
| Toolset `researchflow` | 13 read-only tools (below) |
| Manifest | `kind: standalone` and explicit `provides_tools` (so Hermes does not auto-detect it as an exclusive memory provider) |
| Memory provider | None. M9-C enables Hermes' native `MEMORY.md`/`USER.md` in the sandbox config; the plugin does not register a second provider. |
| Provider profile | Written by the supervisor into `$HERMES_HOME/plugins/model-providers/researchflow/` |

Read-only tools:

- `research_search_papers`, `research_get_paper`
- `research_search_evidence`, `research_read_evidence`
- `research_list_topics`, `research_get_topic`
- `research_list_projects`, `research_get_project_context`
- `research_list_research_tasks`, `research_get_task_context`
- `research_list_library`
- `research_get_run_context`, `research_list_allowed_tools`

Every tool handler receives the Hermes-injected `session_id` and
`tool_call_id`, posts `{session_id, hermes_tool_call_id, args}` to the
ResearchFlow Tool Gateway with the scoped sandbox token, and returns bounded
JSON. The model cannot supply identity, Workspace, role or permissions; those
fields are absent from every strict schema and rejected by the gateway.

## Install into a sandbox home

Either install the package into the image:

```bash
uv pip install --python /opt/hermes/.venv/bin/python /opt/researchflow/hermes-plugin
```

or copy the directory as a Hermes user plugin:

```bash
cp -R services/hermes-plugin/researchflow_hermes \
  "$HERMES_HOME/plugins/researchflow_hermes"
```

The directory contains `plugin.yaml` and `__init__.py` with `register(ctx)`.
The image entrypoint performs this copy after the per-user home volume mounts.

## Tests

```bash
python3.12 -m unittest discover -s services/hermes-plugin/tests -v
```

The suite covers registration of all 13 tools, toolset isolation, strict
schemas, identity-field rejection, required arguments, missing-session
rejection, real HTTP posting to a fake gateway, and the absence of an external
memory provider. When the pinned Hermes runtime is installed, it also verifies
the retained compatibility shim against the real `MemoryProvider` ABC.

## Source-compatibility note

Hermes v1.0.0 `PluginContext.register_tool()` accepts `name`, `toolset`,
`schema`, `handler`, `check_fn`, `requires_env`, `is_async`, `description`,
`emoji`, `override` and `default_platforms`. It does **not** accept
`execution_timeout` or `max_result_size_chars`, even though `ToolEntry` has
those fields. The plugin therefore enforces a 30 s client timeout and a 64 KiB
result cap, and the Tool Gateway enforces the authoritative per-run bounds.
