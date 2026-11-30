import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession, actorRateLimitKey } from "@/lib/interview-actor";
import { checkRateLimit } from "@/lib/rate-limit";
import { recordInviteEvent } from "@/lib/interview-invite-events";
import { logError } from "@/lib/error-log";

export const maxDuration = 15;

// Coarse buckets, so a report is one tap plus optional text. A candidate
// mid-interview with a broken camera will not fill in a form, and the whole
// value of this is capturing the problem AT the moment it happens rather
// than reconstructing it from an abandoned session afterwards.
const CATEGORIES = [
  "AUDIO",
  "VIDEO",
  "QUESTION_NOT_PLAYING",
  "UPLOAD_FAILED",
  "FROZE",
  "OTHER",
] as const;

/**
 * POST /api/interviews/[id]/report-issue
 *
 * Lets the person actually sitting the interview say something is wrong.
 *
 * Accepted while the interview is IN_PROGRESS *and* after it finishes: the
 * most common report is "the last question never played and I had to guess",
 * which the candidate only has the presence of mind to send once they're
 * done. Rejecting it then would discard the single most useful report.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // forRead, because a completed interview must still accept a report — the
  // mutating-route check would 404 a candidate who just finished.
  const access = await authorizeInterviewSession(id, { forRead: true });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const { session, actor } = access;

  // Generous: a candidate having a genuinely bad time may report three
  // separate things, and the failure mode of a tight limit here is silencing
  // the person we built this for. Loose enough to be usable, tight enough
  // that it can't be used to write unbounded rows.
  const { allowed } = await checkRateLimit(`interview-report-issue:${actorRateLimitKey(actor)}`, 10, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "You've sent several reports already — we have them. Please reply to the invite email if you need more help." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const category = typeof body.category === "string" ? body.category : "";
  if (!(CATEGORIES as readonly string[]).includes(category)) {
    return NextResponse.json({ error: "Pick what went wrong." }, { status: 400 });
  }

  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  const message = rawMessage ? rawMessage.slice(0, 2000) : null;
  const turnIndex =
    Number.isInteger(body.turnIndex) && body.turnIndex >= 0 ? (body.turnIndex as number) : null;

  try {
    await prisma.interviewIssueReport.create({
      data: {
        sessionId: id,
        category,
        message,
        turnIndex,
        // From the header, not from the client body: a candidate under
        // interview pressure should not be asked to find their browser
        // version, and a client-supplied string here would be unverified
        // free text in a field that reads as diagnostic fact.
        userAgent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
      },
    });

    // Surfaced on the recruiter's accountability trail too, so the problem is
    // visible from the candidate's row and not only inside the report page.
    // actorType CANDIDATE: this is the one kind of entry the candidate, not
    // the company, authors.
    const invite = await prisma.interviewInvite
      .findFirst({ where: { sessionId: id }, select: { id: true, candidateName: true } })
      .catch(() => null);
    if (invite) {
      await recordInviteEvent({
        inviteId: invite.id,
        type: "ISSUE_REPORTED",
        actorType: "CANDIDATE",
        actorName: invite.candidateName,
        message: `Reported a problem during the interview (${category.toLowerCase().replace(/_/g, " ")})${
          turnIndex !== null ? ` on question ${turnIndex + 1}` : ""
        }`,
      });
    }

    // Logged at warn level deliberately: several reports of the same category
    // across different candidates in one evening is how we find out OUR side
    // broke (a TTS outage reads as "QUESTION_NOT_PLAYING" from every
    // candidate at once), which no per-candidate view would reveal.
    console.warn(
      `[interview-issue] session=${id} category=${category} turn=${turnIndex ?? "n/a"} status=${session.status}`
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Interview issue report error:", err);
    logError("api/interviews/report-issue", err);
    return NextResponse.json({ error: "Couldn't send that report. Please try again." }, { status: 500 });
  }
}
