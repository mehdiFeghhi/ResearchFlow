-- L1a-06 — LibraryResource ownership, metadata and scope management.
--
-- Adds only the two audit-action values required for the new mutations. No
-- table, column, constraint, ownership default or access-scope behavior is
-- changed by this migration.

ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_METADATA_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_SCOPE_CHANGED';
