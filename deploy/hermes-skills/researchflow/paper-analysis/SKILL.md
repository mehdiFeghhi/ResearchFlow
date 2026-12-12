---
name: paper-analysis
description: Analyze one paper's objectives, methods, findings and limitations.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, paper, analysis]
    category: research
---

# Paper Analysis Skill

This skill produces a cited analysis of one Workspace paper and can persist the
result as a DRAFT finding. It does not summarize the abstract alone and does not
turn model inference into established evidence.

## When to Use

Use when the user names one paper or asks for its objectives, method, results,
limitations or evidence-backed claims. Use `research_search_evidence` scoped to
the paper and read the actual passages.

## Prerequisites

- The paper is readable in the current Workspace and has extracted evidence.
- `research_get_paper`, `research_search_evidence`, `research_read_evidence`,
  `research_create_finding`.

## Procedure

1. Call `research_get_run_context` and `research_get_paper`.
2. Retrieve the objective, method, evaluation and limitation passages with
   `research_search_evidence` using `scope: "paper"` and the canonical paper id.
3. Read each passage with `research_read_evidence`; keep the handles.
4. Write a short structured analysis: objective, method, data/evaluation,
   findings, limitations, and open questions.
5. For each atomic conclusion the user wants recorded, call
   `research_create_finding`:
   - `claimKind: "EVIDENCE"` only when the cited passage directly states it;
   - `claimKind: "INTERPRETATION"` for synthesis or implication;
   - `claimKind: "HYPOTHESIS"` for a proposed explanation;
   - pass `evidenceIds` and the canonical `paperId`.
6. Present the finding id and tell the user it is a DRAFT.

## Pitfalls

- Do not cite a paper the user cannot read.
- Do not omit a stated limitation because it weakens the narrative.
- Do not label an inference as EVIDENCE.
- Do not mark a finding published; publication needs explicit approval.

## Verification

- Every factual bullet has a validated handle.
- The finding's primary paper matches the cited evidence.
- The DRAFT status is stated explicitly.
- No invented page, chunk or quotation appears.
