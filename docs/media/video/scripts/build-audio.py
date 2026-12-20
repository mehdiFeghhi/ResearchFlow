#!/usr/bin/env python3
"""Build narration, original music, subtitles and the final walkthrough MP4.

Inputs:  Playwright recording + timeline.json from record-walkthrough.mjs
Output:  researchflow-walkthrough.mp4, researchflow-walkthrough.srt

Narration uses a locally synthesised CC0 Piper voice (en_US-joe-medium).
The background score is generated from scratch with numpy; no third-party
audio is used. All intermediate audio/video files stay outside the repository.
"""
import json
import os
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
TOOLS = Path(os.environ.get("RF_TOOLS_DIR", "/tmp/opencode/rf-video-tools"))
OUT = Path(os.environ["RF_OUTPUT_DIR"])
PIPER = TOOLS / "venv/bin/piper"
MODEL = TOOLS / "en_US-joe-medium.onnx"


def run(cmd, **kw):
    return subprocess.run([str(c) for c in cmd], check=True, capture_output=True, text=True, **kw)


def duration(path):
    """Playwright WebM has no container duration; decode once to get real time."""
    out = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
               "-of", "default=nw=1:nk=1", path]).stdout.strip()
    try:
        return float(out)
    except ValueError:
        proc = subprocess.run(["ffmpeg", "-i", str(path), "-f", "null", "-"],
                              capture_output=True, text=True)
        times = re.findall(r"time=(\d+):(\d+):(\d+\.\d+)", proc.stderr)
        if not times:
            raise RuntimeError(f"Cannot determine duration of {path}")
        h, m, s = times[-1]
        return int(h) * 3600 + int(m) * 60 + float(s)


def read_wav_mono(path):
    with wave.open(str(path), "rb") as w:
        n, ch, sw, sr = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = w.readframes(n)
    a = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch == 2:
        a = a.reshape(-1, 2).mean(axis=1)
    if sr != SR:
        a = np.interp(np.linspace(0, len(a) - 1, int(len(a) * SR / sr)), np.arange(len(a)), a).astype(np.float32)
    return a


def write_wav(path, arr, stereo=False):
    data = np.stack([arr, arr], axis=1) if stereo else arr
    pcm = np.clip(data, -1.0, 1.0)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2 if stereo else 1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((pcm * 32767).astype("<i2").tobytes())


def fade(a, ms=22):
    n = int(SR * ms / 1000)
    if len(a) <= 2 * n:
        return a
    a = a.copy()
    a[:n] *= np.linspace(0, 1, n)
    a[-n:] *= np.linspace(1, 0, n)
    return a


def srt_time(t):
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = int(t % 60)
    ms = int(round((t - int(t)) * 1000))
    if ms == 1000:
        s, ms = s + 1, 0
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def make_music(seconds):
    """Original restrained Persianate-influenced ambient pad (no samples)."""
    t = np.arange(int(seconds * SR), dtype=np.float32) / SR
    # Four calm chords: D minor add9, B-flat maj7, F maj7, C add9.
    chords = [
        [146.83, 174.61, 220.00, 329.63],
        [116.54, 146.83, 174.61, 293.66],
        [174.61, 220.00, 261.63, 392.00],
        [130.81, 164.81, 196.00, 293.66],
    ]
    bar = 8.0
    out = np.zeros_like(t)
    for i, chord in enumerate(chords):
        start, end = i * bar, min((i + 1) * bar, seconds)
        if start >= seconds:
            break
        idx = np.arange(int(start * SR), int(end * SR))
        local = t[idx] - start
        env = np.minimum(1.0, local / 1.8) * np.minimum(1.0, (bar - local) / 2.0)
        for j, f in enumerate(chord):
            wobble = 1.0 + 0.0016 * np.sin(2 * np.pi * (0.09 + 0.03 * j) * local)
            tone = np.sin(2 * np.pi * f * wobble * local)
            tone += 0.28 * np.sin(4 * np.pi * f * local + 0.4 * j)
            tone += 0.10 * np.sin(6 * np.pi * f * local + 0.9 * j)
            out[idx] += (tone / (j + 2.2)) * env * (0.85 + 0.15 * np.sin(2 * np.pi * 0.13 * local))
    # A quiet, slowly decaying high shimmer on bar boundaries.
    for k in np.arange(0, seconds, 4.0):
        idx = np.arange(int(k * SR), min(int((k + 3.2) * SR), len(t)))
        if len(idx) == 0:
            continue
        local = t[idx] - k
        f = 587.33 if int(k / 4) % 2 == 0 else 659.25
        bell = np.sin(2 * np.pi * f * local) + 0.3 * np.sin(4 * np.pi * f * local)
        out[idx] += 0.035 * bell * np.exp(-1.9 * local)
    out *= 0.26
    # Fade the whole score in and out.
    fi, fo = int(6 * SR), int(7 * SR)
    out[:fi] *= np.linspace(0, 1, fi)
    out[-fo:] *= np.linspace(1, 0, fo)
    return out


