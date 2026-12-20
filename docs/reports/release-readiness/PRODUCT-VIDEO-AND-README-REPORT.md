# Product Video and README Release Report

**Deliverable:** Official ResearchFlow product walkthrough, README integration and next public release.
**Film:** *ResearchFlow — A Collaborative Research Workstation*
**Status:** video produced and verified; README updated; release publication evidence recorded below after publication.

---

## 1. Recording environment and identity

- **Application:** a fresh production Next.js 16.5.3 (Turbopack) build of the release source at `main` (`b159b6589faef0c7bf5a7c02dbe90119c56965b4`), served with `next start -H 127.0.0.1 -p 3100` (Node 24.13.0). `NEXT_PUBLIC_AUTO_GENERATE_INTRO=off` and external providers disabled for deterministic capture.
- **Data plane:** dedicated disposable PostgreSQL 16 database `rf_product_video_experience_demo` with all 83 forward-only migrations applied; seeded with `apps/web/scripts/seed-experience-demo.ts` under its explicit `ALLOW_EXPERIENCE_DEMO_SEED=1` guard, then augmented with 16 fictional scholarly relationships and eight conference entries for the Galaxy. Local MinIO, Qdrant and Redis services were already running on loopback but were not used for private files in this capture.
- **Demonstration identity:** Workspace **Aurora Research Collective**, owner `ava@aurora.example` (Dr. Ava Kian) and three fictional members. All papers, tasks, reports, findings, website text and conversation snippets are synthetic. No personal, production or customer data is present; no secrets are visible.
- **Browser:** system Google Chrome 159.0.8154.58, Playwright 1.61, headless, viewport 2560 × 1440, locale en-US, dark theme, software WebGL (`--use-gl=swiftshader`). No hardware-GPU performance claim is made.
- **Pre-flight qualification:** `/api/health` returned HTTP 200; real sign-in, workspace resolution and all eight scene routes were exercised with Playwright before recording. This is an **isolated local demonstration deployment of the actual production application**, not a public production deployment; no private service was exposed and no invented infrastructure is claimed.

## 2. Production environment qualification

The task's production gate is satisfied because a stable, accessible deployment of the real release application was available as a dedicated demonstration workspace. The recording is browser footage of that application, not a mockup, storyboard animation or development server presented as production. The earlier documentation video (`docs-walkthrough-2026-12`, 86 s, captions only) was reviewed as prior work and deliberately replaced by a new recording with narration, music and the required scene sequence.

## 3. Scenes recorded

| # | Scene | Wall time | Real interactions shown |
|---|---|---:|---|
| 1 | Opening — Research Universe | 0–18 s | ResearchFlow title card, restrained Persianate geometry, turquoise/blue/brass palette |
| 2 | Research Workstation | 18–28 s | Real sign-in, Today briefing, workspace summary and navigation rail |
| 3 | Library and Document Intelligence | 28–43 s | Library catalogue, canonical paper page, reading state, topics, live Galaxy portal |
| 4 | Literature Discovery Galaxy | 43–69 s | Classical scholarly folios in celestial atlas, zoom, node inspection, relationship provenance, return-to-origin |
| 5 | Research Journey | 69–117 s | Carpet overview → camera approach → node inspection → following a researcher-owned path → return to overview |
| 6 | AI and Research Assistance | 117–131 s | Real provider configuration surface and Agent route with the disabled-by-default profile stated explicitly |
| 7 | Research Activity and Collaboration | 131–142 s | Activity journal, timers, confirmed time, task ownership, deliverables and progress |
| 8 | Closing | 142–152 s | ResearchFlow identity, open-source/self-hostable positioning, GitHub repository and release reference |

The two intermediate takes were discarded: the first was below minimum duration, and the second exposed a recorder bug that copied the WebM before context finalisation. The final take (`RF_PACE=1.62`) contains all eight scenes, 19 narration cues and **0 browser console errors**.

## 4. Actual features demonstrated

Collaborative workspace and Today briefing; canonical Library records with topics, projects and reading state; live Literature Galaxy portal; full Galaxy exploration (classical-document atlas, eight relationship families, zoom, inspector, provenance, return-to-origin); Research Journey radial Persian carpet with researcher-owned paths, shared canonical resources, camera presets, node inspection and path focus; real provider configuration; Agent route in its documented disabled state; activity journal/time tracking; task ownership, dependencies, deliverables and progress.

