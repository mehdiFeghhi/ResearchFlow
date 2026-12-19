# Security Policy

## Supported versions

ResearchFlow has no tagged release yet; `v0.1.0` is a prepared release candidate
(publication not authorized). Security fixes are applied to the canonical `main`
branch only. There are no maintained release branches yet.

## Reporting a vulnerability

Please do **not** open a public issue for a suspected vulnerability.

1. Use GitHub's **private vulnerability reporting** for this repository
   (Security → Report a vulnerability); it is enabled for this repository.
2. If private reporting is unavailable, contact the repository owner
   `@mehdiFeghhi` through GitHub and include:
   - the affected component and version/commit;
   - a minimal reproduction or proof of concept;
   - the impact you believe is possible;
   - whether the report involves credentials or personal data.

Do not include live credentials, private research data, or production
infrastructure details. Redact them before sending.

## Scope

In scope: authentication and Workspace isolation, authorization bypass,
SSRF/egress controls, agent sandbox escape, Tool Gateway/LLM Proxy credential
exposure, approval bypass, prompt-injection paths that cross a trust boundary,
SQL injection, and secret leakage in logs or artifacts.

Out of scope for this policy: findings that require a compromised host,
operator-level misconfiguration explicitly documented as unsupported, or
denial-of-service against a local development stack.

## Handling

Reports are acknowledged as soon as practical. The maintainer will assess
severity, prepare a fix on a private branch when appropriate, add regression
tests, and coordinate disclosure after users can update. No bounty or formal
SLA is offered.
