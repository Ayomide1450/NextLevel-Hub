import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { saveAnswer } from "@/lib/assessment-attempt";

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "This assessment link isn't valid any more.",
  NOT_STARTED: "This assessment hasn't been started.",
  EXPIRED: "The time limit has been reached, so this answer wasn't saved.",
  ALREADY_SUBMITTED: "This assessment has already been submitted.",
  BAD_QUESTION: "That question isn't part of this assessment.",
  // The honest wording for what has actually happened: they moved on, and
  // the section they left is closed. "Invalid question" would read as a bug
  // in the test rather than as the rule it is.
  WRONG_SECTION: "That question belongs to a section you've already finished, so it wasn't saved.",
};

/**
 * Autosave for a single answer.
 *
 * Called repeatedly as the candidate works — on answer change, on question
 * navigation, and on a timer — because a dropped connection or a closed
 * laptop must not destroy a timed attempt that cannot be retaken.
 *
 * The limit is deliberately high. This is a save endpoint on a 30-minute
 * test with up to eight questions and debounced typing behind it; a limit
 * tight enough to feel like protection would start silently discarding a
 * real candidate's work, which is a far worse failure than the write volume
 * it would prevent. The real bounds are the response size cap in saveAnswer
 * and the fact that a token is only valid for one attempt.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const limit = await checkRateLimit(`assessment-answer:${token}`, 600, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many saves. Wait a moment." }, { status: 429 });
  }

  let body: {
    questionId?: unknown;
    responseText?: unknown;
    selectedOptions?: unknown;
    timeSpentMs?: unknown;
    tabSwitchCount?: unknown;
    pasteCount?: unknown;
    noFaceMs?: unknown;
    multiFaceMs?: unknown;
    faceMonitoringSupported?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (typeof body.questionId !== "string" || !body.questionId) {
    return NextResponse.json({ error: "A question is required." }, { status: 400 });
  }

  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

  const result = await saveAnswer(token, {
    questionId: body.questionId,
    responseText: typeof body.responseText === "string" ? body.responseText : null,
    selectedOptions: Array.isArray(body.selectedOptions)
      ? body.selectedOptions.filter((i): i is number => typeof i === "number")
      : [],
    timeSpentMs: num(body.timeSpentMs),
    // Client-reported, and therefore defeatable by a modified client —
    // accepted, exactly as on InterviewTurn, because none of it is
    // observable server-side without a native proctoring agent. saveAnswer
    // takes the MAX against what's stored so a later request can't reset a
    // counter to zero.
    tabSwitchCount: num(body.tabSwitchCount),
    pasteCount: num(body.pasteCount),
    noFaceMs: num(body.noFaceMs),
    multiFaceMs: num(body.multiFaceMs),
    faceMonitoringSupported: body.faceMonitoringSupported === true,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: MESSAGES[result.reason] ?? "That answer couldn't be saved." },
      { status: result.reason === "NOT_FOUND" ? 404 : 409 }
    );
  }

  // The remaining time comes back on every save, which is what keeps a
  // client clock that has drifted (a sleeping laptop, a throttled background
  // tab) honest against the server's.
  return NextResponse.json({ ok: true, remainingSeconds: result.remainingSeconds });
}
