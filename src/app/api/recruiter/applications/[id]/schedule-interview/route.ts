import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { sendInterviewScheduledEmail } from "@/lib/email";

// POST /api/recruiter/applications/[id]/schedule-interview — { scheduledAt }
// Generates a Jitsi Meet room — no API key or external call needed, the
// public Jitsi server (meet.jit.si) creates any room on-the-fly the moment
// someone joins it, so a random, hard-to-guess room name is all that's
// actually required here.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: true, user: { select: { email: true, name: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (application.opportunity.submittedBy !== session.user.id) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for your own postings." }, { status: 403 });
  }

  const { scheduledAt } = await request.json();
  if (!scheduledAt) return NextResponse.json({ error: "scheduledAt is required." }, { status: 400 });

  const nextRound = application.interviewRound + 1;
  const roomName = `nlh-${crypto.randomBytes(8).toString("hex")}`;

  const updated = await prisma.application.update({
    where: { id },
    data: {
      status: "INTERVIEW",
      interviewRound: nextRound,
      interviewScheduledAt: new Date(scheduledAt),
      interviewRoomName: roomName,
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
    `${appUrl}/interview/${id}`
  ).catch(() => {});

  return NextResponse.json(updated);
}
