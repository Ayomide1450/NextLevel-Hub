import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { loadFinalInterviewForCandidate } from "@/lib/final-interview";

/**
 * GET /api/final-interview/[token]
 *
 * The candidate's view: the times on offer, or the one they booked. Reachable
 * with nothing but the token from their email — these candidates have no User
 * row and never touch NextAuth, so the token IS the credential, exactly as on
 * the interview and assessment surfaces.
 *
 * Never includes the video room URL. That is handed out only by the /join
 * route, inside the join window — in this payload it would be a permanent
 * join link for anyone the email was forwarded to.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Per token, not per IP: the token is the thing being guessed at, and an IP
  // limit is spread across addresses by anyone who cares to. A real candidate
  // opens this a handful of times.
  const limit = await checkRateLimit(`final-interview-view:${token}`, 120, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests. Wait a moment and reload." }, { status: 429 });
  }

  const view = await loadFinalInterviewForCandidate(token);
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ interview: view });
}
