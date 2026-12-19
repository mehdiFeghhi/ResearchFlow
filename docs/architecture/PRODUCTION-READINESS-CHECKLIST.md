# ResearchFlow Production Readiness Checklist (M9-B.6)

> **2026-12-19 scope note:** this checklist covers the **conditional host-native OCI Agent profile** (M9-B.6) and its host capabilities. For the supported v0.1.0 self-hosted Profile A/public deployment checklist, use [`docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md). The Agent remains conditionally qualified, not universally production-qualified, disabled by default (`AGENT_ENABLED=false`), and requires a capable tool-calling model plus provider-specific validation and separate authorization.

Tick every item on the target host before declaring the deployment ready.
Items marked **[root]** require a privileged operator; the rest run as the
service account.

## A. Host capability

- [ ] `stat -fc %T /sys/fs/cgroup` → `cgroup2fs`
- [ ] `cat /proc/sys/user/max_user_namespaces` → greater than 0
- [ ] Landlock ABI probe → 4 or higher (7 validated)
- [ ] `grep CONFIG_SECCOMP= /boot/config-$(uname -r)` → `y`
- [ ] `crun --version` → 1.14 or newer
- [ ] `systemctl --user is-system-running` → `running`
- [ ] `loginctl show-user <service-user> -p Linger` → `yes` for a headless account
- [ ] `python3 services/hermes/verify-runtime.py ...` → `enforced: true`, Landlock ABI ≥ 4

## B. Mandatory access control and resource limits

- [ ] Landlock reported in `/sys/kernel/security/lsm`
- [ ] `runtime-verification.json` `problems: []` for every sandbox
- [ ] `/proc/<pid>/status`: all `Cap*` zero, `NoNewPrivs: 1`, `Seccomp: 2`
- [ ] `Cpus_allowed_list` is a single CPU (or the configured ceiling)
- [ ] `memory.max` = `AGENT_OCI_MEMORY_MAX_BYTES`; `pids.max` = `AGENT_OCI_TASKS_MAX`
- [ ] `cpu.max` exists **only** when the `cpu` controller is delegated **[root]**
- [ ] If AppArmor mediation is required: profile loaded and `/proc/<pid>/attr/current` shows it **[root]**
- [ ] `security.json` probe (once) shows exec/port `EACCES`, proxy/gateway `401`, non-allowlisted `403`, no Ollama/PostgreSQL/internet route

## C. Secrets and configuration

- [ ] `config/production.env` mode 0600, owned by the service account
- [ ] All required values set; no defaults from `.env.example`
- [ ] `AUTH_SECRET`, `INGEST_API_KEY`, `CRON_SECRET`, `AGENT_INTERNAL_SECRET`, `QDRANT_API_KEY` generated (≥ 16/32 bytes as required)
- [ ] `LLM_KEY_ENCRYPTION_SECRET` backed up out of band, with its version
- [ ] Backup passphrase stored separately from backup media
- [ ] No secret in Git (`git grep` / secret scan clean)

## D. Data plane

- [ ] PostgreSQL healthy; `prisma migrate deploy` reports no pending migrations
- [ ] MinIO healthy; bucket exists; `S3_FORCE_PATH_STYLE=true`
- [ ] Qdrant healthy with an API key; private-network policy explicitly trusted
- [ ] Embedding service `/health` → `ready: true`, model `BAAI/bge-m3`, 1024 dims
- [ ] Data directories are on persistent volumes and owned by the service account
- [ ] Disk space covers image + model + growth + backups

## E. Retrieval

- [ ] `m9b6-reindex.ts --dry-run` reports the expected generations and points
- [ ] `m9b6-reindex.ts` completes; collection points equal canonical embeddings
- [ ] Retrieval check: `mode: hybrid`, dense candidates/validated > 0
- [ ] Dense coverage `full` (or `partial` with a documented reason)
- [ ] Every citation revalidates to a current canonical chunk
- [ ] Keyset pagination returns disjoint pages and terminates
- [ ] Cross-workspace retrieval is denied (404/403)

## F. Application and Agent

- [ ] Production build succeeds; `pnpm lint` and `tsc` pass
- [ ] `researchflow-app.service` active; `/api/health` 200
- [ ] `researchflow-worker.service` active; jobs complete
- [ ] Real document upload stored in S3 and extracted by the worker
- [ ] Replacing/restarting services preserves the object and database rows
- [ ] Real Agent run `SUCCEEDED` with canonical citations
- [ ] Two-user isolation: 15/15 checks pass
- [ ] SSE replay has no duplicate events; cancellation ends `CANCELLED`
- [ ] Kill → `PAUSED`; next run re-provisions and `SUCCEEDED` with a new PID/endpoint
- [ ] Worker restart behavior understood: stale relays re-provision on the next run
- [ ] Native memory and skills enabled (`AGENT_MEMORY_*`, `AGENT_SKILLS_*`)
- [ ] Every sandbox home has `.researchflow-home.json` and mode 0700
- [ ] Memory write is staged, approved by the owner, then recalled in a new conversation
- [ ] User-created skill is staged, approved, discoverable, and survives sandbox recreation
- [ ] A second user cannot read the first user's memory or user-created skills
- [ ] Bundled ResearchFlow skills are listed and labelled read-only
- [ ] Secret-shaped pending write is refused and redacted
- [ ] `healthcheck.py` reports bound Hermes homes and zero unexpected pending writes

## G. Backup and restore

- [ ] Backup completes; manifest hashes verify
- [ ] All artifacts are encrypted; passphrase not present in the backup
- [ ] Restore into a **fresh** database, bucket and Qdrant instance
- [ ] Restored row counts equal the manifest
- [ ] Every restored object hash matches
- [ ] Every Hermes-home file hash matches (`--target-hermes-root`)
- [ ] Qdrant restore (or rebuild) reproduces the expected points/dimensions
- [ ] Retrieval and citation tests pass against the restored instance
- [ ] Restore drill date and report archived (`restore-report.json`)

## H. Operations

- [ ] TLS reverse proxy terminates HTTPS and forwards to `127.0.0.1:3000`
- [ ] Firewall exposes only 80/443; PostgreSQL/MinIO/Qdrant/embedding are loopback or private
- [ ] Log rotation/retention configured (`LOG_RETENTION_DAYS`, `LOG_SECURITY_RETENTION_DAYS`)
- [ ] `healthcheck.py` returns `ok: true`
- [ ] Backup timer and retention policy installed
- [ ] Upgrade and rollback procedures rehearsed
- [ ] Included limitations reviewed and accepted
