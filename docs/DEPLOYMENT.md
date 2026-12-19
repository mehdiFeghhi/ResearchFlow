# ResearchFlow Deployment Guide

> **This file is a redirect index for the current deployment documentation.** The earlier web-only
> Vercel/Neon/Vercel Blob instructions were retired for v0.1.0 and are retained only in Git history;
> they did not include the worker, Document Intelligence, Qdrant/embedding, Agent or self-hosted
> private object-storage provisioning and are not supported or validated for this release.

Use the current operator guides:

- **New self-hosted installation (Profile A):** [`deployment/SELF-HOSTED-INSTALLATION.md`](deployment/SELF-HOSTED-INSTALLATION.md)
- **Production deployment, topology, TLS/reverse proxy, secrets and checklist:** [`deployment/PRODUCTION-DEPLOYMENT.md`](deployment/PRODUCTION-DEPLOYMENT.md)
- **Public deployment readiness / operator evidence checklist:** [`deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md)
- **Upgrades and migration expectations:** [`deployment/UPGRADING.md`](deployment/UPGRADING.md)
- **Backup, restore, RPO/RTO assumptions and production requirements:** [`deployment/BACKUP-AND-RESTORE.md`](deployment/BACKUP-AND-RESTORE.md)
- **Operations, monitoring and alerting capability matrix:** [`operations/OPERATIONS-GUIDE.md`](operations/OPERATIONS-GUIDE.md)
- **Conditional host-native OCI Agent prerequisites (disabled by default):** [`architecture/HERMES-OCI-OPERATIONS.md`](architecture/HERMES-OCI-OPERATIONS.md) and [`agents/M1-HERMES-PRODUCTION-READINESS.md`](agents/M1-HERMES-PRODUCTION-READINESS.md)
- **Release process, decision and pending acceptance:** [`engineering/RELEASE_PROCESS.md`](engineering/RELEASE_PROCESS.md), [`release/V0.1.0-RELEASE-DECISION.md`](release/V0.1.0-RELEASE-DECISION.md), [`release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md)

The supported v0.1.0 production topology is the Docker Compose **non-Agent Profile A** stack (or the documented native systemd path); `AGENT_ENABLED=false` remains the default. Public deployment requires explicit authorization and completion of the public deployment checklist on an authorized host; no public host/DNS/TLS/firewall validation has been performed by the release audit.

The Chinese deployment guide [`DEPLOYMENT.zh-CN.md`](DEPLOYMENT.zh-CN.md) is also a redirect notice; [`README.zh-CN.md`](README.zh-CN.md) is retained only as labeled historical upstream reference and is not a current deployment procedure.
