import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext } from "@/lib/recruiter-team";
import { checkRateLimit } from "@/lib/rate-limit";
import { logError } from "@/lib/error-log";
import { recordInviteEvent, resolveActorName } from "@/lib/interview-invite-events";

/**
 * POST /api/recruiter/interview-invites/[id]/final-interview/outcome
 * Body: { outcome: "COMPLETED" | "NO_SHOW", note? }
 *
 * What actually happened. `COMPLETED` and `NO_SHOW` existed on the model from
 * the start and nothing ever set them, so after the window closed the card
 * simply went quiet and the pipeline could not tell an interviewed candidate
 * from one who never turned up.
 *
 * Null stays meaningful and is NOT a third enum value: "nobody has recorded
 * this" is a different fact from NO_SHOW, and defaulting an unrecorded
 * interview to no-show would put a mark against a candidate on the strength
 * of the recruiter not getting round to it.
 *
 * Sends the candidate nothing, either way. A no-show is a conversation the
 * company should have in its own words if it wants one, and an automated
 * "you missed your interview" to somebody whose train was cancelled is the
 * kind of message this product should never send on a recruiter's behalf.
 */
const OUTCOMES = ["COMPLETED", "NO_SHOW"] as const;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(recruiterId);
  if (!team.canInviteCandidates) {
    return NextResponse.json(
      { error: "Your access level is read-only, so you cannot record interview outcomes." },
      { status: 403 }
    );
  }

  const { allowed } = await checkRateLimit(`final-interview-outcome:${recruiterId}`, 120, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: "Too many updates. Wait a moment." }, { status: 429 });
  }

  let body: { outcome?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const outcome = typeof body.outcome === "string" ? body.outcome : "";
  if (!(OUTCOMES as readonly string[]).includes(outcome)) {
    return NextResponse.json({ error: "Outcome must be COMPLETED or NO_SHOW." }, { status: 400 });
  }
  const note =
    typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 1000) : null;

  try {
    const row = await prisma.finalInterview.findFirst({
      where: {
        inviteId: id,
        invite: { recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, invite: { select: { candidateName: true } } },
    });
    if (!row) return NextResponse.json({ error: "No interview found." }, { status: 404 });
    // Only a booked one has an outcome. Recording "completed" against an
    // offer nobody accepted would assert an interview that never happened.
    if (row.status !== "SCHEDULED" && !(OUTCOMES as readonly string[]).includes(row.status)) {
      return NextResponse.json(
        { error: "This candidate hasn't booked an interview, so there's no outcome to record." },
        { status: 409 }
      );
    }

    await prisma.finalInterview.update({
      where: { id: row.id },
      data: {
        status: outcome,
        outcomeNote: note,
        completedAt: outcome === "COMPLETED" ? new Date() : null,
      },
    });

    const actorName = await resolveActorName(recruiterId);
    await recordInviteEvent({
      inviteId: id,
      type: "FINAL_INTERVIEW_COMPLETED",
      actorType: "RECRUITER",
      actorId: recruiterId,
      message:
        outcome === "COMPLETED"
          ? `${actorName} recorded that ${row.invite.candidateName} attended their final interview`
          : `${actorName} recorded that ${row.invite.candidateName} did not attend their final interview`,
    }).catch(() => {});

    return NextResponse.json({ outcome });
  } catch (err) {
    logError("final-interview-outcome", err);
    return NextResponse.json({ error: "Could not record that." }, { status: 500 });
  }
}
