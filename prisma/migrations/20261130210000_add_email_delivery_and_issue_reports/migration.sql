-- Provider-reported delivery outcome for every email we send. Distinct from
-- EmailLog.status, which only records that the provider ACCEPTED the send.
-- All nullable: a row with no webhook yet means "not confirmed", never
-- "not delivered".
ALTER TABLE "EmailLog" ADD COLUMN "deliveryStatus" TEXT;
ALTER TABLE "EmailLog" ADD COLUMN "deliveryStatusAt" TIMESTAMP(3);
ALTER TABLE "EmailLog" ADD COLUMN "deliveryDetail" TEXT;

-- The webhook's only handle on a row is the provider message id.
CREATE INDEX "EmailLog_providerMessageId_idx" ON "EmailLog"("providerMessageId");
-- Newest row for one recipient and template — the per-candidate lookup.
CREATE INDEX "EmailLog_recipient_emailType_createdAt_idx" ON "EmailLog"("recipient", "emailType", "createdAt");

-- Problems a candidate hit during their own interview, reported by them.
CREATE TABLE "InterviewIssueReport" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "message" TEXT,
    "turnIndex" INTEGER,
    "userAgent" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewIssueReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InterviewIssueReport_sessionId_createdAt_idx" ON "InterviewIssueReport"("sessionId", "createdAt");
CREATE INDEX "InterviewIssueReport_acknowledgedAt_idx" ON "InterviewIssueReport"("acknowledgedAt");

ALTER TABLE "InterviewIssueReport" ADD CONSTRAINT "InterviewIssueReport_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
