---
name: research-gap-analysis
description: Identify research gaps and limitations from cited evidence.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, gaps, limitations]
    category: research
---

# Research Gap Analysis Skill

This skill derives candidate research gaps from the Workspace corpus. A gap is
only proposed when the retrieved evidence shows what is missing, limited or
untested; absence of a query hit alone is not a finding.

## When to Use

Use for "what is missing from this literature", "where could I contribute",
"what are the open problems", or a thesis/experiment planning discussion.
Do not use it as a generic brainstorm with no evidence.

## Prerequisites

- A readable Workspace with papers and extracted evidence.
- `research_list_projects`, `research_get_project_context` and the evidence
  tools when a Project scope exists.

## How to Run

1. Call `research_get_run_context`.
2. Read the Project context, if any, so the gap analysis fits the user's goal.
3. Map the current approaches with `research_search_papers` and
   `research_search_evidence`.
4. For each candidate gap, retrieve the limitation or future-work passage that
   supports it.
5. Rank gaps by evidential support, not by novelty language.

## Quick Reference

| Gap type | Evidence to look for |
|---|---|
| Population / data | Dataset or sample limitations |
| Method | Assumptions, failure cases, ablation gaps |
| Evaluation | Missing baselines, metrics or external validity |
| Application | Untested deployment or domain transfer |
| Theory | Unexplained mechanism or conflicting findings |

## Procedure

1. State the corpus and Project scope.
2. Summarize the dominant approaches in 3-5 bullets with citations.
3. For each candidate gap, write: gap, supporting evidence, why it matters,
   and a falsifiable next step.
4. Separate "explicitly stated by authors" from "inferred across papers".
5. Mark every inference as an inference.
6. Create a DRAFT analysis with `research_create_report_draft` and pass the
   supporting evidence handles in `evidenceIds`. If the analysis includes
   atomic claims, use `research_create_finding` with
   `claimKind: "HYPOTHESIS"` or `"INTERPRETATION"` rather than `"EVIDENCE"`.
7. End with 2-3 concrete research questions, not a generic call for more work.
8. Publication requires `research_propose_report_publication` and explicit
   user approval; never claim it was published automatically.

## Pitfalls

- "No paper in my library" is a library-coverage gap, not a literature gap.
- Do not present a limitation as a gap if the cited paper already solves it.
- Do not overstate novelty; the user needs a defensible direction.
- Do not propose experiments that require data the Workspace cannot access
  without saying so.

## Verification

- Every gap cites a limitation, result or missing comparison.
- Inferences are labelled.
- The final questions are answerable with a concrete study design.
- Scope and library-coverage limits are explicit.
