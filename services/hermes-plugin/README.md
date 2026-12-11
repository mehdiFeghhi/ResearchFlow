# researchflow_hermes — ResearchFlow plugin for Hermes Agent

M9-A plugin package. It uses only the published Hermes plugin API and never
imports ResearchFlow application code.

## What it registers

| Surface | M9-A |
|---|---|
| Toolset `researchflow` | `research_get_run_context`, `research_list_allowed_tools` |
| Manifest | `kind: standalone` and explicit `provides_tools` (so Hermes does not auto-detect it as an exclusive memory provider) |
| Memory provider | Inert stub (built-in memory disabled; M9-C activates scopes) |
| Provider profile | Written by the supervisor into `$HERMES_HOME/plugins/model-providers/researchflow/` |

Every tool handler receives the Hermes-injected `session_id` and
`tool_call_id`, posts `{session_id, hermes_tool_call_id, args}` to the
ResearchFlow Tool Gateway with the scoped sandbox token, and returns bounded
JSON. The model cannot supply identity.

## Install into a sandbox home

Either install the package into the image:

```bash
pip install /opt/researchflow/hermes-plugin
```

or copy the directory as a Hermes user plugin:

```bash
cp -R services/hermes-plugin/researchflow_hermes \
  "$HERMES_HOME/plugins/researchflow_hermes"
```

The directory contains `plugin.yaml` and `__init__.py` with `register(ctx)`.

## Tests

```bash
python3.12 -m unittest discover -s services/hermes-plugin/tests -v
```

The suite covers registration, toolset isolation, strict schemas, missing
session rejection, real HTTP posting to a fake gateway, and the inert memory
provider. When the pinned Hermes runtime is installed, it also verifies the
stub against the real `MemoryProvider` ABC.

## Source-compatibility note

Hermes v1.0.0 `PluginContext.register_tool()` accepts `name`, `toolset`,
`schema`, `handler`, `check_fn`, `requires_env`, `is_async`, `description`,
`emoji`, `override` and `default_platforms`. It does **not** accept
`execution_timeout` or `max_result_size_chars`, even though `ToolEntry` has
those fields. The plugin therefore enforces a 30 s client timeout and a 64 KiB
result cap, and the Tool Gateway enforces the authoritative per-run bounds.
