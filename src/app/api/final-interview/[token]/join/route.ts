import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { resolveJoinUrl } from "@/lib/final-interview";

export const maxDuration = 20;

const REFUSALS: Record<string, string> = {
  NOT_FOUND: "This interview link isn't valid any more.",
  NOT_SCHEDULED: "You haven't booked a time for this interview yet.",
  TOO_EARLY: "The room opens 10 minutes before your interview. Come back just before then.",
  TOO_LATE: "This interview has finished. Reply to the email you received if you need to speak to the team.",
  NOT_VIDEO: "This interview isn't a video call — the joining details are on your interview page.",
  ROOM_FAILED:
    "We couldn't open the video room just now. Reload in a moment, and reply to the email you received if it keeps failing.",
};

/**
 * POST /api/final-interview/[token]/join
 *
 * Hands out the video room URL, creating the room on first use.
 *
 * A POST rather than a GET because it has a side effect — the first call
 * provisions a real Daily.co room. Gated on the join window, so the
 * unauthenticated URL exists for the hour around the interview rather than
 * from the moment a time is booked. See src/lib/final-interview.ts for why
 * the room is created lazily at all (Daily's 5-room cap).
 */
export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Generous: a candidate with a flaky connection may well press Join several
  // times, and locking them out of their own interview to save a few API
  // calls would be the wrong trade by a wide margin.
  const limit = await checkRateLimit(`final-interview-join:${token}`, 40, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many attempts. Wait a moment." }, { status: 429 });
  }

  try {
    const result = await resolveJoinUrl(token);
    if (!result.ok) {
      return NextResponse.json(
        { error: REFUSALS[result.reason] ?? "You can't join yet.", reason: result.reason },
        { status: result.reason === "NOT_FOUND" ? 404 : 409 }
      );
    }
    return NextResponse.json({ url: result.url, external: result.external });
  } catch (err) {
    logError("final-interview-join", err);
    return NextResponse.json({ error: "Could not open the video room." }, { status: 500 });
  }
}
