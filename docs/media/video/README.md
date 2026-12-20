# Official product video — production materials

This directory holds the reproducible, text-based production materials for the
official ResearchFlow walkthrough:

- [`STORYBOARD-AND-NARRATION.md`](./STORYBOARD-AND-NARRATION.md) — scene plan,
  art direction, verbatim narration and honesty constraints.
- [`scripts/record-walkthrough.mjs`](./scripts/record-walkthrough.mjs) — Playwright
  recorder for real application footage at 2560 × 1440.
- [`scripts/build-audio.py`](./scripts/build-audio.py) — narration synthesis,
  original music generation, subtitle timing and final MP4 assembly.
- `researchflow-walkthrough.srt` — accurate English subtitles matching the
  narration, also burned into the distributed MP4.
- `screenshots/` — selected high-quality frames extracted from the final film.

The final MP4 is **not** committed. It is attached to the public GitHub Release
and linked from the root README so that Git history stays small. Raw Playwright
video, browser profiles, intermediate audio and caches are also intentionally
excluded from the repository.

## Recording target

The film was captured from a production Next.js build of the release code,
served from an isolated local demonstration deployment at `127.0.0.1:3100` and
backed by a disposable PostgreSQL database. The Workspace **Aurora Research
Collective** and its four researchers are entirely fictional. This is a
demonstration deployment of the actual application, not a public production
deployment of ResearchFlow; no claim of a hosted public service is made.

See `docs/reports/release-readiness/PRODUCT-VIDEO-AND-README-REPORT.md` for
environment qualification, verification evidence and release references.
