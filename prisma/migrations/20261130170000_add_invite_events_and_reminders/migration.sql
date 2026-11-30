-- AlterTable
-- Additive and nullable: no backfill. Existing invites have no reminder
-- recorded, which is correct — none was ever sent.
ALTER TABLE "InterviewInvite" ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "InterviewInviteEvent" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewInviteEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InterviewInviteEvent_inviteId_createdAt_idx" ON "InterviewInviteEvent"("inviteId", "createdAt");

-- AddForeignKey
ALTER TABLE "InterviewInviteEvent" ADD CONSTRAINT "InterviewInviteEvent_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "InterviewInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
