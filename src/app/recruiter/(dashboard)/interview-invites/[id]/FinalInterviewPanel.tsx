"use client";

import { useState } from "react";
import { CalendarClock, CheckCircle2, Loader2, Plus, ShieldAlert, Video, X } from "lucide-react";
import { MAX_SLOTS, joinWindowFor } from "@/lib/final-interview-slots";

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
  /** The company's own Meet/Zoom/Teams link, null for the built-in room. */
  meetingUrl: string | null;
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
 * Quick-fill presets, because the common case is "the next few X evenings"
 * and typing six `datetime-local` values by hand — per candidate, for a
 * shortlist of seven — is the kind of chore that gets a feature abandoned.
 *
 * Three presets rather than one default: the first version suggested weekday
 * mornings only, which turned out to be wrong for the first real user, who
 * wanted Friday-to-Sunday evenings. There is no safe default here, so the
 * choice is offered instead of guessed.
 *
 * All of it is client-side on purpose — the browser already knows the
 * recruiter's timezone and which day it is there, so generating slots here
 * avoids server-side timezone maths entirely.
 */
const PRESETS = [
  { key: "WEEKDAY_DAY", label: "Weekday daytime", days: [1, 2, 3, 4, 5], hours: [10, 14] },
  { key: "WEEKDAY_EVE", label: "Weekday evenings", days: [1, 2, 3, 4, 5], hours: [17, 18.5, 20] },
  // Friday included with the weekend rather than the working week: a Friday
  // evening interview belongs to the same "outside office hours" offer as
  // Saturday and Sunday.
  { key: "WEEKEND_EVE", label: "Fri–Sun evenings", days: [5, 6, 0], hours: [17, 18.5, 20] },
] as const;

/**
 * Slots on the next matching days, starting tomorrow.
 *
 * Tomorrow rather than today because an interview offered for this evening is
 * one the candidate probably cannot take, and it wastes one of their choices.
 */
