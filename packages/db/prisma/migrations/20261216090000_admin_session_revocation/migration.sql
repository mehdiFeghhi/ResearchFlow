-- Platform administrators can revoke an account's active sessions without
-- suspending the account. Additive enum value only; no data rewrite.
ALTER TYPE "AuditAction" ADD VALUE 'USER_SESSIONS_REVOKED';
