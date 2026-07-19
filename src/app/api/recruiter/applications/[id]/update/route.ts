import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { sendEmail } from "@/lib/email";

const VALID_STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];

const STATUS_EMAIL_COPY: Record<string, { subject: string; body: (title: string, org: string, message?: string | null) => string }> = {
  INTERVIEW: {
    subject: "You've been moved to interview stage",
    body: (title, org) => `<p>Good news — <strong>${org}</strong> would like to move your application for <strong>${title}</strong> to the interview stage.</p><p>Check your dashboard for scheduling details once they're set.</p>`,
  },
  OFFER: {
    subject: "You have an offer!",
    body: (title, org) => `<p>Congratulations — <strong>${org}</strong> has extended you an offer for <strong>${title}</strong>.</p><p>Log in to your dashboard for next steps.</p>`,
  },
  REJECTED: {
    subject: "An update on your application",
    body: (title, org, message) => `<p>Thank you for applying to <strong>${title}</strong> at <strong>${org}</strong>. After careful consideration, they've decided not to move forward with your application at this time.</p>${message ? `<p><em>${message}</em></p>` : ""}<p>We know this isn't the news you were hoping for — please don't let it discourage you. There are many more opportunities waiting on NextLevel Hub.</p>`,
  },
};

// POST /api/recruiter/applications/[id]/update — { status?, recruiterNotes?, candidateMessage?, interviewScore? }
// Only the recruiter who actually posted the opportunity this application is
// for can manage it — checked via opportunity.submittedBy, not just "any recruiter."
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({ where: { id }, include: { opportunity: true, user: { select: { email: true } } } });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (application.opportunity.submittedBy !== session.user.id) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for your own postings." }, { status: 403 });
  }

  const { status, recruiterNotes, candidateMessage, interviewScore } = await request.json();
  const data: Record<string, unknown> = {};
  if (status !== undefined) {
    if (!VALID_STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
    data.status = status;
  }
  if (recruiterNotes !== undefined) data.recruiterNotes = recruiterNotes;
  if (candidateMessage !== undefined) data.candidateMessage = candidateMessage;
  if (interviewScore !== undefined) {
    const n = Number(interviewScore);
    if (Number.isNaN(n) || n < 1 || n > 10) return NextResponse.json({ error: "Score must be 1-10." }, { status: 400 });
    data.interviewScore = n;
  }

  const updated = await prisma.application.update({ where: { id }, data });

  // Notify the candidate on a real status transition — not on every save
  // (e.g. just editing recruiterNotes shouldn't email anyone).
  if (status && status !== application.status && STATUS_EMAIL_COPY[status]) {
    const copy = STATUS_EMAIL_COPY[status];
    sendEmail(
      application.user.email,
      copy.subject,
      copy.body(application.opportunity.title, application.opportunity.organization, candidateMessage ?? application.candidateMessage)
    ).catch(() => {});
  }

  return NextResponse.json(updated);
}
