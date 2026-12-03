-- One nudge before a booked final interview, and the recruiter's record of
-- what happened afterwards.
--
-- reminderSentAt follows the same single-reminder contract as
-- InterviewInvite.reminderSentAt and CandidateAssessment.reminderSentAt: it
-- is the idempotency guard for the sweep, not a log.
--
-- outcomeNote is free text alongside the existing `status` COMPLETED/NO_SHOW
-- values, which nothing set until now. Null stays meaningful — "nobody has
-- said what happened" is a different fact from NO_SHOW, and collapsing them
-- would report an unrecorded interview as a candidate who didn't turn up.
--
-- Both nullable with no default, so this is purely additive and no booked
-- interview is disturbed by it deploying.
ALTER TABLE "FinalInterview" ADD COLUMN "reminderSentAt" TIMESTAMP(3);
ALTER TABLE "FinalInterview" ADD COLUMN "outcomeNote" TEXT;

-- The reminder sweep's lookup: booked interviews, not yet reminded, starting
-- soon. Without this it is a full scan on every cron run.
CREATE INDEX "FinalInterview_status_scheduledAt_idx"
  ON "FinalInterview"("status", "scheduledAt");