**Omitted or explicitly qualified:** a live Agent conversation is not shown because `AGENT_ENABLED=false` is the supported Profile A default and no provider was enabled for the capture; the film states this rather than fabricating a response. PDF upload/private object storage and structured extraction/OCR are not shown because this disposable fixture had no private-file backend or Docling sidecar. Hosted LLM providers and keyed scholarly adapters are not claimed. Optional integrations are described only as operator-configurable.

## 5. Video specifications and files

- `researchflow-walkthrough.mp4` — **2 min 31.9 s (151.872 s)**, **2560 × 1440**, **30 fps**, H.264 High/yuv420p, AAC-LC stereo 48 kHz, fast-start, 34,408,312 bytes, SHA-256 `f062cb46f12ba18946acb8a6d47ef0255ed4975d3dd9fd73c3c404807f0e27c8`.
- Narration: professional English, locally synthesised with the **CC0-licensed** `en_US-joe-medium` Piper voice; 19 cues aligned to recorded scene marks; loudness normalised to approximately −17 LUFS with −4.5 dBFS true peak.
- Music: original generated ambient pad (numpy sine/harmonic chords, no samples or third-party audio).
- Subtitles: accurate English, sidecar `docs/media/video/researchflow-walkthrough.srt` and burned into the MP4; 19 non-overlapping cues matching the narration verbatim.
- Source/storyboard: `docs/media/video/STORYBOARD-AND-NARRATION.md`, `docs/media/video/narration.json`, `docs/media/video/scripts/record-walkthrough.mjs`, `docs/media/video/scripts/build-audio.py`.
- Selected frames: `docs/media/video/screenshots/` (1920 × 1080 / 1200 × 675 JPEG, including the README thumbnail).
- Verified: MP4 decodes end to end; resolution, frame rate, codecs, channels and duration confirmed with `ffprobe`/`ffmpeg`; frame contact sheet reviewed for all eight scenes; subtitle overlaps checked programmatically (0); no private data observed in sampled frames.

## 6. README changes

Added a prominent **See ResearchFlow in Action** section immediately after the project introduction and before the contents/technical documentation: representative thumbnail linked to the public MP4, a direct watch/download link, a concise description of the demonstrated capabilities, a sidecar subtitle link and the `v0.1.1` release reference. Updated the project-status paragraph to identify `v0.1.1` as a documentation/media patch on the immutable `v0.1.0` baseline; updated the existing walkthrough paragraph to distinguish the official film from the historical 86 s asset; added the section to the contents. No unrelated documentation was rewritten.

## 7. PR, CI and release references

- **Pull request:** [#65 — docs(video): official narrated walkthrough and v0.1.1 documentation release](https://github.com/mehdiFeghhi/ResearchFlow/pull/65), opened from `docs/product-video-v0.1.1` against `main`.
- **Exact release commit:** `5eff03436c58758da6fe5572b5f5d69812dad8f0`.
- **Required CI checks:** all nine checks required by the active `main-protection` ruleset (`29466749`) succeeded on the exact release commit: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; Browser E2E; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python). Required runs are recorded on the release commit's check suite and on PR #65.
- **Release:** [`v0.1.1`](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.1), annotated tag on the exact release commit. The immutable `v0.1.0` tag, release and all of its assets were left unchanged.
- **Video asset:** [`researchflow-walkthrough.mp4`](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/v0.1.1/researchflow-walkthrough.mp4), attached to `v0.1.1`; verified by unauthenticated HTTP download (`HTTP 200`, GitHub serves the asset as `application/octet-stream`, `34,408,312` bytes, SHA-256 `f062cb46f12ba18946acb8a6d47ef0255ed4975d3dd9fd73c3c404807f0e27c8`) and re-probed after download (H.264 2560×1440/30 fps, AAC, 151.872 s). The README points to this stable GitHub-hosted URL.
- **Container image:** not republished. This is a documentation/media-only patch with no application or schema change; the supported `0.1.0` image remains the image for this source baseline, and no new image is claimed for the release commit.

## 8. Final verdict

**VIDEO PRODUCED — README UPDATED — NEW RELEASE PUBLISHED**

All corresponding evidence exists: the MP4 and subtitle/storyboard materials are recorded above, the README links were verified with the published release asset, PR #65 was merged through the protected workflow with all nine required checks green, and the `v0.1.1` GitHub Release and its video asset were independently confirmed publicly accessible without authentication.
