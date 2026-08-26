-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- AlterTable
ALTER TABLE "RawCrawlResult" ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "matchedOpportunityId" TEXT;

-- CreateIndex
CREATE INDEX "RawCrawlResult_outcome_idx" ON "RawCrawlResult"("outcome");

-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "sourceContentHash" TEXT,
ADD COLUMN     "freshnessFlag" TEXT,
ADD COLUMN     "hasPendingSourceChanges" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "RawCrawlResult" ADD CONSTRAINT "RawCrawlResult_matchedOpportunityId_fkey" FOREIGN KEY ("matchedOpportunityId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "CrawlRun" (
    "id" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'CRON',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "sourcesAttempted" INTEGER NOT NULL DEFAULT 0,
    "sourcesSucceeded" INTEGER NOT NULL DEFAULT 0,
    "sourcesFailed" INTEGER NOT NULL DEFAULT 0,
    "itemsNew" INTEGER NOT NULL DEFAULT 0,
    "itemsUpdated" INTEGER NOT NULL DEFAULT 0,
    "itemsDuplicate" INTEGER NOT NULL DEFAULT 0,
    "itemsExpired" INTEGER NOT NULL DEFAULT 0,
    "itemsFailed" INTEGER NOT NULL DEFAULT 0,
    "itemsNeedsReview" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CrawlRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrawlRun_phase_startedAt_idx" ON "CrawlRun"("phase", "startedAt");

-- CreateTable
CREATE TABLE "OpportunityChange" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    "rawCrawlResultId" TEXT,

    CONSTRAINT "OpportunityChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpportunityChange_opportunityId_appliedAt_idx" ON "OpportunityChange"("opportunityId", "appliedAt");

-- AddForeignKey
ALTER TABLE "OpportunityChange" ADD CONSTRAINT "OpportunityChange_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityChange" ADD CONSTRAINT "OpportunityChange_rawCrawlResultId_fkey" FOREIGN KEY ("rawCrawlResultId") REFERENCES "RawCrawlResult"("id") ON DELETE SET NULL ON UPDATE CASCADE;
