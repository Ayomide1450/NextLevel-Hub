-- Recruiter team access: lets a verified recruiter share their hiring
-- workspace (AI interview invites and candidate reports) with colleagues.
--
-- A flat owner→member list rather than a real Organisation model, so no
-- existing recruiter, Opportunity.submittedBy, or company-verification row
-- has to be migrated. Non-destructive: two new tables, nothing altered.

-- CreateTable
CREATE TABLE "RecruiterTeamMember" (
    "id" TEXT NOT NULL,
    "ownerRecruiterId" TEXT NOT NULL,
    "memberUserId" TEXT NOT NULL,
    "accessLevel" TEXT NOT NULL DEFAULT 'MEMBER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecruiterTeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecruiterTeamInvite" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "ownerRecruiterId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "invitedByName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "accessLevel" TEXT NOT NULL DEFAULT 'MEMBER',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "acceptedByUserId" TEXT,

    CONSTRAINT "RecruiterTeamInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RecruiterTeamMember_ownerRecruiterId_memberUserId_key" ON "RecruiterTeamMember"("ownerRecruiterId", "memberUserId");

-- CreateIndex
CREATE INDEX "RecruiterTeamMember_memberUserId_idx" ON "RecruiterTeamMember"("memberUserId");

-- CreateIndex
CREATE UNIQUE INDEX "RecruiterTeamInvite_token_key" ON "RecruiterTeamInvite"("token");

-- CreateIndex
CREATE INDEX "RecruiterTeamInvite_ownerRecruiterId_createdAt_idx" ON "RecruiterTeamInvite"("ownerRecruiterId", "createdAt");

-- CreateIndex
CREATE INDEX "RecruiterTeamInvite_email_idx" ON "RecruiterTeamInvite"("email");
