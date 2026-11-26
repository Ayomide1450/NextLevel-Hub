import { prisma } from "@/lib/prisma";
import { deleteInterviewAnswerVideos } from "@/lib/supabase";

// Retention sweep for recorded interview answers (InterviewTurn.videoPath).
//
// Why this exists at all: these are videos of people's faces answering
// questions about their careers, uploaded by candidates who in most cases
// have no account here and no way to log in and delete anything
// themselves. Keeping them forever is both a storage cost that only ever
// grows and the kind of data-retention position that becomes a problem
// retroactively. A hiring decision is made within weeks; the recording has
// no purpose years later.
//
// What it deliberately does NOT delete: the interview itself. The
// transcript, the scores, and the report are small, text-only, and are the
// actual record of the assessment — a company that needs to justify a
// hiring decision later should still have them. Only the video blobs and
// their pointers go. So an old interview degrades to "transcript and
// scores, recordings expired", not to nothing.

// 180 days. Comfortably longer than any realistic hiring cycle (so a
// recording is never pulled out from under a company still deciding), and
// long enough to cover a candidate re-applying or a dispute about the
// process, while still being a bounded, defensible retention window rather
// than "forever".
export const INTERVIEW_VIDEO_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

// Bounded per run. This piggybacks on a cron route that shares a hard time
// budget with several other jobs (see the synthetic-checks route), so the
// sweep takes a capped bite each day rather than attempting an unbounded
// backlog and starving everything after it. At one run a day this still
// clears far more than a day's worth of new interviews.
const MAX_TURNS_PER_RUN = 200;

export type VideoRetentionResult = {
  /** Turn rows whose video pointers were cleared. */
  cleared: number;
  /** Whole-session recordings (realtime interviews) cleared. */
  clearedSessions: number;
  /** Storage objects actually handed to Supabase for deletion. */
  deleted: number;
  /** True when the cap was hit, so a backlog remains for the next run. */
  more: boolean;
};

/**
 * Deletes the stored video for every answer belonging to an interview that
 * finished (or, if never finished, started) longer ago than the retention
 * window, then clears the pointers on those turns.
 *
 * Storage deletion happens BEFORE the DB update, deliberately. If the
 * Supabase call fails, the rows keep their videoPath and the next run
 * retries them — the failure mode is "deleted late", which is recoverable.
 * Clearing the pointers first would invert that into "the blob is orphaned
 * in the bucket forever with nothing left pointing at it", which is
 * unrecoverable without manually listing the bucket, and is exactly the
 * leak this function exists to prevent.
 */
export async function sweepExpiredInterviewVideos(now: Date = new Date()): Promise<VideoRetentionResult> {
  const cutoff = new Date(now.getTime() - INTERVIEW_VIDEO_RETENTION_MS);

  const expiredTurns = await prisma.interviewTurn.findMany({
    where: {
      videoPath: { not: null },
      session: {
        // An abandoned interview is aged from startedAt, since completedAt
        // is null forever on those — without this arm they would be the
        // one category that never expires, which is the opposite of what
        // you want (nobody is reviewing an interview that was never
        // finished).
        OR: [{ completedAt: { lt: cutoff } }, { completedAt: null, startedAt: { lt: cutoff } }],
      },
    },
    select: { id: true, videoPath: true },
    // Oldest first, so a backlog drains in a predictable order instead of
    // leaving the very oldest recordings behind indefinitely.
    orderBy: { createdAt: "asc" },
    take: MAX_TURNS_PER_RUN,
  });

  // Realtime interviews have no per-turn clips — they produce one
  // continuous recording on the session row instead. Sweeping only
  // InterviewTurn would leave every realtime recording in the bucket
  // forever, which is exactly the leak this module exists to prevent.
  const expiredSessions = await prisma.interviewSession.findMany({
    where: {
      recordingPath: { not: null },
      OR: [{ completedAt: { lt: cutoff } }, { completedAt: null, startedAt: { lt: cutoff } }],
    },
    select: { id: true, recordingPath: true },
    orderBy: { startedAt: "asc" },
    take: MAX_TURNS_PER_RUN,
  });

  if (expiredTurns.length === 0 && expiredSessions.length === 0) {
    return { cleared: 0, clearedSessions: 0, deleted: 0, more: false };
  }

  const paths = [
    ...expiredTurns.map((t) => t.videoPath),
    ...expiredSessions.map((s) => s.recordingPath),
  ].filter((p): p is string => Boolean(p));

  // Storage first, pointers second — see the doc comment above. One call
  // for both kinds, since they share a bucket.
  await deleteInterviewAnswerVideos(paths);

  if (expiredTurns.length > 0) {
    await prisma.interviewTurn.updateMany({
      where: { id: { in: expiredTurns.map((t) => t.id) } },
      // videoDurationMs is kept on purpose — it's a harmless number, and it
      // lets the report still say "there was a 47-second recording here,
      // now expired" rather than being silent about whether one ever
      // existed.
      data: { videoPath: null, videoContentType: null },
    });
  }

  if (expiredSessions.length > 0) {
    // recordingDurationMs likewise kept, for the same reason.
    await prisma.interviewSession.updateMany({
      where: { id: { in: expiredSessions.map((s) => s.id) } },
      data: { recordingPath: null, recordingContentType: null },
    });
  }

  return {
    cleared: expiredTurns.length,
    clearedSessions: expiredSessions.length,
    deleted: paths.length,
    more: expiredTurns.length === MAX_TURNS_PER_RUN || expiredSessions.length === MAX_TURNS_PER_RUN,
  };
}
