---
name: literature-review
description: Run a cited literature review across workspace papers.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, literature, synthesis]
    category: research
---

# Literature Review Skill

This skill turns a broad research question into a structured, cited review of
the papers the current Workspace already contains. It does not fetch external
papers and does not invent citations.

## When to Use

Use for requests such as "review the literature on X", "what does my library
say about X", or "give me a state of the art summary". Do not use it when the
user asks about a single paper; use `research_get_paper` directly.

## Prerequisites

- A readable Workspace with papers and extracted document evidence.
- The read-only `researchflow` tools are available. If
  `research_list_allowed_tools` does not list them, stop and report that the
  research toolset is unavailable.

## How to Run

1. Call `research_get_run_context` to confirm the Workspace and any Project,
   Topic or Task scope.
2. Call `research_list_library` and `research_search_papers` to bound the
   candidate set. Never assume the whole global corpus is in scope.
3. For each research theme, call `research_search_evidence` with a focused
   query, then `research_read_evidence` for the most relevant chunks.
4. Synthesize by theme, not paper by paper. Cite every claim with the
   canonical citation returned by the tool.
5. Create the review with `research_create_report_draft`, passing the evidence
   handles used in the synthesis in `evidenceIds`. Keep inference and
   evidence-backed statements visibly separate.
6. Offer publication; call `research_propose_report_publication` only when the
   user asks to publish. That tool stages an approval and does not publish.

## Quick Reference

| Goal | Tool |
|---|---|
| Confirm scope | `research_get_run_context` |
| Find papers | `research_search_papers`, `research_list_library` |
| Find passages | `research_search_evidence` |
| Read a passage | `research_read_evidence` |
| Save the review | `research_create_report_draft` |
| Add a section | `research_update_report_draft` |
| Offer publication | `research_propose_report_publication` |

## Procedure

1. Restate the review question and the Workspace/Project scope in one sentence.
2. Build a candidate list. Prefer 5-15 papers; state when the list is bounded.
3. Group candidates into 2-5 themes that answer the question.
4. For each theme, retrieve evidence and write a short synthesis paragraph.
   Put the citation marker immediately after the supported claim.
5. Note agreements, contradictions and clearly missing evidence.
6. End with a short "What the evidence does not show" section.

## Pitfalls

- Do not treat a paper abstract as sufficient evidence for a specific claim.
- Do not merge two papers into one citation marker.
- Do not claim coverage of papers outside the authorized Workspace.
- Do not write a paper-by-paper list when the user asked for a synthesis.

## Verification

Before answering, check that:

- every finding has a citation returned by the tools;
- page numbers and quoted text match `research_read_evidence`;
- the answer states the scope and any coverage limit;
- no citation refers to a paper the user cannot read;
- a DRAFT report, if created, contains only validated evidence handles;
- publication was proposed, not claimed as completed.
