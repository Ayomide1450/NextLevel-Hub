-- AlterTable
ALTER TABLE "CandidateAssessment" ADD COLUMN     "attemptEndsAt" TIMESTAMP(3),
ADD COLUMN     "autoScore" INTEGER,
ADD COLUMN     "durationSeconds" INTEGER,
ADD COLUMN     "extraTimeSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "faceMonitoringSupported" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'TAKE_HOME',
ADD COLUMN     "maxScore" INTEGER,
ADD COLUMN     "multiFaceMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "noFaceMs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pasteCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "publicLinkId" TEXT,
ADD COLUMN     "roleFamily" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "AssessmentTemplate" (
    "id" TEXT NOT NULL,
    "recruiterId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "roleTitle" TEXT NOT NULL,
    "jobDescription" TEXT NOT NULL,
    "experienceLevel" TEXT,
    "difficulty" TEXT,
    "roleFamily" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "AssessmentTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentQuestion" (
    "id" TEXT NOT NULL,
    "templateId" TEXT,
    "assessmentId" TEXT,
    "order" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "codeSnippet" TEXT,
    "language" TEXT,
    "options" TEXT[],
    "correctOptions" INTEGER[],
    "expectedAnswer" TEXT,
    "rubric" TEXT,
    "points" INTEGER NOT NULL DEFAULT 10,
    "skill" TEXT,

    CONSTRAINT "AssessmentQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentAnswer" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "responseText" TEXT,
    "selectedOptions" INTEGER[],
    "autoCorrect" BOOLEAN,
    "pointsAwarded" INTEGER,
    "aiScore" INTEGER,
    "aiNotes" TEXT,
    "overrideScore" INTEGER,
    "overrideBy" TEXT,
    "overrideAt" TIMESTAMP(3),
    "timeSpentMs" INTEGER NOT NULL DEFAULT 0,
    "tabSwitchCount" INTEGER NOT NULL DEFAULT 0,
    "pasteCount" INTEGER NOT NULL DEFAULT 0,
    "noFaceMs" INTEGER NOT NULL DEFAULT 0,
    "multiFaceMs" INTEGER NOT NULL DEFAULT 0,
    "faceMonitoringSupported" BOOLEAN NOT NULL DEFAULT false,
    "answeredAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentPublicLink" (
    "id" TEXT NOT NULL,
    "recruiterId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "maxUses" INTEGER,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "AssessmentPublicLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssessmentTemplate_recruiterId_createdAt_idx" ON "AssessmentTemplate"("recruiterId", "createdAt");

-- CreateIndex
CREATE INDEX "AssessmentTemplate_recruiterId_deletedAt_idx" ON "AssessmentTemplate"("recruiterId", "deletedAt");

-- CreateIndex
CREATE INDEX "AssessmentQuestion_assessmentId_idx" ON "AssessmentQuestion"("assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentQuestion_templateId_order_key" ON "AssessmentQuestion"("templateId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentQuestion_assessmentId_order_key" ON "AssessmentQuestion"("assessmentId", "order");

-- CreateIndex
CREATE INDEX "AssessmentAnswer_assessmentId_idx" ON "AssessmentAnswer"("assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentAnswer_questionId_key" ON "AssessmentAnswer"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentPublicLink_token_key" ON "AssessmentPublicLink"("token");

-- CreateIndex
CREATE INDEX "AssessmentPublicLink_recruiterId_createdAt_idx" ON "AssessmentPublicLink"("recruiterId", "createdAt");

-- CreateIndex
CREATE INDEX "AssessmentPublicLink_recruiterId_deletedAt_idx" ON "AssessmentPublicLink"("recruiterId", "deletedAt");

-- CreateIndex
CREATE INDEX "CandidateAssessment_templateId_idx" ON "CandidateAssessment"("templateId");

-- CreateIndex
CREATE INDEX "CandidateAssessment_publicLinkId_idx" ON "CandidateAssessment"("publicLinkId");

-- AddForeignKey
ALTER TABLE "CandidateAssessment" ADD CONSTRAINT "CandidateAssessment_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAssessment" ADD CONSTRAINT "CandidateAssessment_publicLinkId_fkey" FOREIGN KEY ("publicLinkId") REFERENCES "AssessmentPublicLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentQuestion" ADD CONSTRAINT "AssessmentQuestion_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "CandidateAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAnswer" ADD CONSTRAINT "AssessmentAnswer_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "CandidateAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAnswer" ADD CONSTRAINT "AssessmentAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "AssessmentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentPublicLink" ADD CONSTRAINT "AssessmentPublicLink_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AssessmentTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

