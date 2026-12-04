-- Repairs the company name stamped on invites minted from a job application.
--
-- The bug (fixed in code by brandedCompanyName / resolveCompanySender): the
-- applicant shim invite copied `Opportunity.organization` into
-- `InterviewInvite.companyName`. That is free text the recruiter typed into a
-- posting, verified by nobody, and it went on to be the From display name, the
-- letterhead and the signature on every email that candidate received.
--
-- The code fix resolves the verified company at SEND time, so outgoing email
-- is already correct without this migration. It is not sufficient on its own:
-- the stored string is also read by the candidate's own booking page
-- (loadFinalInterviewForCandidate), the candidate's assessment page
-- (loadAssessmentForCandidate) and the recruiter's lists — and threading a
-- resolver through every present and future read site is precisely how one of
-- them gets missed. It was, which is why this exists. Fix the data at rest and
-- keep the send-time guard as defence.
--
-- Scope is deliberately narrow: `applicationId IS NOT NULL` is exactly the set
-- of rows the bug could have touched. Off-platform invites were always stamped
-- from resolveVerifiedCompany, and public-link registrants from
-- AssessmentPublicLink.companyName — both already correct, and neither is
-- touched here.
--
-- Self-correcting by construction: the verified company is read from the
-- invite's OWN recruiter. An invite that genuinely belongs to a recruiter
-- verified as "University of Toronto" keeps that name, because for them it is
-- the right one. Only a mismatch between the posting's free text and the
-- owning account's verified company is rewritten.
--
-- No row is left worse off. Unverified profiles, empty company names and
-- already-correct rows are all excluded, so an invite can never be downgraded
-- to NULL, to an empty string, or to an unreviewed name.
UPDATE "InterviewInvite" AS i
SET "companyName" = btrim(p."company")
FROM "Profile" AS p
WHERE p."userId" = i."recruiterId"
  AND i."applicationId" IS NOT NULL
  AND p."companyVerified" = true
  AND p."company" IS NOT NULL
  AND btrim(p."company") <> ''
  AND i."companyName" <> btrim(p."company");
