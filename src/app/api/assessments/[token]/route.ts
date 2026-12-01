import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { loadAssessmentForCandidate } from "@/lib/assessment-attempt";

/**
 * The candidate's view of their assessment.
 *
 * Reachable with nothing but the 32-byte token from their email — these
 * candidates have no User row and never touch NextAuth, so the token IS the
 * credential (see INTERVIEW-PHASE-2-PLAN.md). That makes two things
 * non-negotiable here:
 *
 *   1. Questions are only included once the attempt is actually running.
 *      loadAssessmentForCandidate enforces it; without that, fetching this
 *      endpoint would be a free, untimed preview of the whole paper, which
 *      is the easiest imaginable way to defeat the timer.
 *   2. Answer keys never appear, because the payload is built by
 *      toCandidateQuestion's allowlist rather than by serializing rows.
 *
 * Rate-limited per token rather than per IP: a token is the thing being
 * guessed at, and an IP limit is spread across addresses by anyone who cares
 * to. A legitimate candidate polls this a handful of times.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`assessment-view:${token}`, 120, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Wait a moment and reload." },
      { status: 429 }
    );
  }

  const view = await loadAssessmentForCandidate(token);
  // One response for unknown, withdrawn and deleted alike — distinguishing
  // them would tell an unauthenticated caller which tokens exist.
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ assessment: view });
}
