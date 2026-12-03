"use client";

import { useState } from "react";
import { CalendarClock, CheckCircle2, Loader2, Plus, ShieldAlert, X } from "lucide-react";
import { MAX_SLOTS } from "@/lib/final-interview-slots";

/**
 * The recruiter's end: offer times, then see which one the candidate picked.
 *
 * **Times are entered and read in the recruiter's own browser timezone** via
 * `datetime-local`, and converted to UTC with `new Date(value).toISOString()`
 * on submit. That conversion is the browser's, using its own zone, which is
 * exactly what we want: a recruiter in Lagos typing 14:00 means 14:00 in
 * Lagos. The server stores UTC and the candidate's page renders it in THEIR
 * zone. Nobody does arithmetic in their head at any point, which is the whole
 * design goal — a bare local time passed between three zones is how somebody
 * misses their interview.
 *
 * The "this week" quick-fill is deliberately client-side for the same reason:
 * the browser already knows the recruiter's zone and its working week, so
 * generating slots here avoids server-side timezone maths entirely.
 */

type Slot = { id: string; startsAt: string; endsAt: string; status: string };

export type FinalInterview = {
  id: string;
  status: string;
  format: string;
  durationMins: number;
  scheduledAt: string | null;
  candidateTimeZone: string | null;
  interviewerName: string | null;
  locationNote: string | null;
  slots: Slot[];
};

/** `datetime-local` wants `YYYY-MM-DDTHH:mm` in LOCAL time, not an ISO UTC string. */
function toLocalInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

/**
 * Two slots a day on the next working days, starting tomorrow.
 *
 * Tomorrow rather than today because an interview offered for this afternoon
 * is one the candidate probably cannot take, and it wastes one of their
 * choices. Weekends are skipped — a company offering Saturday can still add
 * it by hand, but it should not be the default suggestion.
 */
