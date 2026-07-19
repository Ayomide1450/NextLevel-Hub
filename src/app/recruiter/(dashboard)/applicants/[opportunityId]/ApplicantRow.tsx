"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ApplicationMessageThread from "@/components/ui/ApplicationMessageThread";

const STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];

export default function ApplicantRow({
  id, name, email, status, recruiterNotes, interviewRound, interviewScheduledAt, interviewScore, screeningAnswers,
}: {
  id: string; name: string; email: string; status: string; recruiterNotes: string | null;
  interviewRound: number; interviewScheduledAt: string | null; interviewScore: number | null;
  screeningAnswers?: { question: string; answer: string }[];
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState(recruiterNotes || "");
  const [score, setScore] = useState(interviewScore?.toString() || "");
  const [scheduleDate, setScheduleDate] = useState("");
  const [showSchedule, setShowSchedule] = useState(false);
  const [showAnswers, setShowAnswers] = useState(false);
  const [showMessages, setShowMessages] = useState(false);

  async function updateApplication(body: Record<string, unknown>) {
    setLoading(true);
    await fetch(`/api/recruiter/applications/${id}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setLoading(false);
    router.refresh();
  }

  async function handleSchedule() {
    if (!scheduleDate) return;
    setLoading(true);
    await fetch(`/api/recruiter/applications/${id}/schedule-interview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scheduledAt: scheduleDate }),
    });
    setLoading(false);
    setShowSchedule(false);
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex justify-between items-start mb-3">
        <div>
          <h3 className="font-semibold text-ink text-sm">{name}</h3>
          <p className="text-xs text-ink/50">{email}</p>
          {screeningAnswers && screeningAnswers.length > 0 && (
            <button
              onClick={() => setShowAnswers((v) => !v)}
              className="text-[11px] font-semibold text-teal mt-1.5 flex items-center gap-1"
            >
              {showAnswers ? "Hide" : "View"} screening answers ({screeningAnswers.length})
            </button>
          )}
          <button
            onClick={() => setShowMessages((v) => !v)}
            className="text-[11px] font-semibold text-ink/50 hover:text-ink mt-1.5 ml-3 inline-flex items-center gap-1"
          >
            {showMessages ? "Hide" : "Message candidate"}
          </button>
        </div>
        <select
          value={status}
          onChange={(e) => updateApplication({ status: e.target.value })}
          disabled={loading}
          className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        >
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {showAnswers && screeningAnswers && screeningAnswers.length > 0 && (
        <div className="bg-teal/5 border border-teal/20 rounded-xl p-4 mb-3 space-y-3">
          {screeningAnswers.map((qa, i) => (
            <div key={i}>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-0.5">{qa.question}</p>
              <p className="text-sm text-ink">{qa.answer}</p>
            </div>
          ))}
        </div>
      )}

      {showMessages && (
        <div className="mb-3">
          <ApplicationMessageThread applicationId={id} myRole="RECRUITER" />
        </div>
      )}

      {interviewRound > 0 && (
        <div className="bg-muted rounded-lg p-3 mb-3 text-xs text-ink/70">
          Round {interviewRound}{interviewScheduledAt && ` — ${new Date(interviewScheduledAt).toLocaleString()}`}
          {" · "}
          <Link href={`/interview/${id}`} className="text-teal font-semibold">Join interview room</Link>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center mb-3">
        {!showSchedule ? (
          <button onClick={() => setShowSchedule(true)} className="text-xs font-semibold text-teal">
            Schedule {interviewRound > 0 ? "next round" : "interview"}
          </button>
        ) : (
          <>
            <input
              type="datetime-local"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="border border-line-2 rounded-lg px-2 py-1.5 text-xs"
            />
            <button onClick={handleSchedule} disabled={loading || !scheduleDate} className="bg-ink text-white text-xs font-semibold px-3 py-1.5 rounded-lg disabled:opacity-60">
              Confirm
            </button>
            <button onClick={() => setShowSchedule(false)} className="text-xs text-ink/50">Cancel</button>
          </>
        )}
      </div>

      <div className="grid sm:grid-cols-[1fr_100px] gap-2">
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => updateApplication({ recruiterNotes: notes })}
          placeholder="Your notes on this candidate"
          className="border border-line-2 rounded-lg px-3 py-2 text-xs"
        />
        <input
          type="number"
          min={1}
          max={10}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          onBlur={() => score && updateApplication({ interviewScore: score })}
          placeholder="Score /10"
          className="border border-line-2 rounded-lg px-3 py-2 text-xs"
        />
      </div>
    </div>
  );
}
