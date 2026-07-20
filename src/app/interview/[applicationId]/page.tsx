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
  // interviewRoomName now stores the full Daily.co room URL (see
  // schedule-interview route) — Daily's hosted "Prebuilt" UI works as a
  // plain iframe embed at that URL, no client-side SDK required.
  const roomUrl = `${application.interviewRoomName}?userName=${displayName}`;

  return (
    <div className="min-h-screen bg-ink flex flex-col">
      <div className="px-4 sm:px-6 py-3 sm:py-4 flex justify-between items-center text-white">
        <div className="min-w-0">
          <h1 className="font-display text-base sm:text-lg font-semibold truncate">{application.opportunity.title}</h1>
          <p className="text-white/50 text-xs">
            Interview — Round {application.interviewRound} · {application.opportunity.organization}
          </p>
        </div>
      </div>
      <iframe
        src={roomUrl}
        allow="camera; microphone; fullscreen; display-capture; autoplay"
        className="flex-1 w-full border-0"
      />
      <div className="px-4 sm:px-6 py-2.5 text-center bg-ink border-t border-white/10">
        <p className="text-white/40 text-xs">
          Trouble joining? <a href="/contact" className="text-white/70 underline">Contact support</a>
        </p>
      </div>
    </div>
  );
}
