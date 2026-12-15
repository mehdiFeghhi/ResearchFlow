# ResearchFlow — Email Delivery and Verification Production Readiness

**Date:** 2026-12-15
**Scope:** transactional account email (verification, password reset, invitations), delivery states, provider adapters, webhooks, security, configuration.

## 1. Implementation summary

| Component | Location | Behaviour |
|---|---|---|
| Adapter boundary | `apps/web/lib/email.ts` | `EMAIL_PROVIDER=resend|smtp|file`; inferred order: explicit provider → Resend key → SMTP host → local file capture (non-production) → `none` (records `NOT_CONFIGURED`). `sendTrackedEmail` persists a delivery row and never throws into account flows. |
| Resend adapter | `lib/email.ts` | Existing Resend SDK; `RESEND_API_KEY`; `EMAIL_FROM` must be a verified-domain address for public recipients. Returns `SENT` only on provider acceptance, with provider message id. |
| SMTP adapter | `lib/smtp-client.ts` | RFC 5321/6409 minimal submission client: implicit TLS (port 465) or STARTTLS (port 587); refuses plaintext for non-loopback and refuses `SMTP_ALLOW_INSECURE=true` outside loopback; AUTH PLAIN/LOGIN when credentials set; UTF-8 multipart/alternative text+HTML; RFC 2047 encoded subject/display name; dot-stuffing; 15s timeout; safe error codes; credentials/bodies never logged. |
| File capture adapter | `lib/email.ts` | Development/E2E only (`EMAIL_PROVIDER=file` or non-production `EMAIL_OUTBOX_DIR`); writes mode-0600 JSON files with a 0700 directory; treated as `SENT` by local capture adapter, never as external delivery. |
| Bounded retry | `sendTrackedEmail` | Up to 2 attempts for transient failures (`provider_unreachable`, `provider_error`, `rate_limited`, `smtp_connect_failed`, `smtp_timeout`); permanent validation/auth failures and `NOT_CONFIGURED` are not retried. Single delivery row records the final outcome. |
| Resend webhook | `app/api/webhooks/resend/route.ts`, `lib/email-webhook.ts` | Svix-compatible HMAC-SHA256 verification (`svix-id`, `svix-timestamp`, `svix-signature`, ±5 min skew, timing-safe compare); 64KB body cap; updates existing `EmailDelivery` by `provider="resend"` + `providerMessageId` (+ recipient match when supplied); maps delivered→DELIVERED, bounced→BOUNCED, complained→FAILED(complained), failed→FAILED(provider_failed); ignores delayed/unknown events; invalid signatures 401; unconfigured secret 503. |
| Localization | `lib/email-templates.ts` | All six locales for verification, reset and invitation; fa/ar set `dir="rtl"` and right alignment; HTML values escaped; canonical absolute `APP_URL` links; raw tokens never stored in logs/delivery rows. |
| Verification security | `lib/email-verification.ts` | 32-byte base64url tokens, SHA-256 hash at rest, 24h expiry, conditional single-use update in transaction, other outstanding tokens spent, idempotent `already_verified` for already-verified accounts, generic invalid response, resend requires authenticated unverified session, 60s DB-backed cooldown + per-IP fixed-window limiter. |
| Account gating | `lib/workspace-context.ts`, routes | Unverified users get `EMAIL_UNVERIFIED` and cannot reach workspace routes or create workspaces; unverified session can only reach `/verify-email`; login remains possible to resend; password reset proves mailbox control and marks verified; invitation acceptance creates a verified account because the link was delivered to that address. |

## 2. Configuration guide

### Resend (international HTTPS API)

