-- AlterTable
-- All additive: nullable columns, plus one NOT NULL with a default so existing
-- rows land on the stage every candidate starts at. No backfill required.
ALTER TABLE "InterviewInvite" ADD COLUMN     "stage" TEXT NOT NULL DEFAULT 'INTERVIEW',
ADD COLUMN     "stageUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "stageUpdatedBy" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedBy" TEXT;

-- CreateIndex
CREATE INDEX "InterviewInvite_recruiterId_deletedAt_idx" ON "InterviewInvite"("recruiterId", "deletedAt");
