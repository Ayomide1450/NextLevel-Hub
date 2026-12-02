-- Links an InterviewInvite to an on-platform Application.
--
-- Lets an applicant to one of the recruiter's own postings be sent an
-- assessment: the whole assessment surface hangs off InterviewInvite, so an
-- applicant with only an Application row had no path to one. See the column
-- comment on InterviewInvite.applicationId in schema.prisma.
--
-- Purely additive: a nullable column plus a partial-by-nature unique index.
-- No existing row is touched, nothing is narrowed, nothing is dropped.
ALTER TABLE "InterviewInvite" ADD COLUMN "applicationId" TEXT;

-- One shim invite per (recruiter, application). Postgres treats NULLs as
-- distinct in a unique index, so every existing off-platform invite — all of
-- which have applicationId NULL — remains valid and unconstrained.
CREATE UNIQUE INDEX "InterviewInvite_recruiterId_applicationId_key"
  ON "InterviewInvite"("recruiterId", "applicationId");