function suggestThisWeek(): string[] {
  const out: string[] = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() + 1);

  while (out.length < 6) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) {
      for (const hour of [10, 14]) {
        if (out.length >= 6) break;
        const slot = new Date(cursor);
        slot.setHours(hour, 0, 0, 0);
        out.push(toLocalInputValue(slot));
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

function localZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "your local time";
  } catch {
    return "your local time";
  }
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function FinalInterviewPanel({
  inviteId,
  finalInterview,
  canAct,
  onChanged,
}: {
  inviteId: string;
  finalInterview: FinalInterview | null;
  canAct: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState<string[]>([]);
  const [durationMins, setDurationMins] = useState(45);
  const [format, setFormat] = useState("VIDEO");
  const [interviewerName, setInterviewerName] = useState("");
  const [locationNote, setLocationNote] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  async function offer() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/recruiter/interview-invites/${inviteId}/final-interview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The browser converts each local value to UTC using its own zone.
          slots: slots.filter(Boolean).map((v) => new Date(v).toISOString()),
          durationMins,
          format,
          interviewerName: interviewerName || null,
          locationNote: locationNote || null,
          notes: notes || null,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error ?? "Couldn't arrange that interview.");
        return;
      }
      setOpen(false);
      setSlots([]);
      onChanged();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!finalInterview) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/recruiter/interview-invites/${inviteId}/final-interview?fid=${finalInterview.id}`,
        { method: "DELETE" }
      );
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error ?? "Couldn't cancel that.");
        return;
      }
      onChanged();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setCancelling(false);
    }
  }

  // --- Booked ------------------------------------------------------------

  if (finalInterview?.status === "SCHEDULED" && finalInterview.scheduledAt) {
    return (
      <Card>
        <div className="flex items-start gap-2.5">
          <CheckCircle2 size={16} className="text-sage shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Final interview booked</p>
            <p className="text-base text-ink font-semibold mt-1">
              {formatWhen(finalInterview.scheduledAt)}
            </p>
            <p className="text-xs text-ink/50 mt-0.5">
              Shown in {localZone()} &middot; {finalInterview.durationMins} minutes
              {finalInterview.interviewerName ? ` · ${finalInterview.interviewerName}` : ""}
            </p>
            {/* The candidate's zone, so the recruiter can see the appointment
                as the candidate understood it — not only as the server
                stored it. */}
            {finalInterview.candidateTimeZone ? (
              <p className="text-xs text-ink/45 mt-1.5">
                The candidate chose this in{" "}
                <strong className="text-ink/65">{finalInterview.candidateTimeZone}</strong>.
              </p>
            ) : null}
            <p className="text-xs text-ink/45 mt-2 leading-relaxed">
              They were emailed a link that opens a Join button 10 minutes before the start. Join
              from that same link yourself, or ask them to share it — the room is created on first
              join.
            </p>
            {canAct ? (
              <button
                onClick={cancel}
                disabled={cancelling}
                className="text-xs text-ink/50 hover:text-coral underline mt-3 disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Cancel this interview"}
              </button>
            ) : null}
          </div>
        </div>
        {error && <Error message={error} />}
      </Card>
    );
  }

  // --- Offered, awaiting the candidate -----------------------------------

  if (finalInterview?.status === "AWAITING_CANDIDATE") {
    const live = finalInterview.slots.filter((s) => s.status === "OPEN");
    return (
      <Card>
        <div className="flex items-start gap-2.5">
          <CalendarClock size={16} className="text-gold-deep shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">Waiting for the candidate to pick</p>
            <p className="text-xs text-ink/50 mt-0.5">
              {live.length} {live.length === 1 ? "time" : "times"} offered &middot; shown in{" "}
              {localZone()}
            </p>
            <ul className="mt-2 space-y-1">
              {finalInterview.slots.map((slot) => (
                <li
                  key={slot.id}
                  className={`text-sm ${slot.status === "OPEN" ? "text-ink/75" : "text-ink/35 line-through"}`}
                >
                  {formatWhen(slot.startsAt)}
                </li>
              ))}
            </ul>
            {canAct ? (
              <button
                onClick={cancel}
                disabled={cancelling}
                className="text-xs text-ink/50 hover:text-coral underline mt-3 disabled:opacity-50"
              >
                {cancelling ? "Cancelling..." : "Cancel and offer different times"}
              </button>
            ) : null}
          </div>
        </div>
        {error && <Error message={error} />}
      </Card>
    );
  }

  if (!canAct) return null;

  // --- Nothing arranged yet ----------------------------------------------

  if (!open) {
    return (
      <Card>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">Final interview</p>
            <p className="text-xs text-ink/55 mt-0.5 leading-relaxed">
              Offer a few times and the candidate picks one. They get a link that works on the day
              — you don&apos;t have to arrange it over email.
            </p>
          </div>
          <button
            onClick={() => {
              setSlots(suggestThisWeek());
              setOpen(true);
            }}
            className="bg-ink text-white font-semibold text-xs px-3.5 py-2 rounded-lg shrink-0 hover:bg-ink/90"
          >
            Offer times
          </button>
        </div>
        {error && <Error message={error} />}
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-semibold text-ink">Offer interview times</p>
        <button onClick={() => setOpen(false)} className="text-ink/40 hover:text-ink">
          <X size={15} />
        </button>
      </div>

      <p className="text-xs text-ink/50 mb-3 leading-relaxed">
        Times are in <strong className="text-ink/70">{localZone()}</strong> — your own timezone. The
        candidate sees them in theirs.
      </p>

      <div className="space-y-2 mb-2">
        {slots.map((value, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="datetime-local"
              value={value}
              onChange={(e) =>
                setSlots((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))
              }
              className="flex-1 border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
            <button
              onClick={() => setSlots((prev) => prev.filter((_, j) => j !== i))}
              className="text-ink/35 hover:text-coral shrink-0"
              aria-label="Remove this time"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>

      {slots.length < MAX_SLOTS ? (
        <button
          onClick={() => setSlots((prev) => [...prev, ""])}
          className="inline-flex items-center gap-1.5 text-xs text-ink font-semibold hover:underline mb-4"
        >
          <Plus size={13} /> Add another time
        </button>
      ) : (
        <p className="text-xs text-ink/40 mb-4">
          {MAX_SLOTS} is the maximum — the candidate is choosing once, and a long list is harder
          than a short one.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">Length (minutes)</label>
          <input
            type="number"
            value={durationMins}
            onChange={(e) => setDurationMins(Number(e.target.value))}
            min={10}
            max={240}
            className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">Format</label>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          >
            <option value="VIDEO">Video call</option>
            <option value="PHONE">Phone call</option>
            <option value="IN_PERSON">In person</option>
          </select>
        </div>
      </div>

      <label className="block text-xs font-semibold text-ink mb-1.5">
        Who they&apos;ll meet (optional)
      </label>
      <input
        value={interviewerName}
        onChange={(e) => setInterviewerName(e.target.value)}
        placeholder="e.g. Sarah Chen, Head of Engineering"
        className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 mb-3"
      />

      {/* Only meaningful when there is no room to join — for a video call the
          platform provides the link, and a second one here would compete
          with it. */}
      {format !== "VIDEO" ? (
        <>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            {format === "PHONE" ? "Phone details" : "Address"}
          </label>
          <input
            value={locationNote}
            onChange={(e) => setLocationNote(e.target.value)}
            placeholder={
              format === "PHONE" ? "We'll call you on the number you gave us" : "Office address"
            }
            className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 mb-3"
          />
        </>
      ) : null}

      <label className="block text-xs font-semibold text-ink mb-1.5">
        Anything they should know (optional)
      </label>
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={2}
        placeholder="What to expect, who else will be there, anything to prepare."
        className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 mb-4 resize-none"
      />

      {error && <Error message={error} />}

      <button
        onClick={offer}
        disabled={busy || slots.filter(Boolean).length === 0}
        className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : null}
        {busy ? "Sending..." : "Send these times to the candidate"}
      </button>
      <p className="text-center text-xs text-ink/40 mt-2.5">
        This emails the candidate and moves them to the Final interview stage.
      </p>
    </Card>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="bg-white border border-line rounded-2xl p-5 mb-5">{children}</div>;
}

function Error({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3 py-2.5 text-xs mt-3 leading-relaxed"
    >
      <ShieldAlert size={13} className="shrink-0 mt-0.5" />
      {message}
    </div>
  );
}
