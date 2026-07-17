import { redirect, notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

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
  // Public Jitsi server — no API key or account needed, the room is created
  // the moment the first person joins it. Room names are random (see
  // schedule-interview route), so this isn't guessable by anyone else.
  const jitsiUrl = `https://meet.jit.si/${application.interviewRoomName}#userInfo.displayName=%22${displayName}%22`;

  return (
    <div className="min-h-screen bg-ink flex flex-col">
      <div className="px-6 py-4 flex justify-between items-center text-white">
        <div>
          <h1 className="font-display text-lg font-semibold">{application.opportunity.title}</h1>
          <p className="text-white/50 text-xs">
            Interview — Round {application.interviewRound} · {application.opportunity.organization}
          </p>
        </div>
      </div>
      <iframe
        src={jitsiUrl}
        allow="camera; microphone; fullscreen; display-capture; autoplay"
        className="flex-1 w-full border-0"
      />
    </div>
  );
}
