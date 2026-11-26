-- Session-level recording for realtime interviews.
--
-- The turn-based path records one clip per answer (InterviewTurn.videoPath),
-- because its Record/Stop buttons give natural boundaries. A realtime
-- conversation has none, so it produces one continuous recording for the
-- whole session. Both shapes coexist: a session is read back as "per-turn
-- clips if present, otherwise the session recording", so existing interviews
-- render unchanged.
--
-- Non-destructive: three nullable columns, no backfill, nothing altered.

-- AlterTable
ALTER TABLE "InterviewSession" ADD COLUMN     "recordingPath" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN     "recordingContentType" TEXT;
ALTER TABLE "InterviewSession" ADD COLUMN     "recordingDurationMs" INTEGER;
