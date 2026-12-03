import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendAlertEmail } from "@/lib/email";
import { analyzeIssue } from "@/lib/ops-ai-analysis";
import { backfillMissingEmbeddings } from "@/lib/vector-search";
import { reconcileOnePayment, STALE_AFTER_MS, GIVE_UP_AFTER_MS } from "@/lib/payment-reconcile";
import { logError } from "@/lib/error-log";
import { deleteSessionReplay, rehostExternalOpportunityImage } from "@/lib/supabase";
import { computeApplicationMatchScore } from "@/lib/match-score";
import { pruneEventTables } from "@/lib/prune-events";
import { sweepExpiredInterviewVideos } from "@/lib/interview-video-retention";
import { autoCloseUnfinishedInterviews, autoCloseUnfinishedAssessments } from "@/lib/interview-auto-close";
import { sendDueInviteReminders, sendDueAssessmentReminders } from "@/lib/interview-invite-reminders";
import { sendDueFinalInterviewReminders, closeLapsedFinalInterviewOffers } from "@/lib/final-interview-sweeps";

const ERROR_AUTO_RESOLVE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

const APP_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

// Targets checked each run. Kept deliberately small and cheap — this fires
// on a schedule (see vercel.json), so it needs to be fast and not itself
// become a load problem. Each is a plain fetch; a page returning any 2xx/3xx
// counts as healthy (we're checking "does it load," not doing full visual
// verification, which needs a headless browser this environment can't add).
const TARGETS = [
  { name: "homepage", path: "/" },
  { name: "login", path: "/login" },
  { name: "signup", path: "/signup" },
  { name: "forgot-password", path: "/forgot-password" },
  { name: "opportunities", path: "/opportunities" },
  { name: "api-status", path: "/api/status" },
];

