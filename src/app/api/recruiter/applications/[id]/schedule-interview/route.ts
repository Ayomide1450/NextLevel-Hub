import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { sendInterviewScheduledEmail } from "@/lib/email";
import { createInterviewRoom } from "@/lib/daily";
import { notifyInterviewScheduled } from "@/lib/application-notify";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/applications/[id]/schedule-interview — { scheduledAt }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: true, user: { select: { email: true, name: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-schedule-interview:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're scheduling too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { scheduledAt } = await request.json();
  if (!scheduledAt) return NextResponse.json({ error: "scheduledAt is required." }, { status: 400 });

  const roomUrl = await createInterviewRoom(new Date(scheduledAt));
  if (!roomUrl) {
    return NextResponse.json(
      { error: "Couldn't create the video room right now — check that DAILY_API_KEY is set correctly, then try again." },
      { status: 502 }
    );
  }

  const nextRound = application.interviewRound + 1;

  const updated = await prisma.application.update({
    where: { id },
    data: {
      status: "INTERVIEW",
      interviewRound: nextRound,
      interviewScheduledAt: new Date(scheduledAt),
      interviewRoomName: roomUrl, // now stores the full Daily.co room URL, not a bare Jitsi room name
      interviewConfirmedAt: null, // a fresh proposal always needs a fresh confirmation
    },
  });

  const appUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const dateTimeLabel = `${nextRound > 1 ? `Round ${nextRound} — ` : ""}${new Date(scheduledAt).toLocaleString()}`;
  sendInterviewScheduledEmail(
    application.user.email,
    application.user.name || "there",
    application.opportunity.title,
    application.opportunity.organization,
    dateTimeLabel,
    `${appUrl}/interview/${id}`,
    new Date(scheduledAt),
    undefined,
    id
  ).catch(() => {});
  notifyInterviewScheduled(application.userId, application.opportunity.title, application.opportunity.organization, dateTimeLabel, id);

  return NextResponse.json(updated);
}
