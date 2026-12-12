---
name: paper-comparison
description: Compare papers by question, method, data and findings.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, comparison, methods]
    category: research
---

# Paper Comparison Skill

This skill builds a structured comparison of two or more Workspace papers. It
keeps dimensions consistent and cites the evidence behind every cell.

## When to Use

Use when the user names several papers and asks how they differ, which method
is stronger, or what to cite for a method choice. Do not use it to rank papers
by prestige or to compare papers outside the authorized Workspace.

## Prerequisites

- The papers are readable in the current Workspace.
- `research_search_papers`, `research_get_paper`, `research_search_evidence`,
  `research_read_evidence`.

## How to Run

1. Call `research_get_run_context`.
2. Resolve each named paper with `research_search_papers` or
   `research_list_library`; stop if a paper is not readable.
3. Use `research_get_paper` for metadata and `research_read_evidence` for the
   method, dataset, metric and result passages.
4. Fill the same comparison dimensions for every paper; write "not reported"
   instead of guessing.
5. Conclude with a scoped recommendation, not a universal winner.

## Quick Reference

| Dimension | What to extract |
|---|---|
| Research question | The exact question or hypothesis |
| Method | Architecture, procedure or intervention |
| Data | Corpus, sample, size and domain |
| Evaluation | Baselines, metrics and protocol |
| Findings | Direction, size and conditions |
| Limitations | Author-stated or clearly evidenced |

## Procedure

1. Confirm scope and the exact paper set.
2. Build one table with a row per dimension and a column per paper.
3. Cite each cell that makes a factual claim.
4. Add a short "where they agree" and "where they diverge" section.
5. State which comparison is apples-to-apples and which is not.
6. Recommend a choice only for the user's stated context.
7. Persist useful atomic conclusions with `research_create_finding`:
   `claimKind: "EVIDENCE"` when the cited passages directly support the claim,
   otherwise `"INTERPRETATION"`. Pass the supporting handles in `evidenceIds`.
8. A comparison report may be saved with `research_create_report_draft`.

## Pitfalls

- Do not compare scores from different datasets or metrics as if equal.
- Do not treat a larger model or dataset as automatically better.
- Do not omit a paper's stated limitation.
- Do not add a paper the user did not ask about without labelling it.

## Verification

- Every dimension is filled for every paper.
- "Not reported" is used where evidence is absent.
- Each factual cell has a canonical citation.
- The recommendation names its scope and assumptions.