// GET /api/cron/synthetic-checks — triggered by Vercel Cron (see
// vercel.json). Protected by CRON_SECRET so this can't be triggered by
// anyone who finds the URL — Vercel automatically sends this header for
// configured cron jobs.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const results = [];

  for (const target of TARGETS) {
    const start = Date.now();
    let success = false;
    let statusCode: number | null = null;
    let errorMessage: string | null = null;

    try {
      const res = await fetch(`${APP_URL}${target.path}`, { signal: AbortSignal.timeout(10000) });
      statusCode = res.status;
      success = res.status < 400;
      if (!success) errorMessage = `Returned HTTP ${res.status}`;
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : "Request failed";
    }

    const responseMs = Date.now() - start;
    await prisma.syntheticCheckResult.create({
      data: { target: target.name, success, statusCode, responseMs, errorMessage },
    });
    results.push({ target: target.name, success, responseMs });

    if (!success) {
      const analysis = await analyzeIssue(
        `Synthetic check failed for "${target.name}" (${target.path}). Status: ${statusCode ?? "no response"}. Error: ${errorMessage}. Response time before failure: ${responseMs}ms.`
      );
      sendAlertEmail(
        `Synthetic check failed: ${target.name}`,
        `<p><strong>${target.name}</strong> (${target.path}) failed a routine health check.</p>
         <p>Status: ${statusCode ?? "no response"} · Error: ${errorMessage}</p>
         ${analysis ? `
           <p><strong>AI analysis</strong> (priority: ${analysis.priority}, urgency: ${analysis.urgency}):</p>
           <p>Root cause: ${analysis.rootCause}</p>
           <p>Recommended fix: ${analysis.recommendedFix}</p>
           <p>Likely affects real users: ${analysis.likelyAffectsUsers ? "Yes" : "Probably not"}</p>
         ` : ""}
         <p><a href="${APP_URL}/admin/ops">View the Operations Dashboard →</a></p>`
      ).catch(() => {});
    }
  }

  // Piggybacks on this same daily cron slot rather than requesting a new
  // one — semantic search silently excludes any opportunity whose embedding
  // failed to generate at create time (embeddings.ts never throws, just
  // returns null), and previously the only catch-up path was an admin
  // remembering to click a button on /admin/ai-suggestions after noticing
  // search results looked thin. This makes it self-healing.
  let embeddingBackfill = null;
  try {
    embeddingBackfill = await backfillMissingEmbeddings(25);
  } catch (err) {
    console.error("Daily embedding backfill failed:", err);
    logError("cron/synthetic-checks:embedding-backfill", err);
  }

  // Self-healing fix for opportunity images that silently stopped rendering:
  // a security fix (see next.config.js remotePatterns) locked next/image to
  // only accept **.supabase.co, but rows written before that change still
  // have their original external imageUrl, which next/image now rejects.
  // New writes already get rehosted at write time (rehostExternalOpportunityImage
  // in src/lib/supabase.ts) — this catches up any pre-existing rows, a small
  // batch per run so a slow/dead source URL can't blow out this cron's runtime.
  let imageBackfill = null;
  try {
    const ownHost = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname : null;
    const staleImages = ownHost
      ? await prisma.opportunity.findMany({
          where: { imageUrl: { not: null }, NOT: { imageUrl: { contains: ownHost } } },
          select: { id: true, imageUrl: true },
          take: 20,
        })
      : [];
    let rehosted = 0, failed = 0;
    for (const opp of staleImages) {
      try {
        const newUrl = await rehostExternalOpportunityImage(opp.imageUrl!);
        await prisma.opportunity.update({ where: { id: opp.id }, data: { imageUrl: newUrl } });
        rehosted++;
      } catch (err) {
        // Dead/unreachable source URL — clear it rather than leaving a
        // permanently-broken image; the UI already falls back to a
        // placeholder gracefully when imageUrl is null.
        await prisma.opportunity.update({ where: { id: opp.id }, data: { imageUrl: null } });
        failed++;
        logError("cron/synthetic-checks:image-backfill", err);
      }
    }
    imageBackfill = { checked: staleImages.length, rehosted, failed };
  } catch (err) {
    console.error("Daily opportunity image backfill failed:", err);
    logError("cron/synthetic-checks:image-backfill", err);
  }

  // Also piggybacks here rather than getting its own cron entry — Vercel's
  // Hobby plan caps a project at 2 cron jobs (this one + send-digests),
  // each at most once a day, so a 3rd entry fails the whole deployment
  // regardless of its schedule. This is the same daily safety-net sweep
  // that used to be its own /api/cron/reconcile-payments route: re-verify
  // any payment stuck at PENDING directly with its provider and grant/fail
  // it accordingly. /app/upgrade and /app/dashboard also reconcile a
  // signed-in user's own stale payments opportunistically on page load
  // (see src/lib/payment-reconcile.ts), so this daily sweep is really just
  // the catch-all for someone who never revisits the app after paying.
  let paymentReconciliation = null;
  try {
    const stalePending = await prisma.payment.findMany({
      where: {
        status: "PENDING",
        createdAt: { lt: new Date(Date.now() - STALE_AFTER_MS), gt: new Date(Date.now() - GIVE_UP_AFTER_MS) },
      },
    });
    let granted = 0, failed = 0, stillPending = 0, skipped = 0;
    for (const payment of stalePending) {
      const outcome = await reconcileOnePayment(payment);
      if (outcome === "granted") granted++;
      else if (outcome === "failed") failed++;
      else if (outcome === "skipped") skipped++;
      else stillPending++;
    }
    paymentReconciliation = { checked: stalePending.length, granted, failed, stillPending, skipped };
  } catch (err) {
    console.error("Daily payment reconciliation failed:", err);
    logError("cron/synthetic-checks:payment-reconciliation", err);
  }

  // Piggybacks here too, same Hobby-plan-cron-limit reasoning as the two
  // blocks above. Deletes both the Postgres row AND its Supabase Storage
  // blob for any SessionReplay past its 30-day expiresAt — this is what
  // actually keeps storage bounded, not just the row.
  let replayCleanup = null;
  try {
    const expired = await prisma.sessionReplay.findMany({ where: { expiresAt: { lt: new Date() } }, select: { id: true, storagePath: true } });
    for (const replay of expired) {
      await deleteSessionReplay(replay.storagePath);
    }
    if (expired.length > 0) {
      await prisma.sessionReplay.deleteMany({ where: { id: { in: expired.map((r) => r.id) } } });
    }
    replayCleanup = { deleted: expired.length };
  } catch (err) {
    console.error("Daily session-replay cleanup failed:", err);
    logError("cron/synthetic-checks:replay-cleanup", err);
  }

  // Same shape and same reasoning as the session-replay sweep directly
  // above, for recorded interview answers (InterviewTurn.videoPath): these
  // are videos of candidates' faces, mostly belonging to people with no
  // account here who can't delete anything themselves, so they get a
  // bounded retention window rather than living in the bucket forever.
  // Only the video blobs expire — the transcript, scores, and report are
  // kept, since those are the actual record of the assessment. See
  // src/lib/interview-video-retention.ts.
  let interviewVideoCleanup = null;
  try {
    interviewVideoCleanup = await sweepExpiredInterviewVideos();
  } catch (err) {
    console.error("Daily interview-video cleanup failed:", err);
    logError("cron/synthetic-checks:interview-video-cleanup", err);
  }

  // Nudges candidates whose 48-hour interview invite is nearly up and who
  // haven't started. Piggybacked here for the same reason the sweeps above
  // are: Vercel Hobby caps the project at 2 cron jobs and both slots are
  // taken (see CLAUDE.md). This route is pinged hourly by cron-job.org, which
  // is what makes "inside the last 12 hours" a tight enough trigger to be
  // useful — a daily-only run would fire anywhere up to 24 hours off.
  let inviteReminders = null;
  try {
    inviteReminders = await sendDueInviteReminders();
  } catch (err) {
    console.error("Interview invite reminders failed:", err);
    logError("cron/synthetic-checks:invite-reminders", err);
  }

  // Closes out candidates whose window passed without them finishing, and
  // tells them. Runs AFTER the reminder sweep on purpose: a candidate still
  // inside their window should be nudged, not closed, and ordering it this
  // way means a single run can never both chase and reject the same person.
  // The 48-hour grace period is what keeps this from racing the recruiter's
  // own Resend.
  let autoClosed = null;
  try {
    autoClosed = await autoCloseUnfinishedInterviews();
  } catch (err) {
    console.error("Interview auto-close failed:", err);
    logError("cron/synthetic-checks:interview-auto-close", err);
  }

  // The same nudge for a candidate sent a timed assessment who never opened
  // it. A separate try/catch rather than a shared one with the invite sweep
  // above: these are independent sends, and a provider failure on one must
  // not silently cost the other its whole run.
  let assessmentReminders = null;
  try {
    assessmentReminders = await sendDueAssessmentReminders();
  } catch (err) {
    console.error("Assessment reminders failed:", err);
    logError("cron/synthetic-checks:assessment-reminders", err);
  }

  // And the close-out for the ones the reminder above could not save. After
  // the assessment reminder sweep for the same reason the interview close-out
  // follows the invite reminder: nudge first, close later, never both in one
  // run.
  let assessmentsAutoClosed = null;
  try {
    assessmentsAutoClosed = await autoCloseUnfinishedAssessments();
  } catch (err) {
    console.error("Assessment auto-close failed:", err);
    logError("cron/synthetic-checks:assessment-auto-close", err);
  }

  // The day-before nudge for a booked final interview. Placed after the
  // close-outs because it concerns candidates who are progressing rather than
  // lapsing, and it must not share a budget slot with them.
  let finalInterviewReminders = null;
  try {
    finalInterviewReminders = await sendDueFinalInterviewReminders();
  } catch (err) {
    console.error("Final interview reminders failed:", err);
    logError("cron/synthetic-checks:final-interview-reminders", err);
  }

  // And the other half: interview times nobody booked. Cancels the dead offer
  // and tells the recruiter, so they can re-offer — this does NOT reject the
  // candidate, because an unanswered offer is not a decision about them.
  let lapsedFinalInterviews = null;
  try {
    lapsedFinalInterviews = await closeLapsedFinalInterviewOffers();
  } catch (err) {
    console.error("Lapsed final interview sweep failed:", err);
    logError("cron/synthetic-checks:final-interview-lapse", err);
  }

  // Auto-resolves an ErrorLog row once its specific `source` hasn't recurred
  // in 7 days — "hasn't happened again recently" is the practical, honest
  // definition of "fixed" that's actually automatable; there's no way to
  // know a specific code change was the cause without deploy-level
  // regression tracking, which this doesn't attempt.
  let errorAutoResolve = null;
  try {
    const cutoff = new Date(Date.now() - ERROR_AUTO_RESOLVE_AFTER_MS);
    const candidates = await prisma.errorLog.findMany({
      where: { resolved: false, createdAt: { lt: cutoff } },
      select: { id: true, source: true },
      distinct: ["source"],
    });
    let resolvedCount = 0;
    for (const candidate of candidates) {
      const recurredSince = await prisma.errorLog.count({
        where: { source: candidate.source, createdAt: { gte: cutoff } },
      });
      if (recurredSince === 0) {
        await prisma.errorLog.updateMany({
          where: { source: candidate.source, resolved: false },
          data: { resolved: true, resolvedAt: new Date() },
        });
        resolvedCount++;
      }
    }
    errorAutoResolve = { sourcesChecked: candidates.length, sourcesResolved: resolvedCount };
  } catch (err) {
    console.error("Daily error auto-resolve failed:", err);
    logError("cron/synthetic-checks:error-auto-resolve", err);
  }

  // Self-healing catch-up for applications that predate Phase 2's match
  // scoring, or whose score computation failed the first time (e.g. a
  // transient AI-provider error) — same "don't depend on someone noticing
  // and clicking a button" reasoning as the embedding backfill above.
  let matchScoreBackfill = null;
  try {
    const staleApplications = await prisma.application.findMany({
      where: { matchScore: null, opportunity: { submittedBy: { not: null }, applicationMethod: "INTERNAL" } },
      select: { id: true },
      take: 20,
    });
    for (const app of staleApplications) {
      await computeApplicationMatchScore(app.id);
      await new Promise((r) => setTimeout(r, 300)); // stay well under the AI provider's rate limit
    }
    matchScoreBackfill = { processed: staleApplications.length };
  } catch (err) {
    console.error("Daily match-score backfill failed:", err);
    logError("cron/synthetic-checks:match-score-backfill", err);
  }

  // Piggybacks here too, same Hobby-plan-cron-limit reasoning as the blocks
  // above — see src/app/api/cron/prune-events/route.ts for why that route
  // exists but isn't registered in vercel.json. Keeps RateLimitEvent and
  // UsageEvent bounded instead of growing forever.
  let eventPruning = null;
  try {
    eventPruning = await pruneEventTables();
  } catch (err) {
    console.error("Daily rate-limit/usage event pruning failed:", err);
    logError("cron/synthetic-checks:event-pruning", err);
  }

  return NextResponse.json({ checkedAt: new Date().toISOString(), results, embeddingBackfill, paymentReconciliation, replayCleanup, interviewVideoCleanup, inviteReminders, autoClosed, assessmentReminders, assessmentsAutoClosed, finalInterviewReminders, lapsedFinalInterviews, errorAutoResolve, imageBackfill, eventPruning });
}
