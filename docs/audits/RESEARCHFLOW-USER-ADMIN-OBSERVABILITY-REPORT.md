# ResearchFlow — User Identity, Open Registration, Platform Administration and Live Observability

**Date:** 2026-12-15
**Branch:** `feat/platform-product-milestone`
**Base:** `6984b30856d054ca11ace60c77dff8f0c05e0455` (latest integrated product line, built on the Persian carpet foundation because that work is not yet merged into `main` `d4f2578`)
**Implementation commit:** `b049c450e5439205b6ab3eda92a510956ee4b977`
**Status:** implemented, tested and documented; not merged or pushed.

## 1. Executive summary

ResearchFlow now supports open email registration with mandatory single-use verification, a complete personal profile and account overview, verified-only personal Workspace creation, a dedicated platform administration console enforced separately from Workspace roles, and a genuine operational observability surface (live SSE monitor, bounded redacted logs, audit history, measured health and provider operations).

Workspace OWNER/ADMIN does **not** imply platform administrator. Platform administration is controlled by `User.platformRole = PLATFORM_ADMIN`, verified server-side on every `/admin` page and `/api/admin/*` route. The console exposes account/membership/audit metadata but never opens private Workspace research content.

## 2. Initial architecture findings

Audited before implementation:

- Auth used a canonical `Session` row + signed cookie, bcrypt cost 12 and DB-backed revocation; there was no signup, no email verification, and accounts came only from bootstrap or invitation acceptance.
- `User` had name/email/disabledAt/timezone/weekStartsOn but no verification, platform role, locale, bio, avatar or inference policy fields.
- Email was Resend-only inline best-effort (`lib/email.ts`); failures returned boolean; no delivery records, retry/queue or outbox.
- `WorkspaceRole` was strictly workspace-scoped; there was no platform-admin role or `/admin` route. Operator actions were CLI-only and unaudited.
- Audit events were append-only (DB triggers), `AuditEvent.workspaceId` was already nullable, but there was no platform audit UI/API.
- Operational logging had stdout + optional rotating JSONL files and a bounded file query; no HTTP endpoint or live transport existed.
- Health/metrics existed as token-protected/limited endpoints; no admin measured health page.
- Onboarding redirected any user with a workspace to `/today` (archived-only workspace caused a redirect cycle), and the switcher's Create action pointed at `/onboarding`, so existing users could not reach creation UX.

## 3. Existing vs missing functionality

| Area | Before | After |
|---|---|---|
| Open signup | Missing | `/signup`, `POST /api/auth/signup`, unverified session gate |
| Email verification | Missing | Hashed single-use 24h tokens, resend cooldown, idempotent verify, 6 localized emails |
| Transactional delivery state | Boolean only | `EmailDelivery` rows: PENDING/SENT/DELIVERED/FAILED/NOT_CONFIGURED, provider/message id/error code |
| Profile | Name only in settings | `/profile`, `/api/profile`: avatar, name, bio, email status, locale, timezone, week start, memberships, invitations, account history |
| Platform admin | Missing | `platformRole`, `/admin` console, `/api/admin/*`, CLI bootstrap/recovery |
| Audit | Append-only rows, workspace API only | Platform audit API/UI, platform actions audited, append-only preserved |
| Live observability | File query only | SSE monitor, in-process ring + bounded file tail, cursor recovery, stale/disconnect states |
| Logs | Unavailable via UI | `/admin/logs` with filters, bounded scan, server-side sanitization |
| Health | Generic `/api/health` | Measured `/admin/health` with sources and collection notes |
| Create Workspace | Zero-workspace onboarding only | `/workspaces/new` in shell + onboarding; active-only listing |

## 4. Canonical model changes

Additive migration `20261215112030_product_milestone_platform_providers_websites` (shared with the broader milestone):

- `User`: `emailVerifiedAt`, `platformRole` (default `USER`), `preferredLocale`, `bio`, `avatarUrl`, `inferencePolicy`.
- `EmailVerificationToken`: userId FK cascade, tokenHash unique, locale, expiresAt, usedAt, createdAt.
- `EmailDelivery`: kind, recipient email/user/workspace/invitation snapshots, provider, providerMessageId, status, subject, locale, errorCode, timestamps (no body or raw token).
- `AuditAction` additions: `USER_REGISTERED`, `EMAIL_VERIFICATION_REQUESTED`, `EMAIL_VERIFIED`, `USER_SUSPENDED`, `USER_REACTIVATED`, `PLATFORM_ADMIN_GRANTED`, `PLATFORM_ADMIN_REVOKED`, `PLATFORM_INVITATION_CREATED`, `PLATFORM_INVITATION_REVOKED`, `PROVIDER_CONNECTION_*`, `WEBSITE_ADDED`, `WEBSITE_REFRESHED`.
- `PlatformRole { USER, PLATFORM_ADMIN }`.

