import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authorizeInterviewSession } from "@/lib/interview-actor";
import { deleteInterviewSession } from "@/lib/interview-deletion";

// GET /api/interviews/[id] — full session config + ordered turns. Powers
// resuming the live interview page and rendering the report page (the
// report itself is just the `report` Json column on this same response,
// not a separate endpoint).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  try {
    // Ownership (and 404-not-403 on a mismatch, so a guessed id can't confirm
    // a session exists) is decided in one place for every interview route —
    // see interview-actor.ts. Handles both a signed-in User and a
    // company-referred candidate with no account.
    // Read-only access is deliberately wider than the mutating routes: a
    // completed invite must still be readable so the candidate sees the
    // finished screen (and withdraw button) after a refresh.
    const access = await authorizeInterviewSession(id, { forRead: true });
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

    const session = await prisma.interviewSession.findUniqueOrThrow({
      where: { id },
      include: {
        turns: {
          orderBy: { turnIndex: "asc" },
          // The integrity counters and the video storage path are
          // deliberately NOT selected here. This endpoint is read by the
          // interviewee's own browser, and telling a candidate mid-interview
          // exactly how many tab-switches have been logged against them is
          // handing them the spec for evading it. The company reads those
          // columns through its own recruiter-side route instead.
          select: { turnIndex: true, questionText: true, answerText: true, createdAt: true },
        },
        // Only ever set for a recruiter-requested screening (see
        // request-screening/route.ts) — lets the frontend show a banner
        // distinguishing a real screening from ordinary self-practice, since
        // otherwise the two look identical to the candidate.
        application: { select: { opportunity: { select: { title: true, organization: true } } } },
        // The company-referred equivalent of that banner: this candidate
        // never applied to anything here, so the role/company has to come
        // off the invite.
        invite: { select: { roleTitle: true, companyName: true } },
      },
    });

    return NextResponse.json(session);
  } catch (err) {
    console.error("Interview session load error:", err);
    return NextResponse.json({ error: "Couldn't load your interview. Please try again." }, { status: 502 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await authorizeInterviewSession(id, { forDeletion: true });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });

  const deleted = await deleteInterviewSession(id);
  if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ deleted: true });
}
