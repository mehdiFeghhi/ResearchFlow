# M9-B.6 — Deployment Environment Readiness Plan

**Date:** 2026-12-12
**Baseline:** `main` `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d` (M9-B.5)
**Image:** `researchflow/hermes-agent:1.0.0-rf.3` @ `sha256:23c30af4...`

## 1. Observed baseline (evidence)

| Item | Observation |
|---|---|
| Kernel | 6.17.9 (Pop!_OS 22.04), Landlock ABI 7, cgroup v2 |
| Container runtime (host OS) | Docker/Podman not installed; crun 1.31 static bundle available at `/tmp/opencode/podman-static/...` |
| User privileges | uid 1000, no passwordless sudo; AppArmor profile load refused |
| systemd | user manager running; `systemd-run --user --scope` works |
| cgroup delegation | user slice delegates `memory pids` only; no `cpu.max` |
| PostgreSQL | native 16.14 (Homebrew), persistent data directory |
| MinIO | native `RELEASE.2025-09-07T16-13-09Z`, no `mc` client |
| Qdrant | native 1.19.2, currently on a temporary path with an empty collection set |
| Embedding service | native `BAAI/bge-m3`, revision `5617a9f6…`, 1024 dims, `m5-v1`, live on `:8001` |
| Ollama | native, `qwen3:8b`, live on `:11434` |
| Dense index | PostgreSQL holds 132 `Embedding` rows and 44 generations; Qdrant collection was lost with the previous temporary volume |

## 2. Architecture decision

**Supported topology: hybrid, host-native control plane + containerized data plane.**

- PostgreSQL, MinIO, Qdrant and the embedding/LLM inference services are
  stateful dependencies and run in containers with persistent volumes in a
  production host (Compose file provided). On this validation host they run
  natively because no container engine is installed; the same ports and
  persistence contracts are exercised.
- The Next.js app, the task worker and the Hermes OCI supervisor run as
  **host services** under systemd. This is required because the validated OCI
  driver calls `systemd-run --user --scope`, `unshare -Ur` and `crun` to
  provision a per-user sandbox. Running that driver inside the application
  container would require privileged host namespace access and was rejected as
  an insecure nested-runtime design.
- Compose still defines `app` and `worker` for non-Agent deployments. The
  documented rule is: `AGENT_ENABLED=true` requires the host-native app/worker
  units; the OCI driver fails closed (`UNAVAILABLE`) if it cannot establish the
  sandbox, and there is no process-driver fallback.

## 3. Work packages

| WP | Scope | Evidence |
|---|---|---|
| A | Host prerequisites and capability matrix | `M9-B6-SECURITY-VALIDATION.json` |
| B | Compose + systemd + env documentation | `docker-compose.prod.yml`, `deploy/`, `PRODUCTION-DEPLOYMENT.md` |
| C | Persistent roots for Hermes, Qdrant, MinIO, logs, backups | restart test |
| D | Dense index rebuild from PostgreSQL chunks | real dense + hybrid retrieval results |
| E | Production build and systemd startup | health, logs, worker heartbeat |
| F | Real upload → MinIO → persistence | object checksum before/after restart |
| G | Agent OCI regression on the final image | sandbox facts, isolation, recovery |
| H | Backup → isolated restore → retrieval/citation re-test | `M9-B6-RESTORE-VALIDATION.json` |
| I | Operations runbook, checklist, limitations | docs |

## 4. Explicit non-goals

No M9-C features (memory, skills, approvals, web search, UI redesign), no
retrieval benchmark expansion, no Agent architecture redesign, no retrieval
model change.