No duplicate user/membership/audit/log model was introduced. Existing `AuditEvent`, `Activity`, `BackgroundTask`, `AgentRun`, `Invitation` and `Session` remain canonical.

## 5. Authorization design and security controls

- Platform admin: `getPlatformAdminUser()` requires a valid session, active non-disabled user, verified email and `PLATFORM_ADMIN`. Every admin page/route checks it server-side. Workspace role is never consulted for platform access.
- Bootstrap creates the first self-hosted account as verified `PLATFORM_ADMIN`; `pnpm platform:admin list|grant|revoke <email>` is the explicit recovery path and writes an audit event. The last active platform admin cannot be suspended; an admin cannot suspend themselves.
- User suspension sets `disabledAt`, revokes all active sessions in the same transaction, and records `USER_SUSPENDED`; login immediately rejects disabled users. Reactivation does not resurrect old sessions.
- Verification tokens: 32 random bytes base64url, only SHA-256 hash stored; 24h expiry; conditional `updateMany` single-use; other tokens spent on success; replay for a verified account returns `already_verified`; unknown/expired/used-before-verify return generic invalid.
- Signup/resend/workspace creation use bounded in-process fixed-window limiters keyed by hashed inputs; resend adds DB-backed 60s cooldown; verification responses are generic to limit enumeration. The in-process limiter is suitable for the single-container deployment; multi-instance deployments need an edge/shared limiter (limitation).
- Email bodies/tokens are never written to logs, audit metadata or `EmailDelivery`. The dev `file` capture adapter writes local mode-0600 JSON files only when explicitly configured outside production.
- Admin user detail excludes papers/documents/notes/reports and personal API credentials. Admin provider operations exposes connection metadata, never credential envelopes or conversation content.
- Server-side log sanitization allow-lists safe metadata keys and strips stacks in production; the logger also redacts before persistence. No arbitrary filesystem read is exposed.

## 6. Transactional email architecture and provider evaluation

```text
Auth/Invitation/Profile services
        -> sendTrackedEmail (delivery row + outcome)
        -> configured adapter
             +-- Resend adapter (RESEND_API_KEY + verified EMAIL_FROM domain)
             +-- File capture adapter (development/E2E, EMAIL_OUTBOX_DIR)
             +-- none -> NOT_CONFIGURED (never claims sent)
```

- Templates (`lib/email-templates.ts`) support English, Simplified Chinese, Persian, Arabic, French and German with RTL direction/alignment for fa/ar, escaped HTML values, absolute `APP_URL` links and both button and copyable link.
- Resend is already the repository's dependency and is wired to the existing env; it requires a verified sending domain for recipients other than the account owner. Resend delivery webhooks are not implemented, so `DELIVERED`/`BOUNCED` are modeled but not populated from a webhook; only `SENT`/`FAILED`/`NOT_CONFIGURED` are emitted today.
- Provider evaluation limitation: no production email credentials/domain were available, and regional deliverability (including Iranian recipient inboxes) could not be tested. The provider boundary is isolated so an operator can add SMTP/regional provider adapters without changing account flows. No claim is made that verification emails were externally delivered in this environment; local tests used the file adapter.
- Actual E2E captured the verification link from the capture outbox, opened it, created a workspace and persisted profile changes.

## 7. API and UI changes

| Surface | Behaviour |
|---|---|
| `POST /api/auth/signup` | Validates name/email/password/locale; rate limited; generic accepted for duplicates; creates unverified user, token, delivery and unverified session |
| `POST /api/auth/verify-email` | Redeems token, sets locale cookie, returns verified/already_verified/invalid |
| `POST /api/auth/resend-verification` | Session required; IP limiter + 60s cooldown; generic accepted |
| `GET/PATCH /api/profile` | Own account overview and profile update (name, bio, https avatar URL, locale, timezone, week start) |
| `/verify-email` | Server verification page + pending resend panel |
| `/profile` | Overview, edit form, memberships, invitations, recent account audit metadata |
| `GET /api/admin/overview` | Real counts and recent admin data |
| `GET /api/admin/users`, `GET/PATCH /api/admin/users/:id` | Server-side pagination/search/filter, detail, suspend/reactivate |
| `GET/POST /api/admin/invitations`, `DELETE /api/admin/invitations/:id` | List/create/revoke with real delivery state |
| `GET /api/admin/workspaces` | Non-deleted Workspace metadata and aggregate counts |
| `GET /api/admin/audit` | Cross-workspace append-only audit query + `AUDIT_VIEWED` row |
| `GET /api/admin/logs` | Bounded filtered operational log query, sanitized |
| `GET /api/admin/monitor/stream` | SSE live logs with cursor and heartbeat |
| `GET /api/admin/health` | Measured checks + metric sources |
| `GET /api/admin/providers` | Provider connection status and aggregate 30-day usage |
| `/admin/*` pages | Independent operational shell; responsive tables/cards; no fabricated indicators |

