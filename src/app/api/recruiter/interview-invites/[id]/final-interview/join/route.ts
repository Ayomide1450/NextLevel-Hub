import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext } from "@/lib/recruiter-team";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { resolveJoinUrl } from "@/lib/final-interview";

export const maxDuration = 20;

/**
 * POST /api/recruiter/interview-invites/[id]/final-interview/join
 *
 * The interviewer's way into the room.
 *
 * This route exists because the candidate's token is deliberately withheld
 * from every recruiter-facing payload — possession of it is what lets someone
 * join AS the candidate, the same reason the interview invite token is
 * withheld. Which meant the first version of this feature had no path for the
 * interviewer at all: the panel told them to use the candidate's link, and
 * there was no way for them to obtain it. The company could arrange an
 * interview it could not attend.
 *
 * So the recruiter is authorised the normal way — session plus team
 * visibility — and the server resolves the same room the candidate gets,
 * without the token ever reaching the browser. `resolveJoinUrl` is shared, so
 * both sides land in the SAME room; a second room would put the two of them
 * in different calls, each waiting for the other.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { allowed } = await checkRateLimit(`final-interview-recruiter-join:${recruiterId}`, 60, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many attempts. Wait a moment." }, { status: 429 });
  }

  try {
    const team = await getTeamContext(recruiterId);

    // Scoped to the workspace, and the token is read here rather than ever
    // being sent anywhere: it is the credential, and the recruiter only needs
    // the room it resolves to.
    const row = await prisma.finalInterview.findFirst({
      where: {
        inviteId: id,
        status: "SCHEDULED",
        invite: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
      },
      orderBy: { createdAt: "desc" },
      select: { token: true },
    });
    if (!row) return NextResponse.json({ error: "No booked interview found." }, { status: 404 });

    const result = await resolveJoinUrl(row.token);
    if (!result.ok) {
      const messages: Record<string, string> = {
        NOT_FOUND: "That interview could not be found.",
        NOT_SCHEDULED: "The candidate hasn't picked a time yet.",
        TOO_EARLY: "The room opens 10 minutes before the interview starts.",
        TOO_LATE: "This interview's window has closed.",
        NOT_VIDEO: "This interview isn't a video call.",
        ROOM_FAILED:
          "We couldn't open the video room. Check that DAILY_API_KEY is set, then try again.",
      };
      return NextResponse.json(
        { error: messages[result.reason] ?? "You can't join yet.", reason: result.reason },
        { status: 409 }
      );
    }

    return NextResponse.json({ url: result.url, external: result.external });
  } catch (err) {
    logError("final-interview-recruiter-join", err);
    return NextResponse.json({ error: "Could not open the video room." }, { status: 500 });
  }
}
