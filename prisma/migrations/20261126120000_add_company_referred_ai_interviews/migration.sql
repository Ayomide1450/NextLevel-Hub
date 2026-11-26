-- Company-referred AI interviews: a hiring company that recruits
-- off-platform (LinkedIn etc.) invites a candidate here for the interview
-- step only. Those candidates have no User row, so InterviewSession.userId
-- becomes nullable and gains an ExternalCandidate alternative.
--
-- Non-destructive by construction: every added column is nullable or has a
-- default, and the only change to an existing column WIDENS it
-- (DROP NOT NULL on a column that previously required a value), so every
-- existing row remains valid and no backfill is needed.

-- CreateTable
CREATE TABLE "ExternalCandidate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewInvite" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "recruiterId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "candidateName" TEXT NOT NULL,
    "candidateEmail" TEXT NOT NULL,
    "candidatePhone" TEXT,
    "roleTitle" TEXT NOT NULL,
    "jobDescription" TEXT NOT NULL,
    "opportunityId" TEXT,
    "type" "InterviewType" NOT NULL DEFAULT 'CUSTOM_FROM_JD',
    "experienceLevel" TEXT,
    "difficulty" TEXT,
    "targetQuestions" INTEGER NOT NULL DEFAULT 6,
    "voice" TEXT NOT NULL DEFAULT 'diana',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sessionId" TEXT,
    "externalCandidateId" TEXT,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "emailSentAt" TIMESTAMP(3),

    CONSTRAINT "InterviewInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "externalCandidateId" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExternalCandidate_email_key" ON "ExternalCandidate"("email");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewInvite_token_key" ON "InterviewInvite"("token");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewInvite_sessionId_key" ON "InterviewInvite"("sessionId");

-- CreateIndex
CREATE INDEX "InterviewInvite_recruiterId_createdAt_idx" ON "InterviewInvite"("recruiterId", "createdAt");

-- CreateIndex
CREATE INDEX "InterviewInvite_candidateEmail_idx" ON "InterviewInvite"("candidateEmail");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateSession_tokenHash_key" ON "CandidateSession"("tokenHash");

-- CreateIndex
CREATE INDEX "CandidateSession_expiresAt_idx" ON "CandidateSession"("expiresAt");

-- AlterTable: a session now belongs to EITHER a platform User or an
-- ExternalCandidate. Widening userId, so existing rows are untouched.
ALTER TABLE "InterviewSession" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "InterviewSession" ADD COLUMN     "externalCandidateId" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN     "jobDescription" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN     "companyName" TEXT;

-- CreateIndex
CREATE INDEX "InterviewSession_externalCandidateId_startedAt_idx" ON "InterviewSession"("externalCandidateId", "startedAt");

-- AlterTable: per-answer video + integrity signals. Only ever populated for
-- interviews a company reviews; self-practice sessions stay audio-only and
-- keep the defaults.
ALTER TABLE "InterviewTurn" ADD COLUMN     "videoPath" TEXT;
ALTER TABLE "InterviewTurn" ADD COLUMN     "videoContentType" TEXT;
ALTER TABLE "InterviewTurn" ADD COLUMN     "videoDurationMs" INTEGER;
ALTER TABLE "InterviewTurn" ADD COLUMN     "tabSwitchCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InterviewTurn" ADD COLUMN     "pasteCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InterviewTurn" ADD COLUMN     "noFaceMs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InterviewTurn" ADD COLUMN     "multiFaceMs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "InterviewTurn" ADD COLUMN     "faceMonitoringSupported" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_externalCandidateId_fkey" FOREIGN KEY ("externalCandidateId") REFERENCES "ExternalCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewInvite" ADD CONSTRAINT "InterviewInvite_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InterviewSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewInvite" ADD CONSTRAINT "InterviewInvite_externalCandidateId_fkey" FOREIGN KEY ("externalCandidateId") REFERENCES "ExternalCandidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateSession" ADD CONSTRAINT "CandidateSession_externalCandidateId_fkey" FOREIGN KEY ("externalCandidateId") REFERENCES "ExternalCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
