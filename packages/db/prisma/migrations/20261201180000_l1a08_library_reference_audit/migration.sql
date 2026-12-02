-- L1a-08 — Task/Project Library reference audit actions.
--
-- Additive only: the typed reference tables already exist from L1a-01.

ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_REFERENCE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_REFERENCE_REMOVED';
