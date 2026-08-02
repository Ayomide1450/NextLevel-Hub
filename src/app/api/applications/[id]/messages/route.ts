import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { notifyNewApplicationMessage } from "@/lib/application-notify";

// Confirms the current session is either the candidate who owns this
// application, or the recruiter who posted the opportunity it's for —
// nobody else can read or post into this thread.
async function resolveAccess(applicationId: string) {
  const userId = await getVerifiedUserId();
  if (!userId) return null;

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { opportunity: { select: { submittedBy: true, title: true } }, user: { select: { name: true } } },
  });
  if (!application) return null;

  if (application.userId === userId) {
    return { role: "CANDIDATE" as const, senderName: application.user.name || "Candidate", application };
  }
  if (application.opportunity.submittedBy === userId) {
    const recruiter = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    return { role: "RECRUITER" as const, senderName: recruiter?.name || "Recruiter", application };
  }
  return null;
}

// GET /api/applications/[id]/messages
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await resolveAccess(id);
  if (!access) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const messages = await prisma.applicationMessage.findMany({ where: { applicationId: id }, orderBy: { createdAt: "asc" } });
  return NextResponse.json({ messages });
}

// POST /api/applications/[id]/messages — { content }
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await resolveAccess(id);
  if (!access) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { content } = await request.json();
  if (!content?.trim()) return NextResponse.json({ error: "Message can't be empty." }, { status: 400 });

  const message = await prisma.applicationMessage.create({
    data: { applicationId: id, senderType: access.role, senderName: access.senderName, content: content.trim() },
  });

  const recipientUserId = access.role === "CANDIDATE" ? access.application.opportunity.submittedBy : access.application.userId;
  if (recipientUserId) {
    notifyNewApplicationMessage(recipientUserId, access.senderName, access.application.opportunity.title, id, access.role);
  }

  return NextResponse.json({ message }, { status: 201 });
}