1. Create a Resend account and add the sending domain.
2. Add the DNS records Resend shows: SPF (`v=spf1 include:amazonses.com ...` or Resend-provided `send` subdomain SPF), DKIM keys, and a DMARC record (`v=DMARC1; p=quarantine; rua=mailto:...`) starting at `p=none` for rollout.
3. Wait for domain verification in Resend, then set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM="ResearchFlow <no-reply@your-domain>"`.
4. Optionally create a Resend webhook endpoint pointing to `https://your-app/api/webhooks/resend` subscribed to delivered/bounced/complained/failed events; set `RESEND_WEBHOOK_SECRET` (`whsec_...`) so `DELIVERED`/`BOUNCED` are recorded from verified events. Without the webhook, only `SENT`/`FAILED`/`NOT_CONFIGURED` are available.
5. Deliverability caveat: Resend requires a verified domain for recipients other than the account owner. Regional deliverability (including Iranian inboxes) was not tested and must be validated with representative recipients before claiming availability. No provider was selected solely for developer convenience; the adapter boundary allows replacing it.

### Generic SMTP (regional/provider choice, on-prem or managed relay)

Set `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` (`true` for implicit TLS/465, `false` for STARTTLS/587), `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`. The sender domain must still be configured with SPF/DKIM/DMARC at the DNS/provider level. `SMTP_ALLOW_INSECURE=true` is only for a loopback test SMTP server and is rejected by production secret validation outside loopback; the client also refuses non-loopback insecure mode.

### Local/E2E capture

`EMAIL_PROVIDER=file`, `EMAIL_OUTBOX_DIR=/absolute/path` (mode 0700 recommended); messages are JSON files with `to`, `subject`, `html`, `text`, `createdAt`; the E2E suite extracts the verification link from these files. This adapter never claims external delivery.

## 3. Delivery state semantics

- `PENDING`: delivery row created before adapter call.
- `SENT`: Resend accepted the request (or SMTP returned 250, or local file capture wrote the file).
- `DELIVERED`: only set by a verified Resend `email.delivered` webhook.
- `BOUNCED`: only set by a verified Resend `email.bounced` webhook.
- `FAILED`: provider refusal/network error/SMTP rejection/complaint/failure webhook; `errorCode` records a safe category (`validation_error`, `authentication_error`, `rate_limited`, `provider_unreachable`, `smtp_connect_failed`, `smtp_timeout`, `smtp_rejected`, `bounced`, `complained`, `provider_failed`).
- `NOT_CONFIGURED`: no adapter configured; recorded honestly; account API still returns a generic accepted response to prevent enumeration.

## 4. Tests executed

- `apps/web/lib/smtp-client.test.ts` (4): AUTH PLAIN + UTF-8 multipart submission against local mock SMTP; STARTTLS-required refusal for plaintext; non-loopback insecure refusal; rejected recipient mapped to safe error code.
- `apps/web/lib/email.test.ts` (7): existing deliver seam plus adapter selection precedence, bounded retry on transient failure, no retry on permanent failure/NOT_CONFIGURED.
- `apps/web/lib/email-templates.test.ts` (3): all six locales, RTL fa/ar, HTML escaping, fallback.
- `apps/web/lib/email-webhook.test.ts` (4): valid/invalid/tampered/stale Svix signatures and event mapping.
- `apps/web/app/api/webhooks/resend/route.test.ts` (4): unsigned rejection without DB write, unconfigured 503, delivered update by message id + recipient, bounced mapping.
- E2E `tests/product-milestone.spec.ts`: real signup→file-captured verification link→verification→workspace creation; replay returns `already_verified`; unverified `/today` redirect; existing auth suite 2/2 passes.

## 5. Unverified / blocked items

- No real external message was sent: no `RESEND_API_KEY`, verified domain, SMTP relay credentials or authorized test recipients exist in this environment. Delivery to Gmail/Outlook/Iranian providers, bounce processing in production, SPF/DKIM/DMARC verification and regional restrictions remain **BLOCKED BY EXTERNAL DEPENDENCY** and must be validated during deployment operations.
- Resend webhook routing/signature logic is unit-tested with generated signatures; no live Svix delivery from Resend was received.
- SMTP TLS was unit-tested only over the plain mock server for protocol/auth paths and refusal rules; a real TLS SMTP relay handshake was not exercised because no relay was available. STARTTLS/implicit TLS upgrades are implemented through Node TLS but should be smoke-tested with the chosen production provider.
- In-process rate limiters remain per-instance; multi-instance deployments need shared/edge limits.
