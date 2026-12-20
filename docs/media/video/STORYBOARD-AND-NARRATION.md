# ResearchFlow — A Collaborative Research Workstation

## Official product walkthrough: storyboard and narration script

This document is the creative and editorial source for the official ResearchFlow
walkthrough. The finished film is recorded from a real production build of the
release application against an isolated, fictional demonstration Workspace.
Every interaction shown is an actual application behaviour; no mockup, synthetic
UI or fabricated AI response is used.

- Target duration: 164 s (2 min 44 s) before encoding; 2 min 20 s – 2 min 50 s per specification.
- Master resolution: 2560 × 1440, 30 fps, H.264 High / yuv420p, AAC 48 kHz stereo.
- Narration: professional English, locally synthesised with the CC0-licensed
  `en_US-joe-medium` Piper voice.
- Subtitles: `researchflow-walkthrough.srt`, burned into the MP4 as well as
  supplied as a sidecar file.
- Music: original, generated from scratch (numpy sine/harmonic pads, no samples);
  no third-party audio licence is required.

### Art direction

Deep workstation backgrounds, restrained turquoise and Iranian-blue
illumination, warm brass accents, refined geometry and subtle Persianate
architecture-inspired framing in the title cards. The product interface remains
the visual focus throughout. There are no decorative particles, no fantasy
imagery, no exaggerated AI claims and no unnecessary overlays beyond subtitles
and the two title cards.

---

## Scene timeline

| # | Scene | Approx. time | Narration and action |
|---|---|---:|---|
| 1 | Opening — The Research Universe | 0:00–0:13 | Title card; research is distributed across papers, evidence, conversations, tasks and time; transition to the real application. |
| 2 | The Research Workstation | 0:13–0:30 | Real sign-in to the demo account; Today briefing and workspace context. |
| 3 | Library and Document Intelligence | 0:30–0:53 | Library catalogue, topics and canonical paper; paper detail and live Galaxy portal. |
| 4 | Literature Discovery Galaxy | 0:53–1:20 | Full-screen celestial atlas of classical scholarly folios; zoom, inspect relationships, follow a connection, return to origin. |
| 5 | Research Journey — Living Persian Research Carpet | 1:20–1:57 | Overview → camera approach → node inspection → follow a researcher-owned path → return to the overall Journey. |
| 6 | AI and Research Assistance | 1:57–2:14 | Real provider configuration surface; Agent entry point shown with the supported-profile default explicitly stated. |
| 7 | Research Activity and Collaboration | 2:14–2:31 | Activity journal, timers and confirmed time; task ownership, dependencies, deliverables and progress. |
| 8 | Closing | 2:31–2:44 | ResearchFlow identity, open-source and self-hostable positioning, GitHub repository and public release reference. |

---

## Narration script (verbatim, also the subtitle source)

1. Research does not happen in a single document. It unfolds across papers, evidence, conversations, tasks and time.
2. ResearchFlow brings that work into one collaborative research workstation.
3. A shared workspace is the starting point. Every researcher enters the same connected environment, with their own role and their own view.
4. Today gives the team a daily briefing and immediate access to active research.
5. The Library holds canonical papers — one record per source, with topics, projects and reading state kept together.
6. A canonical paper page keeps metadata, reading state and a live Literature Galaxy portal together.
7. Discovery, reading and evidence stay linked to the same source.
8. The Literature Discovery Galaxy maps scholarly relationships as classical folios in a celestial atlas — citations, shared authors and topics, each with explainable provenance.
9. Zoom in, inspect a connection, and follow it across the collection.
10. Return to origin, and the workstation remembers exactly where the exploration began.
11. Research Journey gives the work spatial form: a living Persian carpet built from researcher-owned paths and shared canonical resources.
12. Each path is one researcher's trajectory. Shared papers appear once, with coordinated, translucent colours showing who contributed what.
13. Approach the carpet, inspect a node, and follow a path through the evidence.
14. Step back to the overview, and the whole research process is visible at a glance.
15. AI assistance is configurable. Providers are connected explicitly; the Agent stays off by default in the supported self-hosted profile.
16. The operator decides what research assistance is enabled.
17. Activity and time tracking make research visible: timers, confirmed entries and journals connect effort to tasks and projects.
18. Progress, ownership and deliverables stay inside the workstation.
19. ResearchFlow is open source and self-hostable. Research, connected, on your own infrastructure.

The machine-readable, authoritative copy of this script is
[`narration.json`](./narration.json); `build-audio.py` synthesises it directly
so the narration, SRT and burned-in captions cannot drift apart.

## Scene notes and honesty constraints

- The Galaxy uses classical folio documents on a celestial-atlas background,
  never planets; all relationships are real fixture relationships rendered by
  the application.
- The Journey is the real radial Persian carpet: no rectangular carpet frame,
  no fringe, researcher-owned coloured paths, shared resources drawn once and
  low-intensity translucent path treatment.
- Agent is **not** enabled in the supported Profile A deployment. The film shows
  the real configuration surface and the Agent route, and states the default
  explicitly. It never presents a fabricated conversation or response.
- No private, production or customer data appears. All names, papers, reports,
  tasks and website text are fictional demonstration content.
