-- M2-3 — persisted appearance preference.
--
-- Null means System (follow the operating system). The browser RF_THEME cookie
-- is only a local first-paint mirror; this column is the account-level choice
-- synchronized on login and profile updates. Additive nullable column only.
ALTER TABLE "User" ADD COLUMN "preferredTheme" TEXT;
