-- ============================================================================
-- RLS Lockdown — run ONCE via Supabase's SQL Editor (Dashboard > SQL Editor)
-- ============================================================================
--
-- WHAT THIS DOES: enables Row-Level Security on every table with ZERO
-- policies attached. In Postgres, RLS-enabled + no policies = deny all
-- access by default for any role subject to RLS.
--
-- WHY THIS IS SAFE FOR THIS APP SPECIFICALLY: this application connects to
-- Postgres via Prisma using the DATABASE_URL connection (typically the
-- `postgres` role on Supabase), which has BYPASSRLS by default — meaning
-- every Prisma query in the entire app keeps working completely unchanged.
-- This migration only closes off Supabase's separate public REST API
-- (which uses the `anon` and `authenticated` roles) — a door this app
-- never uses for data access in the first place, but one that exists on
-- every Supabase project by default whether you use it or not.
--
-- MANDATORY BEFORE RUNNING: read this whole file once. If anything here
-- looks wrong for your setup, stop and ask before running it.
--
-- MANDATORY AFTER RUNNING: immediately test the live app — log in, browse
-- opportunities, apply to something, check the admin dashboard. If ANYTHING
-- breaks, the rollback script is at the bottom of this file — run that
-- immediately, then report exactly what broke rather than re-attempting.
-- ============================================================================

ALTER TABLE "AdminUser" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AdminUser" FROM anon, authenticated;
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "User" FROM anon, authenticated;
ALTER TABLE "Account" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Account" FROM anon, authenticated;
ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Session" FROM anon, authenticated;
ALTER TABLE "VerificationToken" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "VerificationToken" FROM anon, authenticated;
ALTER TABLE "Profile" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Profile" FROM anon, authenticated;
ALTER TABLE "Opportunity" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Opportunity" FROM anon, authenticated;
ALTER TABLE "SavedOpportunity" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SavedOpportunity" FROM anon, authenticated;
ALTER TABLE "Application" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Application" FROM anon, authenticated;
ALTER TABLE "Resume" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Resume" FROM anon, authenticated;
ALTER TABLE "CoverLetter" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "CoverLetter" FROM anon, authenticated;
ALTER TABLE "AiChat" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AiChat" FROM anon, authenticated;
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Notification" FROM anon, authenticated;
ALTER TABLE "PasswordResetToken" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "PasswordResetToken" FROM anon, authenticated;
ALTER TABLE "UsageEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "UsageEvent" FROM anon, authenticated;
ALTER TABLE "ErrorLog" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ErrorLog" FROM anon, authenticated;
ALTER TABLE "Payment" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Payment" FROM anon, authenticated;
ALTER TABLE "Campaign" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "Campaign" FROM anon, authenticated;
ALTER TABLE "NewsletterSignup" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "NewsletterSignup" FROM anon, authenticated;
ALTER TABLE "RateLimitEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "RateLimitEvent" FROM anon, authenticated;
ALTER TABLE "ContactMessage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ContactMessage" FROM anon, authenticated;
ALTER TABLE "TrustedDevice" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "TrustedDevice" FROM anon, authenticated;
ALTER TABLE "LoginVerificationCode" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "LoginVerificationCode" FROM anon, authenticated;
ALTER TABLE "AdminAuditLog" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AdminAuditLog" FROM anon, authenticated;
ALTER TABLE "EmailChangeRequest" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "EmailChangeRequest" FROM anon, authenticated;
ALTER TABLE "SupportConversation" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SupportConversation" FROM anon, authenticated;
ALTER TABLE "SupportMessage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SupportMessage" FROM anon, authenticated;
ALTER TABLE "BuiltResume" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "BuiltResume" FROM anon, authenticated;
ALTER TABLE "SecurityActionRequest" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SecurityActionRequest" FROM anon, authenticated;
ALTER TABLE "OpportunityReport" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "OpportunityReport" FROM anon, authenticated;
ALTER TABLE "SyntheticCheckResult" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SyntheticCheckResult" FROM anon, authenticated;
ALTER TABLE "SavedSearch" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "SavedSearch" FROM anon, authenticated;
ALTER TABLE "ScreeningQuestion" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ScreeningQuestion" FROM anon, authenticated;
ALTER TABLE "ScreeningAnswer" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ScreeningAnswer" FROM anon, authenticated;
ALTER TABLE "ApplicationMessage" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ApplicationMessage" FROM anon, authenticated;
ALTER TABLE "RawCrawlResult" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "RawCrawlResult" FROM anon, authenticated;
ALTER TABLE "CareerApplication" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "CareerApplication" FROM anon, authenticated;
ALTER TABLE "NotificationSubscription" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "NotificationSubscription" FROM anon, authenticated;


-- ============================================================================
-- ROLLBACK — run this immediately if anything breaks after the migration above
-- ============================================================================
ALTER TABLE "AdminUser" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "User" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Account" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationToken" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Profile" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Opportunity" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SavedOpportunity" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Application" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Resume" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "CoverLetter" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "AiChat" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Notification" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "PasswordResetToken" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "UsageEvent" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ErrorLog" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Payment" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "Campaign" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "NewsletterSignup" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "RateLimitEvent" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactMessage" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "TrustedDevice" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "LoginVerificationCode" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "AdminAuditLog" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailChangeRequest" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SupportConversation" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SupportMessage" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "BuiltResume" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SecurityActionRequest" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "OpportunityReport" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SyntheticCheckResult" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "SavedSearch" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ScreeningQuestion" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ScreeningAnswer" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "ApplicationMessage" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "RawCrawlResult" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "CareerApplication" DISABLE ROW LEVEL SECURITY;
ALTER TABLE "NotificationSubscription" DISABLE ROW LEVEL SECURITY;
