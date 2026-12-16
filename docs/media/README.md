# Product Media

This directory contains the visual documentation for ResearchFlow. Every image and video here was captured from the real, running application — no mockups or synthetic UI footage are used.

## Contents

- `screenshots/` — 22 PNG screenshots of the integrated product at desktop (1440×900), mobile (390×844 at 2× density) and Persian RTL.
- Product walkthrough video (MP4, 2 min 19.6 s, 1440×900, 30 fps, H.264/AAC with burned-in English captions) is hosted as a documentation asset on the GitHub pre-release [`docs-walkthrough-2026-12`](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/docs-walkthrough-2026-12):

  **Direct file:** [`researchflow-walkthrough.mp4`](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/docs-walkthrough-2026-12/researchflow-walkthrough.mp4)

  The pre-release is a documentation asset only; it is **not** a versioned software release. The MP4 is intentionally not committed to Git history.

## Demo data and provenance

The screenshots and video show a curated, fictional demo Workspace named **Aurora Research Collective** (Dr. Ava Kian, Dr. Lina Moradi, Sam Ortega, Dr. Noah Kim). Names, papers, reports, tasks, website snapshots and conversation text are synthetic demonstration content; no private, customer or production data is shown.

Capture environment:

- **Application:** production Next.js build of the integrated `main` product (includes Literature Discovery Galaxy from PR #25).
- **Data plane:** PostgreSQL 16 with all 81 migrations, private MinIO object storage with a dedicated bucket, and a locally running production server.
- **Browser:** system Google Chrome driven by Playwright in headless mode at 1440×900 (desktop) and 390×844 (mobile, 2× density). Persian captures use the `fa` locale with `dir="rtl"`.
- **Demo content:** an uploaded four-page research PDF (`Adaptive Hybrid Retrieval for Collaborative Literature Review`) processed through the real upload API and background worker (page-aware extraction and chunks). The demo Workspace was enriched with venue/citation metadata, citation relationships, two website snapshots, a Today digest and a research conversation.
- **Agent captures:** the Agent screenshot and the Agent segment of the video were recorded against a local **development** server with the Hermes process sandbox driver and a local Ollama model (`qwen2.5:7b-instruct`), because the production deployment intentionally keeps the Agent disabled by default and requires host-native OCI isolation. The Agent run and conversation surface are real; this is noted so the capture environment is not mistaken for a production sandbox.

## Screenshot index

| File | View |
| --- | --- |
| `01-workstation-today.png` | Research Workstation Today with workspace summary and daily research briefing |
| `02-library-catalog.png` | Library catalogue with canonical papers, topics, filters and Galaxy entry links |
| `03-library-galaxy-portal.png` | Library paper page with live Literature Galaxy Portal |
| `04-pdf-reader.png` | Paper workspace with Galaxy Portal and integrated PDF reader |
| `05-galaxy-exploration.png` | Full-screen Literature Discovery Galaxy entered from Library |
| `06-galaxy-search.png` | Galaxy search scopes and graph |
| `07-research-journey-portal.png` | Research Journey paper node with Galaxy Portal and Persian carpet (README hero) |
| `08-research-journey-carpet.png` | Research Journey overview with researcher-owned paths |
| `09-document-intelligence.png` | Evidence search over extracted PDF passages with lexical fallback labelled |
| `10-task-manager.png` | Task manager with selected task, progress and time tracking |
| `11-work-journal-time-tracking.png` | Work Journal with timers, manual entry and reporting |
| `12-website-research.png` | Website resource with versioned snapshot, annotations and session access |
| `13-websites-library.png` | Website research library |
| `14-reports-deliverables.png` | Reading reports and findings |
| `15-agent-conversation.png` | Agent conversation, run history and approval panel (local Hermes dev session) |
| `16-mobile-today.png` | Mobile Today view |
| `17-mobile-journey.png` | Mobile Research Journey with Persian carpet |
| `18-mobile-galaxy.png` | Mobile Galaxy exploration |
| `19-mobile-library.png` | Mobile Library catalogue |
| `20-rtl-persian-journey.png` | Persian RTL Research Journey with Galaxy Portal |
| `21-rtl-persian-today.png` | Persian RTL Today page |
| `22-rtl-persian-galaxy.png` | Persian RTL Literature Discovery Galaxy |

## Video storyboard

1. **Workstation** — Today briefing, Workspace summary and Library navigation.
2. **Library → Galaxy Portal** — open a canonical paper, hover Galaxy Portal connections and enter Galaxy.
3. **Galaxy Exploration** — inspect a connected paper, explore its neighborhood, then return to the Library context.
4. **Research Journey** — open the Persian carpet, select a Journey paper node and open its embedded Galaxy Portal.
5. **Journey → Galaxy → Return** — enter Galaxy from the Journey, return with the same Journey/layout/node restored.
6. **PDF Reader and Document Intelligence** — show the integrated PDF reader and evidence search over extracted passages.
7. **Agent** — conversation and approval surface captured in the local Hermes development session.
8. **Tasks and Time Tracking** — selected task, timer context and Work Journal reports.
9. **Website Research** — versioned snapshot, annotations and authenticated access panel.
10. **Closing** — product positioning and project URL.

All captions are English and burned into the video. There is no spoken narration; the audio track is silent for player compatibility.
