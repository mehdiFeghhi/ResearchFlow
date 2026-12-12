---
name: citation-verification
description: Verify claims against canonical paper evidence.
version: 1.0.0
author: ResearchFlow
license: AGPL-3.0
metadata:
  hermes:
    tags: [research, citations, verification]
    category: research
---

# Citation Verification Skill

This skill checks whether a claim is actually supported by the Workspace
evidence and whether every citation handle resolves to a canonical chunk. It is
a verification procedure, not a rewriting service.

## When to Use

Use before delivering a report, when the user asks "is this cited correctly",
or when an earlier answer contains a suspicious or unsupported claim. Do not
use it to generate new citations for a claim that has no evidence.

## Prerequisites

- The claim text, or a previous Agent answer, with its citation handles.
- The `researchflow` read-only tools.

## How to Run

1. Extract each factual claim and its citation handle.
2. Call `research_read_evidence` for each handle. A missing or unauthorized
   handle is an immediate failure for that claim.
3. Compare the claim's scope, population, metric and direction with the
   passage. A citation that merely mentions the topic does not support it.
4. Mark each claim: supported, partially supported, contradicted, or not found.
5. Return the corrected status and, when needed, a narrower wording.

## Quick Reference

| Result | Meaning |
|---|---|
| supported | The passage states the claim's substance |
| partially supported | Direction is right but scope/metric differs |
| contradicted | The passage states the opposite or a conflicting result |
| not found | The handle is missing, unauthorized or unrelated |

## Procedure

1. Build a claim table with claim id, citation handle and quoted span.
2. Verify the handle resolves to a canonical chunk in the current scope.
3. Read enough surrounding text to avoid quote-mining.
4. Check numbers, units, populations and direction of effect.
5. Rewrite only the unsupported part; keep supported content unchanged.
6. Report unresolved citations explicitly; never silently drop them.
7. If the finding is still a DRAFT this Agent created, update it with
   `research_update_finding` and pass the verified handles in `evidenceIds`.
   Never edit a human-authored or published finding.

## Pitfalls

- Do not accept a citation because the paper title matches the topic.
- Do not treat a related-work sentence as primary evidence.
- Do not verify against an abstract when the claim needs a result.
- Do not invent a replacement citation.

## Verification

- Every claim has one of the four statuses.
- Quoted spans come from `research_read_evidence`.
- No citation handle is reused for a different claim.
- The final answer names every claim that could not be verified.
