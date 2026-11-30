"use client";
import { useState, useEffect } from "react";
import Image from "next/image";
import { Building2, CheckCircle2, ShieldAlert } from "lucide-react";
import VoiceInterviewPanel from "@/components/interview/VoiceInterviewPanel";
import InterviewDeviceCheck from "@/components/interview/InterviewDeviceCheck";
import ReportIssueButton from "@/components/interview/ReportIssueButton";
import { readApiJson } from "@/lib/api-response";

type Turn = { turnIndex: number; questionText: string; answerText: string | null };
type Session = {
  id: string;
  status: string;
  turns: Turn[];
  invite: { roleTitle: string; companyName: string } | null;
};

export default function LiveInterviewClient({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  // Local, not a redirect to a report page: a company-referred candidate is
  // never shown their own score. The report is the hiring company's — it
  // contains a role-fit judgement and integrity flags, and handing a
  // candidate "you scored 61/100, here are your weaknesses" for a live job
  // application they haven't heard back on yet would be both unkind and
  // misleading about who decides.
  const [finished, setFinished] = useState(false);
  // NOTE: both conversational paths are deliberately NOT wired in right now.
  //
  //  - Gemini Live: ephemeral tokens mint fine on this project (HTTP 200) but
  //    are rejected at the websocket with 1008 "Permission denied on the
  //    service" — reproduced on v1beta and v1alpha, with both token formats.
  //    The raw API key works, which proves the model and tier are fine, but
  //    shipping that key to the browser would hand every candidate our Gemini
  //    credentials, and a relay can't outlive a 300s Vercel function.
  //  - SpeechInterviewRoom (browser SpeechRecognition): written and committed
  //    but never run on a real device.
  //
  // Real candidates are interviewing, so this serves the turn-based panel,
  // which is the only path proven to work end to end. Re-wire a
  // conversational room only after it has been tested on a real device.
  // Nobody starts a recorded interview straight off a page load. The device
  // check runs first so a muted mic or a dark room is found BEFORE the one
  // recorded attempt, not during it — and it supplies the user gesture
  // browsers want before granting camera access.
  const [setupConfirmed, setSetupConfirmed] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    fetch(`/api/interviews/${sessionId}`)
      .then(async (res) => {
        const data = await readApiJson<Session & { error?: string }>(res);
        if (!res.ok) throw new Error(data.error || "Interview not found.");
        return data as Session;
      })
      .then((data) => {
        if (data.status === "COMPLETED") {
          setFinished(true);
          setSession(data);
          return;
        }
        setSession(data);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Something went wrong."));
  }, [sessionId]);

  const companyName = session?.invite?.companyName ?? "the company";

  return (
    <main className="min-h-screen bg-paper px-4 py-10">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-2.5 mb-8">
          <Image src="/logo.png" alt="NextLevel Hub" width={26} height={26} className="rounded-lg" />
          <span className="font-display font-bold text-ink">NextLevel Hub</span>
        </div>

        {error && (
          <div className="bg-white border border-coral/30 rounded-2xl p-7">
            <div className="flex items-start gap-3">
              <ShieldAlert size={18} className="text-coral shrink-0 mt-0.5" />
              <p className="text-sm text-ink/75 leading-relaxed">{error}</p>
            </div>
          </div>
        )}

        {!session && !error && <p className="text-sm text-ink/40">Loading your interview...</p>}

        {finished && (
          <div className="bg-white border border-line rounded-2xl p-7 text-center">
            <CheckCircle2 size={24} className="text-sage mx-auto mb-3" />
            <h1 className="font-display text-2xl text-ink font-semibold mb-2">Interview complete — thank you</h1>
            <p className="text-sm text-ink/70 leading-relaxed">
              Your responses have been submitted to {companyName} for review. They will contact you directly regarding
              next steps. You may now close this page.
            </p>
            {/* Offered here too, not only mid-interview. The single most
                useful report is "the last question never played and I had to
                guess", and a candidate only has the presence of mind to send
                that once they've finished — so this is the moment it arrives,
                not an afterthought. */}
            <div className="mt-5 pt-4 border-t border-line flex justify-center">
              <ReportIssueButton sessionId={sessionId} />
            </div>
          </div>
        )}

        {session && !finished && (
          <>
            {session.invite && (
              <div className="flex items-start gap-3 bg-gold/10 border border-gold/25 rounded-xl px-4 py-3.5 mb-6">
                <Building2 size={16} className="text-gold-deep shrink-0 mt-0.5" />
                <p className="text-sm text-ink/80">
                  Interview for <strong className="text-ink">{session.invite.roleTitle}</strong> at{" "}
                  <strong className="text-ink">{session.invite.companyName}</strong>. Your camera is on and each
                  response is recorded for their review.
                </p>
              </div>
            )}

            <h2 className="font-display text-2xl text-ink font-semibold mb-1">Interview in progress</h2>
            <p className="text-ink/65 text-sm mb-6">
              Please speak naturally — this is a conversation rather than a form. Take a moment to consider each
              question before responding.
            </p>

            {(() => {
              // Resume from the first turn with no answer yet — this
              // null-ness is the authoritative "where did I leave off"
              // signal (see InterviewTurn.answerText in schema.prisma).
              const currentTurn =
                session.turns.find((t) => t.answerText === null) ?? session.turns[session.turns.length - 1];

              if (!setupConfirmed) {
                return (
                  <InterviewDeviceCheck
                    roleTitle={session.invite?.roleTitle}
                    companyName={session.invite?.companyName}
                    onReady={(stream) => {
                      setCameraStream(stream);
                      setSetupConfirmed(true);
                    }}
                  />
                );
              }

              if (!currentTurn) {
                return (
                  <p className="text-sm text-ink/50">
                    This interview has no questions yet — please re-open your invite link.
                  </p>
                );
              }

              return (
                <VoiceInterviewPanel
                  key={currentTurn.turnIndex}
                  sessionId={session.id}
                  initialTurnIndex={currentTurn.turnIndex}
                  initialQuestion={currentTurn.questionText}
                  recordVideo
                  initialStream={cameraStream}
                  onCompleted={() => setFinished(true)}
                />
              );
            })()}
          </>
        )}
      </div>
    </main>
  );
}
