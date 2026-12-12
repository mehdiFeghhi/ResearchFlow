---
name: evidence-synthesis
description: Synthesize evidence and reconcile contradictions.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, evidence, synthesis]
    category: research
---

# Evidence Synthesis Skill

This skill answers a focused question by combining evidence from several papers
in the Workspace. It surfaces agreement, disagreement and uncertainty instead
of producing a single confident paragraph.

## When to Use

Use when the user asks "what is the evidence for X", "do these papers agree",
or wants a claim checked against multiple sources. Do not use it for a
single-paper summary.

## Prerequisites

- Workspace papers with extracted chunks.
- The `researchflow` read-only tools.

## How to Run

1. Call `research_get_run_context` and record the authorized scope.
2. Decompose the question into 2-4 evidence sub-questions.
3. For each sub-question call `research_search_evidence`, then read the best
   chunks with `research_read_evidence`.
4. Build a claim table: claim, supporting citations, contradicting citations,
   and confidence.
5. Write the synthesis with one citation per factual sentence where possible.

## Quick Reference

| Evidence state | How to describe it |
|---|---|
| Two or more independent papers agree | "consistent evidence" |
| One paper only | "single-source evidence" |
| Papers disagree | "conflicting evidence" |
| Only indirect support | "indirect or limited evidence" |
| Nothing relevant | "insufficient evidence in this Workspace" |

## Procedure

1. State the question and scope.
2. Retrieve evidence for each sub-question. Stop when the tool returns no
   further relevant chunks; do not repeat identical queries.
3. For every claim, record the chunk id and canonical citation.
4. Group claims into: supported, contested, and unsupported.
5. Explain the practical implication only to the extent the evidence supports
   it.
6. List the strongest counter-evidence you found.

## Pitfalls

- Do not average away a contradiction; report it.
- Do not treat repeated text in one paper as independent confirmation.
- Do not cite a paper whose evidence you did not actually read.
- Do not present model prior knowledge as Workspace evidence.

## Verification

- Each bullet in the synthesis has a citation.
- Contested claims name both sides.
- The answer uses "insufficient evidence" when retrieval is empty.
- Citation pages match the canonical citations returned by the tools.
