-- The candidate confirms the address their assessment was sent to before the
-- clock will start. See src/lib/assessment-identity.ts for what that check is
-- worth and why the name is recorded rather than matched.
--
-- Both columns are nullable and have no default, so this is a pure additive
-- change: every existing row keeps NULL, which `startAttempt` reads as "not
-- confirmed" for an unstarted attempt and ignores for one already running.
-- Nobody mid-test is interrupted by this deploying.
ALTER TABLE "CandidateAssessment" ADD COLUMN "identityConfirmedAt" TIMESTAMP(3);
ALTER TABLE "CandidateAssessment" ADD COLUMN "identityConfirmedName" TEXT;
