-- AlterTable
-- Additive and nullable: an unset value falls back to the recruiter's own
-- account email at send time, so no backfill is required.
ALTER TABLE "Profile" ADD COLUMN     "companyReplyToEmail" TEXT;