def main():
    timeline = json.loads((OUT / "timeline.json").read_text())
    raw = OUT / "walkthrough-raw.webm"
    video_seconds = duration(raw)
    wall = timeline["wallSeconds"]
    # Playwright records dropped frames under software WebGL, so the raw WebM
    # is time-compressed. Stretch it back to real wall time; cue marks are
    # already wall-clock times and therefore map 1:1 onto the final timeline.
    stretch = wall / video_seconds
    scale = 1.0
    print(f"raw={video_seconds:.3f}s wall={wall:.3f}s stretch={stretch:.5f}")

    final_seconds = video_seconds * stretch
    # narration.json is the authoritative copy; timeline.json supplies timings.
    script = json.loads((Path(__file__).resolve().parent.parent / "narration.json").read_text())
    cues = [{**c, "text": script.get(c["id"], c["text"])} for c in timeline["cues"]]
    cue_files = []
    for i, cue in enumerate(cues):
        wav = OUT / f"cue-{i:02d}.wav"
        proc = subprocess.run([str(PIPER), "--model", str(MODEL), "--output_file", str(wav)],
                              input=cue["text"], text=True, capture_output=True)
        if proc.returncode != 0:
            raise RuntimeError(f"Piper failed for cue {i}: {proc.stderr[-500:]}")
        conv = OUT / f"cue-{i:02d}-48k.wav"
        run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-ar", SR, "-ac", "1", conv])
        cue_files.append(conv)

    # Two-pass scheduling: keep the recorded visual cue moment as the desired
    # start, never overlap captions, and gently tempo-fit each cue into the
    # slot before the next visual cue (or the end of the film).
    measured = [read_wav_mono(f) for f in cue_files]
    durations = [len(a) / SR for a in measured]
    starts, ends, pieces = [], [], []
    previous_end = 0.0
    for i, cue in enumerate(cues):
        desired = cue["start"] * scale
        start = max(desired, previous_end + 0.35)
        if i + 1 < len(cues):
            limit = cues[i + 1]["start"] * scale - 0.30
        else:
            limit = final_seconds - 0.30
        available = max(0.8, limit - start)
        a = measured[i]
        if durations[i] > available:
            factor = min(1.7, durations[i] / available)
            fitted = OUT / f"cue-{i:02d}-fit.wav"
            run(["ffmpeg", "-y", "-loglevel", "error", "-i", cue_files[i],
                 "-filter:a", f"atempo={factor:.4f}", "-ar", SR, "-ac", "1", fitted])
            a = read_wav_mono(fitted)
        a = fade(a)
        starts.append(start)
        ends.append(start + len(a) / SR)
        previous_end = ends[-1]
        pieces.append(a)
    if ends[-1] > final_seconds:
        raise RuntimeError(f"Narration overruns film by {ends[-1] - final_seconds:.2f}s")

    narration = np.zeros(int(final_seconds * SR) + SR, dtype=np.float32)
    for start, a in zip(starts, pieces):
        s = int(start * SR)
        narration[s:s + len(a)] += a
    peak = float(np.max(np.abs(narration)))
    if peak > 0:
        narration *= 0.92 / peak
    narration_path = OUT / "narration.wav"
    write_wav(narration_path, narration)

    music_path = OUT / "music.wav"
    write_wav(music_path, make_music(final_seconds), stereo=True)

    mixed = OUT / "audio-mix.wav"
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", narration_path, "-i", music_path,
         "-filter_complex",
         "[0:a]volume=1.0[n];[1:a]volume=0.17[m];[n][m]amix=inputs=2:duration=first:dropout_transition=0,"
         "alimiter=limit=0.96,loudnorm=I=-16:TP=-1.5:LRA=11[out]",
         "-map", "[out]", "-ar", SR, mixed])

    srt = OUT / "researchflow-walkthrough.srt"
    lines = []
    for i, (cue, st, en) in enumerate(zip(cues, starts, ends), 1):
        lines += [str(i), f"{srt_time(st)} --> {srt_time(en)}", cue["text"], ""]
    srt.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"subtitles: {len(cues)} cues, final video {final_seconds:.1f}s")

    final = OUT / "researchflow-walkthrough.mp4"
    # SRT is converted to ASS with a 384x288 script resolution, so a small
    # Fontsize here becomes readable ~55 px type at the 2560x1440 master.
    style = ("Fontname=DejaVu Sans,Fontsize=11,PrimaryColour=&H00F7FBFF,"
             "BackColour=&H8C061019,BorderStyle=3,Outline=1,Shadow=0,Alignment=2,MarginV=22")
    subtitles = str(srt).replace(":", "\\:")
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-i", mixed,
         "-vf", f"setpts={stretch:.6f}*PTS,subtitles={subtitles}:force_style='{style}'",
         "-map", "0:v:0", "-map", "1:a:0",
         "-r", "30", "-c:v", "libx264", "-preset", "slow", "-crf", "20",
         "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart",
         "-c:a", "aac", "-b:a", "192k", "-ar", SR, "-ac", "2", "-shortest", final])
    print(f"final: {final} ({final.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    sys.exit(main())