## 8. Live observability implementation

- Structured logger records are remembered in a bounded 2,000-entry in-process ring and still written to stdout/file sinks.
- SSE handler (`/api/admin/monitor/stream`) merges ring records with bounded durable file query records newer than the cursor, sanitizes each record and emits `connected`, `log` and `heartbeat` events. Connection is limited, authenticated as platform admin, auto-closes after 30 minutes and cleans up on abort.
- Client (`live-monitor.tsx`) loads recent persisted logs, connects EventSource after the latest cursor, deduplicates by stable record key, tracks `connecting/connected/reconnecting/disconnected/stale` via heartbeat age, retries with cursor, supports Pause/Resume visual buffering, Reconnect, min-level/category/search filters, event detail and copy-diagnostic JSON. During disconnect/stale it explicitly stops claiming connected.
- Health sources are printed in the UI; storage reports configuration only and explicitly says connectivity is not synthetically probed; provider health reports last recorded test statuses, not live network probes.
- Evidence: `/admin/monitor` connected and displayed real `ADMIN_MONITOR_STREAM_OPENED` events; pause/resume and reconnect were tested in the real-browser E2E.

## 9. Localization and responsive results

- New `admin`, `profile`, `auth` additions and supporting keys are fully translated in all six locales by the milestone catalogs; smoke validation rendered Profile, Providers, Websites and Admin in all six with correct `lang`/`dir` (fa/ar RTL), zero raw message keys and zero document overflow.
- New routes responsive matrix: 117/117 pass across 9 viewports × 13 new routes, zero page overflow/errors (`docs/audits/validation/milestone-3/responsive.json`).
- Accessibility smoke checks found zero unlabeled visible controls, unnamed buttons/links, missing H1 or wrong language/direction on the new routes (`accessibility.json`).
- Browser console errors in captured new-route workflows: 0 (`console-errors.json`).

## 10. Screenshots and evidence

- `docs/audits/screenshots/milestone-3/01-signup.png`
- `02-verify-email-pending.png`
- `03-profile.png`
- `06-create-workspace.png`
- `07-admin-overview.png`, `08-admin-users.png`, `09-admin-user-detail.png`, `10-admin-invitations.png`, `11-live-monitor.png`, `12-admin-logs.png`, `13-admin-audit.png`, `14-admin-health.png`, `15-admin-providers.png`
- `19-locale-{en,zh,fa,ar,fr,de}-profile.png`, `20-locale-{fa,ar}-admin-rtl.png`
- `21-{mobile,tablet}-*.png`

## 11. Tests and performance

- Repository-wide TypeScript: 4/4 workspaces pass.
- Unit/integration: 202 files passed, 1,702 tests passed, 527 skipped (DB-gated).
- New real-browser E2E (`tests/product-milestone.spec.ts`): 4/4 pass — registration to workspace creation/profile/language, admin permissions/user suspension/invitations/monitor/logs/health/providers, provider connection lifecycle, website research.
- Existing Journey/Activity/Time-tracking E2E: 13/13 pass.
- No heavy dependencies added; new pages use bounded queries/pagination; logs scan is bounded; SSE polls at 1s intervals with 30-minute stream cap. No hardware performance claim is made.

## 12. Infrastructure dependencies and known limitations

1. Real external email delivery requires `RESEND_API_KEY` and a verified `EMAIL_FROM` domain; no external delivery or Iranian-region inbox test was possible here. SMTP/regional provider adapters are not bundled.
2. No Resend delivery/bounce webhook; `DELIVERED`/`BOUNCED` remain modeled future states.
3. In-process rate limits are not shared across multiple application instances.
4. Live monitor cross-process real-time relies on the file tail (`LOG_DIR`); with no shared log volume, worker-process logs are not streamed live to another process. The Monitor subtitle and docs state the source.
5. Platform-admin recovery is CLI-based; no platform-admin invitation/grant UI (intentional least privilege).
6. Cross-browser testing is Chromium-only in this environment; Firefox/WebKit and physical devices are unverified.
7. Legacy partial fa/ar/fr/de namespaces outside the milestone scope still fall back to English; all new surfaces are complete.

## 13. Exact commits and final Git state

- Base: `6984b30856d054ca11ace60c77dff8f0c05e0455`
- Implementation + tests + spec/code commit: `b049c450e5439205b6ab3eda92a510956ee4b977`
- Documentation/evidence commit follows on the same branch; final HEAD is reported in delivery. Not merged, not pushed. Worktree was clean after documentation commit; `main` and unrelated primary worktree files were not modified.
