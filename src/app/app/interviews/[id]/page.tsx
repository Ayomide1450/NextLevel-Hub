"use client";
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { Briefcase } from "lucide-react";
import VoiceInterviewPanel from "@/components/interview/VoiceInterviewPanel";

type Turn = { turnIndex: number; questionText: string; answerText: string | null };
type Session = {
  id: string;
  status: string;
  turns: Turn[];
  applicationId: string | null;
  application: { opportunity: { title: string; organization: string } } | null;
};

export default function LiveInterviewPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/interviews/${params.id}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Interview not found.");
        return data as Session;
      })
      .then((data) => {
        if (data.status === "COMPLETED") {
          router.replace(`/app/interviews/${params.id}/report`);
          return;
        }
        setSession(data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Something went wrong."));
  }, [params.id, router]);

  if (error) {
    return <div className="text-coral text-sm bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 max-w-2xl">{error}</div>;
  }

  if (!session) {
    return <p className="text-sm text-ink/40">Loading your interview...</p>;
  }

  // Resume from the first turn that hasn't been answered yet — this null-
  // ness is the authoritative "where did I leave off" signal (see
  // InterviewTurn.answerText in schema.prisma).
  const currentTurn = session.turns.find((t) => t.answerText === null) ?? session.turns[session.turns.length - 1];

  return (
    <div className="max-w-2xl">
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">Voice interview in progress</h2>
      <p className="text-ink/65 text-sm mb-6">Speak naturally — this is a real conversation, not a form.</p>

      {session.application && (
        <div className="flex items-start gap-3 bg-gold/10 border border-gold/25 rounded-xl px-4 py-3.5 mb-6">
          <Briefcase size={16} className="text-gold-deep flex-shrink-0 mt-0.5" />
          <p className="text-sm text-ink/80">
            This is a real screening interview <strong className="text-ink">{session.application.opportunity.organization}</strong> requested
            for your <strong className="text-ink">&quot;{session.application.opportunity.title}&quot;</strong> application — not practice.
            Your camera and microphone are recorded so they can review the interview, and your answers and report will be shared with them.
          </p>
        </div>
      )}

      <VoiceInterviewPanel
        key={currentTurn.turnIndex}
        sessionId={session.id}
        initialTurnIndex={currentTurn.turnIndex}
        initialQuestion={currentTurn.questionText}
        recordVideo={Boolean(session.application)}
        onCompleted={() => router.push(`/app/interviews/${session.id}/report`)}
      />
    </div>
  );
}
