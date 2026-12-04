-- A company-supplied meeting link (Google Meet / Zoom / Teams) used instead of
-- creating a Daily.co room for a final interview.
--
-- Nullable with no default and no backfill: null means "use the built-in
-- video room", which is exactly what every existing interview already does.
ALTER TABLE "FinalInterview" ADD COLUMN "meetingUrl" TEXT;
