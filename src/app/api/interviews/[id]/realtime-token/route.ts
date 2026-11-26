import { NextResponse } from "next/server";
import { authorizeInterviewSession, actorRateLimitKey, interviewConfigFromSession } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { isRealtimeInterviewConfigured, mintRealtimeToken } from "@/lib/realtime-interview";
import { logError } from "@/lib/error-log";

export const maxDuration = 30;

// POST /api/interviews/[id]/realtime-token
//
// Mints a short-lived, config-locked Gemini Live token so the candidate's
// browser can open a realtime voice session DIRECTLY with Google. We never
// relay the audio: a Live session lasts as long as the interview, and a
// Vercel function can't hold a WebSocket open that long (300s max duration).
//
// The response is deliberately shaped as "realtime, or not" rather than
// success/error. Every failure path — not configured, rate limited, free-tier
// concurrency ceiling reached, Gemini down — returns 200 with
// { realtime: false } and a reason, and the client silently runs the
// turn-based interview instead. A candidate must never be told to come back
// later because somebody else happens to be interviewing right now.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  // Self-practice stays on the turn-based path. Not for cost (Live is free
  // on this tier) but for the concurrency ceiling: a practice session must
  // not consume one of the handful of simultaneous slots that a real
  // company-referred interview needs.
  const isReviewedInterview = Boolean(session.externalCandidateId || session.requestedByRecruiterId);
  if (!isReviewedInterview) {
    return NextResponse.json({ realtime: false, reason: "PRACTICE_SESSION" });
  }

  if (!isRealtimeInterviewConfigured()) {
    return NextResponse.json({ realtime: false, reason: "NOT_CONFIGURED" });
  }

  // Deliberately tight. One token covers an entire interview including
  // reconnects (resumption doesn't need a new token), so a client asking
  // repeatedly is either buggy or probing, and each mint consumes free-tier
  // quota that other candidates need.
  const { allowed } = await checkRateLimit(`interview-realtime-token:${actorRateLimitKey(actor)}`, 10, 30 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ realtime: false, reason: "RATE_LIMITED" });
  }

  try {
    const minted = await mintRealtimeToken(interviewConfigFromSession(session), session.voice);
    if (!minted) {
      // mintRealtimeToken already logged the specific cause. Most commonly
      // this is the free tier's concurrent-session limit, which is an
      // ordinary outcome rather than a fault.
      return NextResponse.json({ realtime: false, reason: "UNAVAILABLE" });
    }

    return NextResponse.json({
      realtime: true,
      token: minted.token,
      wsUrl: minted.wsUrl,
      model: minted.model,
      expiresAt: minted.expiresAt,
      // The Live API requires a setup frame first on every connection even
      // when the token locks the config, so the client has to send one —
      // and it must match what was baked into the token. Handing it back
      // here is what guarantees they agree; the client echoes it verbatim
      // and composes nothing of its own. Tampering with it fails against
      // the locked token rather than taking effect.
      setup: minted.setup,
    });
  } catch (err) {
    console.error("Realtime token route error:", err);
    logError("api/interviews/realtime-token", err);
    return NextResponse.json({ realtime: false, reason: "UNAVAILABLE" });
  }
}
