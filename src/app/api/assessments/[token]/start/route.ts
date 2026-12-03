import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { loadAssessmentForCandidate, startAttempt } from "@/lib/assessment-attempt";

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "This assessment link isn't valid any more.",
  ALREADY_SUBMITTED: "You've already submitted this assessment.",
  PAST_DUE: "The deadline to start this assessment has passed.",
  TIMED_OUT: "The time limit for this assessment has already been reached.",
  NO_QUESTIONS: "This assessment has no questions. Please reply to the email you received.",
  // Reachable only by a client that skipped the identity screen — the UI
  // doesn't show Start until it is confirmed. Worth a real sentence anyway,
  // because "this can't be started" would be a dead end.
  IDENTITY_NOT_CONFIRMED:
    "Please confirm your name and the email address this assessment was sent to before starting.",
};

/**
 * Starts the clock and returns the paper.
 *
 * Must be triggered by a real button press rather than fired on page load —
 * the candidate has to be able to open the link, read what they're in for,
 * and choose when to begin. A timer that starts because an email client
 * prefetched a URL would be indefensible.
 *
 * startAttempt is idempotent: a refresh, a double-click or a dropped
 * connection returns the EXISTING deadline rather than a fresh one. Handing
 * out a new deadline per call would be unlimited time.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`assessment-start:${token}`, 20, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many attempts. Wait a moment." }, { status: 429 });
  }

  const result = await startAttempt(token);
  if (!result.ok) {
    return NextResponse.json(
      { error: MESSAGES[result.reason] ?? "This assessment can't be started.", reason: result.reason },
      { status: result.reason === "NOT_FOUND" ? 404 : 409 }
    );
  }

  // Re-read through the same loader the GET uses, so the started response
  // and a subsequent reload are built by one code path — and so the
  // questions it returns go through the allowlist rather than being
  // assembled a second way here.
  const view = await loadAssessmentForCandidate(token);
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ assessment: view, resumed: result.alreadyRunning });
}
