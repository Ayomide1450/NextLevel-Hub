-- Repairs InterviewInvite.companyName across the board.
--
-- The previous attempt (20261204100000) scoped itself to
-- `applicationId IS NOT NULL`, on the reasoning that only invites minted from
-- a job application could carry a bad name. That was wrong, and the rows that
-- prompted the original report were exactly the ones it skipped: invites
-- created DIRECTLY for off-platform candidates, whose `companyName` was
-- stamped from `resolveVerifiedCompany` at creation time and then frozen.
--
-- Freezing is the actual defect. A recruiter who renames or re-verifies their
-- company leaves every existing candidate holding the old name — and since
-- `invite.companyName` is the fallback in `brandedCompanyName`, and is read
-- directly by the candidate's booking page, their assessment page, the runner
-- and the recruiter's own lists, the old name keeps surfacing long after the
-- company stopped using it. In the reported case a workspace now verified as
-- one company still showed an unrelated organisation's name on every
-- candidate record created before the rename.
--
-- So: re-resolve every invite against its workspace's CURRENT verified
-- company, using the same precedence `resolveVerifiedCompany` applies when
-- stamping a new one — the creator's own verified company first, else the
-- oldest workspace they belong to whose owner is verified. Matching that
-- function matters: if the backfill and the create path disagreed, new and old
-- invites in the same workspace would show different names.
--
-- Rows with nothing verified to resolve are left exactly as they are. A name
-- can never be replaced by NULL, by an empty string, or by an unverified
-- string, because the subquery only ever yields a verified, non-blank company.
UPDATE "InterviewInvite" AS t
SET "companyName" = btrim(src.company)
FROM (
  SELECT
    i.id AS invite_id,
    -- Own verified company wins, mirroring resolveVerifiedCompany.
    COALESCE(own."company", team.company) AS company
  FROM "InterviewInvite" i
  LEFT JOIN "Profile" own
    ON own."userId" = i."recruiterId"
   AND own."companyVerified" = TRUE
   AND btrim(COALESCE(own."company", '')) <> ''
  LEFT JOIN LATERAL (
    -- Oldest membership whose owner is verified. Ordered for the same reason
    -- the application code is: an arbitrary pick means the name can change
    -- between runs for somebody on two teams.
    SELECT p2."company" AS company
    FROM "RecruiterTeamMember" rtm
    JOIN "Profile" p2 ON p2."userId" = rtm."ownerRecruiterId"
    WHERE rtm."memberUserId" = i."recruiterId"
      AND p2."companyVerified" = TRUE
      AND btrim(COALESCE(p2."company", '')) <> ''
    ORDER BY rtm."createdAt" ASC
    LIMIT 1
  ) team ON TRUE
) AS src
WHERE t.id = src.invite_id
  AND src.company IS NOT NULL
  AND t."companyName" <> btrim(src.company);
