-- L1a-07 — reversible LibraryResource archive/restore audit actions.
--
-- Additive only: no table, column, constraint or lifecycle default changes.

ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_RESOURCE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_RESOURCE_RESTORED';