function suggestSlots(days: readonly number[], hours: readonly number[], limit = 6): string[] {
  const out: string[] = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() + 1);

  // Bounded rather than while(true): three weeks is far more than enough to
  // find six slots on any day-set, and an unsatisfiable set must not spin.
  for (let i = 0; i < 21 && out.length < limit; i++) {
    if (days.includes(cursor.getDay())) {
      for (const hour of hours) {
        if (out.length >= limit) break;
        const slot = new Date(cursor);
        slot.setHours(Math.floor(hour), (hour % 1) * 60, 0, 0);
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
  const [meetingUrl, setMeetingUrl] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [joining, setJoining] = useState(false);
  const [recordingOutcome, setRecordingOutcome] = useState(false);

  /**
   * What actually happened, recorded by hand.
   *
   * Not inferred from the clock on purpose: "they didn't turn up" and "nobody
   * got round to saying" are different facts, and only a person can tell them
   * apart. An unrecorded interview therefore stays unrecorded rather than
   * defaulting to a no-show, which would put a mark against a candidate on
   * the strength of the recruiter being busy.
   */
  async function recordOutcome(outcome: "COMPLETED" | "NO_SHOW") {
    setRecordingOutcome(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/recruiter/interview-invites/${inviteId}/final-interview/outcome`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ outcome }),
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error ?? "Couldn't record that.");
        return;
      }
      onChanged();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setRecordingOutcome(false);
    }
  }

  /**
   * Resolves the room server-side and goes there.
   *
   * The candidate's token is never sent to this browser — the route
   * authorises the recruiter by session and team, then hands back the same
   * room the candidate joins. Same tab rather than a popup: a blocked popup
   * looks exactly like a broken link, and this is a click that happens with
   * somebody already waiting.
   */
  async function join() {
    setJoining(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/recruiter/interview-invites/${inviteId}/final-interview/join`,
        { method: "POST" }
      );
      const body = await res.json();
      if (!res.ok) {
        setError(body?.error ?? "Couldn't open the video room.");
        return;
      }
      if (body.external) {
        // Their own Meet/Zoom/Teams room, so a new tab: the dashboard is where
        // the interviewer takes notes and records the outcome afterwards, and
        // navigating it away mid-interview means coming back and finding the
        // page again with the candidate still on the call.
        //
        // Falls back to navigating in place if the popup is blocked, because a
        // silently-swallowed Join is the one failure that costs an interview.
        const tab = window.open(body.url, "_blank", "noopener,noreferrer");
        if (!tab) window.location.href = body.url;
      } else {
        window.location.href = body.url;
      }
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setJoining(false);
    }
  }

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
          meetingUrl: meetingUrl.trim() || null,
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

  // --- Outcome recorded -------------------------------------------------
  //
  // Rendered as a settled fact with no controls. Re-litigating it would mean
  // offering "actually they did turn up", and the honest way to fix a
  // mis-click is a fresh offer, not editing history.
  if (finalInterview?.status === "COMPLETED" || finalInterview?.status === "NO_SHOW") {
    const attended = finalInterview.status === "COMPLETED";
    return (
      <Card>
        <div className="flex items-start gap-2.5">
          {attended ? (
            <CheckCircle2 size={16} className="text-sage shrink-0 mt-0.5" />
          ) : (
            <CalendarClock size={16} className="text-ink/40 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {attended ? "Final interview completed" : "Candidate didn't attend"}
            </p>
            {finalInterview.scheduledAt ? (
              <p className="text-xs text-ink/50 mt-0.5">
                Was booked for {formatWhen(finalInterview.scheduledAt)}
              </p>
            ) : null}
          </div>
        </div>
      </Card>
    );
  }

  if (finalInterview?.status === "SCHEDULED" && finalInterview.scheduledAt) {
    // Past the join window, so there is an outcome to ask about. Uses the
    // same window the server enforces, imported rather than re-guessed, so
    // the prompt cannot appear while the candidate can still join.
    const windowClosed = joinWindowFor(
      new Date(finalInterview.scheduledAt),
      finalInterview.durationMins
    ).tooLate;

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
            {/* Two genuinely different situations, and the copy has to say
                which one this is — the recruiter needs to know what the
                candidate is holding, not just how to join themselves. */}
            <p className="text-xs text-ink/45 mt-2 leading-relaxed">
              {finalInterview.meetingUrl
                ? "The candidate was emailed this link and a calendar invite, so they can join directly. Remember to admit them when they arrive."
                : "They were emailed a link that opens a Join button 10 minutes before the start. Use the button below to join the same room from here."}
            </p>

            {/* The company's own link is shown IN FULL rather than hidden
                behind a button that resolves to the same address. It is their
                meeting — they will want it in their own calendar, and a
                second interviewer needs to be able to be sent it. The
                built-in room gets a button instead, because reading that URL
                is what CREATES the room. */}
            {finalInterview.format === "VIDEO" && finalInterview.meetingUrl ? (
              <div className="mt-3">
                <a
                  href={finalInterview.meetingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-2.5 hover:bg-ink/90 flex items-center justify-center gap-2"
                >
                  <Video size={15} /> Join the interview
                </a>
                <p className="text-[11px] text-ink/40 mt-2 font-mono break-all select-all leading-relaxed">
                  {finalInterview.meetingUrl}
                </p>
              </div>
            ) : finalInterview.format === "VIDEO" ? (
              <button
                onClick={join}
                disabled={joining}
                className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-2.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2 mt-3"
              >
                {joining ? <Loader2 size={15} className="animate-spin" /> : <Video size={15} />}
                {joining ? "Opening the room..." : "Join the interview"}
              </button>
            ) : null}

            {/* Asked once the window has closed, not before — prompting
                during the interview would be absurd. Two buttons and no
                default: leaving it unanswered is a legitimate outcome and
                must not silently become "no show". */}
            {canAct && windowClosed ? (
              <div className="border-t border-line mt-3.5 pt-3.5">
                <p className="text-xs font-semibold text-ink mb-2">Did this interview happen?</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => recordOutcome("COMPLETED")}
                    disabled={recordingOutcome}
                    className="text-xs font-semibold border border-line-2 text-ink hover:border-ink/30 rounded-lg px-3 py-1.5 disabled:opacity-50"
                  >
                    Yes, we spoke
                  </button>
                  <button
                    onClick={() => recordOutcome("NO_SHOW")}
                    disabled={recordingOutcome}
                    className="text-xs font-semibold border border-line-2 text-ink/70 hover:border-ink/30 rounded-lg px-3 py-1.5 disabled:opacity-50"
                  >
                    They didn&apos;t attend
                  </button>
                </div>
                <p className="text-xs text-ink/40 mt-2 leading-relaxed">
                  Nothing is sent to the candidate either way.
                </p>
              </div>
            ) : null}

            {canAct && !windowClosed ? (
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
            {/* Spelled out because the obvious assumption is wrong and costs a
                real candidate a real wait: moving somebody to the Final
                interview stage sends only "we'll be in touch", with no times
                and no link. THIS button is what sends them something to act
                on, and it moves the stage itself. */}
            <p className="text-xs text-ink/45 mt-1.5 leading-relaxed">
              This is what sends them the times — changing their stage on its own doesn&apos;t.
            </p>
          </div>
          <button
            onClick={() => {
              setSlots(suggestSlots(PRESETS[0].days, PRESETS[0].hours));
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

      <p className="text-xs text-ink/50 mb-2.5 leading-relaxed">
        Times are in <strong className="text-ink/70">{localZone()}</strong> — your own timezone. The
        candidate sees them in theirs.
      </p>

      {/* Replaces whatever is in the list rather than appending: these are
          "give me a sensible set to edit", and appending would silently leave
          the previous preset's times in the offer. */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        {PRESETS.map((preset) => (
          <button
            key={preset.key}
            onClick={() => setSlots(suggestSlots(preset.days, preset.hours))}
            className="text-xs border border-line-2 text-ink/70 hover:text-ink hover:border-ink/30 rounded-lg px-2.5 py-1.5"
          >
            {preset.label}
          </button>
        ))}
      </div>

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

      {/* Bring your own room.
          One link covers every time you offer, because a Meet/Zoom/Teams room
          URL is reusable — which is what makes this work without connecting
          your Google account. Leave it empty and the candidate gets our
          built-in room instead. */}
      {format === "VIDEO" ? (
        <>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            Your meeting link (optional)
          </label>
          <input
            value={meetingUrl}
            onChange={(e) => setMeetingUrl(e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            className="w-full border border-line rounded-lg px-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 mb-1.5"
          />
          <p className="text-xs text-ink/45 mb-3 leading-relaxed">
            {meetingUrl.trim() ? (
              <>
                The candidate will join on your link instead of our built-in room.{" "}
                <strong className="text-ink/70">
                  You&apos;ll need to let them in when they arrive
                </strong>{" "}
                — most meeting apps hold guests in a waiting room. The same link is used whichever
                time they pick, and they only see it from 10 minutes before the interview.
              </>
            ) : (
              <>
                Paste a Google Meet, Zoom or Teams link to use your own room — one link works for
                all the times above. A free Google account is enough: at meet.google.com choose{" "}
                <em>Create a meeting for later</em> and copy the link. Leave this empty to use our
                built-in video room, which opens in the candidate&apos;s browser with nothing to
                install.
              </>
            )}
          </p>
        </>
      ) : null}

      {/* Only meaningful when there is no room to join — for a video call the
          link above or the built-in room covers it, and a second address here
          would compete with them. */}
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

      {/* The thing that bites when you offer the same times to a shortlist:
          each slot can only be taken once, across every candidate you offered
          it to. Said here rather than discovered when candidate four is told
          "somebody just took that time". */}
      <p className="text-xs text-ink/45 mb-4 leading-relaxed">
        Each time can only be booked by one person. If you&apos;re offering the same times to several
        candidates, give them at least as many times as there are candidates — whoever clicks first
        takes the slot, and the rest are asked to pick again.
      </p>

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
