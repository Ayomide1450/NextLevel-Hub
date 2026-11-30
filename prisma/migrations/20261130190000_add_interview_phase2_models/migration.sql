-- CreateTable
-- All five tables are new; nothing existing is altered, so there is no
-- backfill and no destructive pattern. See INTERVIEW-PHASE-2-PLAN.md.
CREATE TABLE "CandidateAssessment" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "submissionText" TEXT,
    "submissionPath" TEXT,
    "submissionType" TEXT,
    "submittedAt" TIMESTAMP(3),
    "score" INTEGER,
    "reviewerNotes" TEXT,
    "scoredAt" TIMESTAMP(3),
    "scoredBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),

    CONSTRAINT "CandidateAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinalInterview" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "interviewerName" TEXT,
    "interviewerEmail" TEXT,
    "format" TEXT NOT NULL DEFAULT 'VIDEO',
    "locationNote" TEXT,
    "durationMins" INTEGER NOT NULL DEFAULT 45,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_CANDIDATE',
    "scheduledAt" TIMESTAMP(3),
    "candidateTimeZone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invitedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "FinalInterview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewSlot" (
    "id" TEXT NOT NULL,
    "finalInterviewId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceRequest" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "refereeName" TEXT NOT NULL,
    "refereeEmail" TEXT NOT NULL,
    "refereeRelationship" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "responses" JSONB,
    "refereeNote" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ReferenceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateOffer" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "amount" INTEGER,
    "currency" TEXT,
    "period" TEXT,
    "startDate" TIMESTAMP(3),
    "letterBody" TEXT NOT NULL,
    "attachmentPath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "respondedAt" TIMESTAMP(3),
    "candidateNote" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "sentBy" TEXT,

    CONSTRAINT "CandidateOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAssessment_token_key" ON "CandidateAssessment"("token");

-- CreateIndex
CREATE INDEX "CandidateAssessment_inviteId_createdAt_idx" ON "CandidateAssessment"("inviteId", "createdAt");

-- CreateIndex
CREATE INDEX "CandidateAssessment_status_dueAt_idx" ON "CandidateAssessment"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinalInterview_token_key" ON "FinalInterview"("token");

-- CreateIndex
CREATE INDEX "FinalInterview_inviteId_createdAt_idx" ON "FinalInterview"("inviteId", "createdAt");

-- CreateIndex
CREATE INDEX "InterviewSlot_finalInterviewId_startsAt_idx" ON "InterviewSlot"("finalInterviewId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceRequest_token_key" ON "ReferenceRequest"("token");

-- CreateIndex
CREATE INDEX "ReferenceRequest_inviteId_createdAt_idx" ON "ReferenceRequest"("inviteId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateOffer_token_key" ON "CandidateOffer"("token");

-- CreateIndex
CREATE INDEX "CandidateOffer_inviteId_createdAt_idx" ON "CandidateOffer"("inviteId", "createdAt");

-- AddForeignKey
ALTER TABLE "CandidateAssessment" ADD CONSTRAINT "CandidateAssessment_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "InterviewInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinalInterview" ADD CONSTRAINT "FinalInterview_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "InterviewInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSlot" ADD CONSTRAINT "InterviewSlot_finalInterviewId_fkey" FOREIGN KEY ("finalInterviewId") REFERENCES "FinalInterview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceRequest" ADD CONSTRAINT "ReferenceRequest_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "InterviewInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateOffer" ADD CONSTRAINT "CandidateOffer_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "InterviewInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
