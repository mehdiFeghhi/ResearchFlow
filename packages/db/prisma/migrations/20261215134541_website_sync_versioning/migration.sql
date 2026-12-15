-- CreateEnum
CREATE TYPE "WebsiteChangeStatus" AS ENUM ('INITIAL', 'UNCHANGED', 'METADATA_ONLY', 'CONTENT_CHANGED', 'UNAVAILABLE', 'ACCESS_RESTRICTED', 'EXTRACTION_FAILED');

-- AlterTable
ALTER TABLE "ReadingReport" ADD COLUMN     "subjectSnapshotId" TEXT;

-- AlterTable
ALTER TABLE "WebsiteResource" ADD COLUMN     "lastChangeStatus" "WebsiteChangeStatus" NOT NULL DEFAULT 'INITIAL',
ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "lastRefreshError" TEXT,
ADD COLUMN     "refreshLeaseUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WebsiteSnapshot" ADD COLUMN     "changeStatus" "WebsiteChangeStatus" NOT NULL DEFAULT 'INITIAL',
ADD COLUMN     "comparedToVersion" INTEGER,
ADD COLUMN     "etag" TEXT,
ADD COLUMN     "lastModified" TEXT;
