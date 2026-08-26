-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- CreateTable
CREATE TABLE "OpportunitySource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'HTML',
    "extractionHints" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "crawlFrequencyHours" INTEGER NOT NULL DEFAULT 24,
    "lastCrawledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpportunitySource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpportunitySource_isActive_idx" ON "OpportunitySource"("isActive");

-- AlterTable
ALTER TABLE "RawCrawlResult" ADD COLUMN     "sourceId" TEXT;

-- AddForeignKey
ALTER TABLE "RawCrawlResult" ADD CONSTRAINT "RawCrawlResult_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "OpportunitySource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "sourceUrl" TEXT,
ADD COLUMN     "sourceName" TEXT,
ADD COLUMN     "importedAt" TIMESTAMP(3),
ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "rawCrawlResultId" TEXT;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_rawCrawlResultId_fkey" FOREIGN KEY ("rawCrawlResultId") REFERENCES "RawCrawlResult"("id") ON DELETE SET NULL ON UPDATE CASCADE;
