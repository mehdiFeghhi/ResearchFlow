-- Record the access status observed for each immutable website snapshot.
ALTER TABLE "WebsiteSnapshot"
ADD COLUMN "accessStatus" "WebsiteAccessStatus" NOT NULL DEFAULT 'UNAVAILABLE';

-- Backfill existing snapshots from their canonical WebsiteResource.
UPDATE "WebsiteSnapshot" s
SET "accessStatus" = r."accessStatus"
FROM "WebsiteResource" r
WHERE s."websiteId" = r."id";
