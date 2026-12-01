import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { advanceSection, loadAssessmentForCandidate } from "@/lib/assessment-attempt";

const MESSAGES: Record<string, string> = {
  NOT_FOUND: "This assessment link isn't valid any more.",
  NOT_STARTED: "This assessment hasn't been started.",
  ALREADY_SUBMITTED: "This assessment has already been submitted.",
};

/**
 * Moves the candidate on to the next section of the battery, starting that
 * section's clock.
 *
 * Needs its own endpoint rather than being folded into the answer route,
 * because entering a section is what STAMPS its deadline — so it has to be
 * an explicit act by the candidate at a moment they chose. Doing it
 * implicitly on the first answer of a section would mean the clock started
 * whenever the page happened to load, including on a prefetch; doing it when
 * the previous section ended would burn a candidate's time while they were
 * reading the intro card for the next one.
 *
 * `fromIndex` is required. Without it a stale tab clicking "continue" twice
 * would skip a whole section — see advanceSection, where it is the
 * conditional in the update.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Generous: the real bound is that there are only four sections and
  // advanceSection refuses to move past the last one. A limit tight enough
  // to feel protective would strand a candidate between sections of a timed
  // test they cannot retake.
  const limit = await checkRateLimit(`assessment-section:${token}`, 60, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests. Wait a moment." }, { status: 429 });
  }

  let body: { fromIndex?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const fromIndex = body.fromIndex;
  if (typeof fromIndex !== "number" || !Number.isInteger(fromIndex) || fromIndex < 0) {
    return NextResponse.json({ error: "A section index is required." }, { status: 400 });
  }

  const result = await advanceSection(token, fromIndex);
  if (!result.ok) {
    return NextResponse.json(
      { error: MESSAGES[result.reason] ?? "You can't move on right now." },
      { status: result.reason === "NOT_FOUND" ? 404 : 409 }
    );
  }

  // Re-read through the same loader the GET uses, so the questions in this
  // response go through the candidate allowlist rather than being assembled
  // a second way here — the same reasoning as the start route.
  const view = await loadAssessmentForCandidate(token);
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ assessment: view, done: result.done });
}
