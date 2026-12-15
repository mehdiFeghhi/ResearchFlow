# ResearchFlow — Security Review

**Date:** 2026-12-15
**Scope:** auth/session, workspace isolation, admin authorization, SSRF/XSS, credentials, webhooks, Agent bounds, migration integrity.

## Controls verified

1. **Authentication/session:** password hashing (bcrypt), email verification gate, reset token single-use/expiry/session revocation, DB-backed session hash verification, logout/password-change/revocation immediate effect; session revocation cross-user test passed.
2. **Workspace isolation/IDOR:** route workspace IDs authoritative; cross-workspace resource IDs return 404 without existence or title leakage; admin/user detail and workspace detail scoped without private content; non-admin `/admin` routes redirect `/no-access` and APIs return 403.
3. **Platform vs workspace roles:** platform admin checks use `User.platformRole`; workspace owner/admin never grant platform access. Last-active-platform-admin/self-suspension protections; self session revoke disabled.
4. **Invitation resend:** new token generated; previous invitation revoked atomically; accepted/revoked/archived workspace cases rejected; audit metadata records resend source without tokens.
5. **SSRF:** `safeFetchUrl` enforces scheme/port/credential rejection, private/reserved IP blocking, DNS pinning, redirect revalidation, byte/time caps; PDF proxy rejects local HTTP 502; JS website browser routes all requests through safeFetchUrl (metadata IP fetch test blocked); external search/fetch tools consent-gated.
6. **XSS/CSP/headers:** request-nonce CSP middleware, X-Frame-Options DENY, nosniff, referrer/permissions policies, HSTS in production; website text rendered as text, React escapes; untrusted Agent website content delimited with marker escaping and prompt-injection notice.
7. **Credentials:** provider connections encrypted/destination-bound/masked/revocable; website session headers AES-256-GCM encrypted/destination-bound/host-scoped/masked/revocable; SMTP/Resend webhook verify signatures/timestamps; secrets redacted from logs/metadata.
8. **Agent bounds:** strict Zod schemas reject identity fields; Tool Gateway auth/policy/approval; LLM proxy rejects provider override keys; website search rejects secret-shaped queries; sandbox env allowlisted (no DB/auth/API secrets); process driver dev-only; production OCI/external config required.
9. **Database:** fresh DB 80 migrations/88 tables, schema diff clean, 43 append-only triggers present; new migration additive enum only.
10. **CI:** CodeQL workflow present; CI now includes website-tools DB test env; deployment smoke/SBOM workflow preserved.

## Residual risks / limitations

- Real external email/SMTP TLS and paid provider credentials not validated end-to-end.
- Local Hermes live validation used process driver with insecure local sandbox flag (development only); production OCI sandbox/seccomp/AppArmor/landlock deployment remains host-gated and must be configured per operations docs.
- No dedicated third-party penetration test; browser/API security checks are automated + code review.
- Legacy historical E2E specs with outdated fixtures/selectors are not evidence of security regressions but are not claimed green.
