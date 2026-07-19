"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ApplicationMessageThread from "@/components/ui/ApplicationMessageThread";

const STATUSES = ["INTERESTED", "PREPARING", "APPLIED", "ASSESSMENT", "INTERVIEW", "OFFER", "REJECTED", "ACCEPTED"];
const NOTIFIABLE = ["INTERVIEW", "OFFER", "REJECTED"];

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
  const [scheduleDate, setScheduleDate] = useState("");
  const [showSchedule, setShowSchedule] = useState(false);
  const [showAnswers, setShowAnswers] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [pendingStatus, setPendingStatus] = useState("");
  const [messageDraft, setMessageDraft] = useState("");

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
          onChange={(e) => {
            if (NOTIFIABLE.includes(e.target.value) && e.target.value !== status) {
              setPendingStatus(e.target.value);
            } else {
              updateApplication({ status: e.target.value });
            }
          }}
          disabled={loading}
          className="border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        >
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {pendingStatus && (
        <div className="bg-gold/5 border border-gold/20 rounded-xl p-4 mb-3">
          <p className="text-xs font-semibold text-ink mb-2">
            Moving to <span className="text-gold-deep">{pendingStatus}</span> — add a message for the candidate (they&apos;ll get this by email):
          </p>
          <textarea
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            placeholder={pendingStatus === "REJECTED" ? "Optional — a considerate note goes a long way" : "Optional — e.g. interview details or next steps"}
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs bg-white min-h-[60px] mb-2"
          />
          <div className="flex gap-2">
            <button
              onClick={() => {
                updateApplication({ status: pendingStatus, candidateMessage: messageDraft });
                setPendingStatus("");
                setMessageDraft("");
              }}
              disabled={loading}
              className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
            >
              Confirm and notify
            </button>
            <button onClick={() => { setPendingStatus(""); setMessageDraft(""); }} className="text-xs text-ink/50">Cancel</button>
          </div>
        </div>
      )}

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

      <input
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => updateApplication({ recruiterNotes: notes })}
        placeholder="Your notes on this candidate"
        className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs"
      />
    </div>
  );
}
