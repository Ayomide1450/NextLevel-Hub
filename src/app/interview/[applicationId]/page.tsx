import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import InterviewRoom from "./InterviewRoom";

export default async function InterviewRoomPage({ params }: { params: Promise<{ applicationId: string }> }) {
  const { applicationId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=/interview/${applicationId}`);

  const application = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { opportunity: true, user: { select: { name: true } } },
  });

  if (!application || !application.interviewRoomName) notFound();

  // Only the candidate themselves, or the recruiter who posted this specific
  // opportunity, may join — not just "any recruiter" or "any logged-in user."
  const isCandidate = application.userId === session.user.id;
  const isOwningRecruiter = application.opportunity.submittedBy === session.user.id;
  if (!isCandidate && !isOwningRecruiter) redirect("/app/dashboard");

  const displayName = encodeURIComponent(session.user.name || session.user.email || "Guest");
  // interviewRoomName stores the full Daily.co room URL (see
  // schedule-interview route) — Daily's hosted "Prebuilt" UI works as a
  // plain iframe embed at that URL, no client-side SDK required.
  const roomUrl = `${application.interviewRoomName}?userName=${displayName}`;

  return (
    <InterviewRoom
      roomUrl={roomUrl}
      title={application.opportunity.title}
      subtitle={`Interview — Round ${application.interviewRound} · ${application.opportunity.organization}`}
    />
  );
}
