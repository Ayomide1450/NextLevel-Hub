import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";

export const maxDuration = 15;

// POST /api/interviews/[id]/integrity
// { turnIndex, tabSwitchCount, pasteCount, noFaceMs, multiFaceMs, faceMonitoringSupported }
//
// Records what the browser observed while ONE answer was being recorded.
// Reported by the client, which means a determined candidate can suppress
// it — a modified client simply never posts here, or posts zeroes. That is
// a known and accepted limitation, not an oversight: everything in this
// payload (window focus, paste events, webcam frame analysis) is only
// observable from inside the candidate's browser, so there is no
// server-side alternative short of a native proctoring agent, which this
// product isn't. The signals catch casual, unplanned cheating; they are not
// claimed to be tamper-proof, and the report UI presents them as flags for
// a human rather than as proof. Values are clamped below so a tampered
// client can at least not inject absurd numbers into a company's report.
//
// Posted once per answer, after the recording stops, rather than streamed
// live — a per-event endpoint would mean dozens of requests per answer for
// data nobody reads until the interview is over.

// An answer is capped at 3 minutes client-side, so no per-answer duration
// can legitimately exceed that. Anything larger is a broken or tampered
// client; clamping keeps "no face for 4,000 hours" out of the report.
const MAX_ANSWER_MS = 3 * 60 * 1000;
const MAX_EVENT_COUNT = 500;

function clampCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.floor(value), MAX_EVENT_COUNT);
}

function clampMs(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.floor(value), MAX_ANSWER_MS);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const access = await authorizeInterviewSession(id);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  if (session.status !== "IN_PROGRESS") {
    return NextResponse.json({ error: "This interview has already ended." }, { status: 400 });
  }

  // Same reasoning as the video route: only interviews a company actually
  // reviews carry integrity signals. Monitoring someone's own private
  // practice session would be surveillance with no reader.
  if (!session.externalCandidateId && !session.requestedByRecruiterId) {
    return NextResponse.json({ error: "Integrity signals aren't recorded for practice interviews." }, { status: 403 });
  }

  const { allowed } = await checkRateLimit(`interview-integrity:${actorRateLimitKey(actor)}`, 60, 10 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many requests too quickly." }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const turnIndex = typeof body.turnIndex === "number" ? body.turnIndex : NaN;
  if (Number.isNaN(turnIndex)) return NextResponse.json({ error: "turnIndex is required." }, { status: 400 });

  const turn = await prisma.interviewTurn.findFirst({ where: { sessionId: id, turnIndex } });
  if (!turn) return NextResponse.json({ error: "That question doesn't exist on this interview." }, { status: 404 });

  // Written with `increment` rather than assignment because re-recording an
  // answer posts a second report for the same turn, and a candidate who
  // tab-switched during the first attempt shouldn't be able to erase that
  // by re-recording. faceMonitoringSupported is an OR for the same reason:
  // once we know the browser could see a face, a later payload claiming
  // otherwise shouldn't downgrade it.
  await prisma.interviewTurn.update({
    where: { id: turn.id },
    data: {
      tabSwitchCount: { increment: clampCount(body.tabSwitchCount) },
      pasteCount: { increment: clampCount(body.pasteCount) },
      noFaceMs: { increment: clampMs(body.noFaceMs) },
      multiFaceMs: { increment: clampMs(body.multiFaceMs) },
      faceMonitoringSupported: turn.faceMonitoringSupported || body.faceMonitoringSupported === true,
    },
  });

  // Returns nothing about what was recorded. This endpoint is called by the
  // candidate's own browser, and echoing the accumulated counters back
  // would tell them exactly what has been logged against them — which is
  // the spec for evading it.
  return NextResponse.json({ ok: true });
}
