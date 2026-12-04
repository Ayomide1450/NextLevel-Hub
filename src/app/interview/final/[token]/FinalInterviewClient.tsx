"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MapPin,
  Phone,
  ShieldAlert,
  Video,
} from "lucide-react";
import { hasWaitingRoom } from "@/lib/meeting-link";

/**
 * The candidate's end of the final interview: choose a time, then come back
 * to the same URL on the day and join.
 *
 * Two things are load-bearing here.
 *
 * **Every time is rendered in the browser's own timezone**, via
 * `toLocaleString` with no explicit zone, and the zone is named on screen.
 * The server stores UTC and the email quotes UTC, because the sender's zone,
 * the server's zone and the reader's zone are three different things and only
 * the reader's matters. This page is the authoritative rendering, which is
 * why the email tells them to choose from here rather than converting it
 * themselves.
 *
 * **The booked state polls — but only for the BUILT-IN room.** That room does
 * not exist until somebody asks for it, so its Join button appears 10 minutes
 * before the interview; a candidate who opened the page early would otherwise
 * sit looking at a countdown that never turns into a button, then reload in a
 * panic at the start time. The server owns the window (`join.open`), so the
 * page just re-asks.
 *
 * A company's own Meet/Zoom/Teams link has no window and nothing to poll for:
 * it is live the moment they book, and shown in full so they can save it or
 * put it in their calendar.
 */

type Slot = {
  id: string;
  startsAt: string;
  endsAt: string;
  bookable: boolean;
  booked: boolean;
};

type Interview = {
  id: string;
  companyName: string;
  roleTitle: string;
  candidateName: string;
  format: string;
  durationMins: number;
  interviewerName: string | null;
  locationNote: string | null;
  notes: string | null;
  status: string;
  scheduledAt: string | null;
  slots: Slot[];
  lapsed: boolean;
  join: { open: boolean; tooEarly: boolean; tooLate: boolean; opensAt: string; closesAt: string } | null;
  /** The company's own meeting link. Sent from the moment they book. */
  joinUrl: string | null;
  /** "Google Meet", "Zoom", … or null for the built-in room. Always sent. */
  meetingProvider: string | null;
};

/** How often the booked page re-asks whether the join window has opened. */
const POLL_MS = 30_000;

function localZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "your local time";
  } catch {
    return "your local time";
  }
}

function formatSlot(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function FinalInterviewClient({ token }: { token: string }) {
  const [interview, setInterview] = useState<Interview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /**
   * Best-effort. The address is rendered as selectable text regardless, so a
   * browser that refuses clipboard access (or an insecure context) degrades
   * to "select it yourself" rather than to a dead button.
   */
  async function copyJoinLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/final-interview/${token}`);
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data?.error ?? "This interview link isn't valid any more.");
        return;
      }
      setInterview(data.interview);
    } catch {
      setLoadError("We couldn't load your interview. Check your connection and reload.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Only while booked and not yet joinable — there is nothing to wait for in
  // any other state, and polling a settled page is pure load.
  const awaitingWindow =
    interview?.status === "SCHEDULED" &&
    interview.join?.tooEarly === true &&
    // Nothing to wait for when we already hold the company's own link.
    !interview.joinUrl;
  useEffect(() => {
    if (!awaitingWindow) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [awaitingWindow, load]);

  async function book() {
    if (!selected) return;
    setBooking(true);
    setBookError(null);
    try {
      const res = await fetch(`/api/final-interview/${token}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slotId: selected,
          // Captured so the company can render the appointment as the
          // candidate understood it, rather than as the server did.
          timeZone: localZone(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBookError(data?.error ?? "That time couldn't be booked.");
        // Somebody else took it, or it passed while the page was open — the
        // list has to be refreshed or they'll click the same dead slot again.
        void load();
        return;
      }
      setInterview(data.interview);
    } catch {
      setBookError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBooking(false);
    }
  }

  async function join() {
    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/final-interview/${token}/join`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setJoinError(data?.error ?? "You can't join yet.");
        void load();
        return;
      }
      // Same tab, not a popup: a blocked popup looks exactly like a broken
      // link, and this is the one click that must not fail silently.
      window.location.href = data.url;
    } catch {
      setJoinError("We couldn't open the video room. Try again in a moment.");
    } finally {
      setJoining(false);
    }
  }

  if (loading) {
    return (
      <Shell>
        <p className="text-sm text-ink/45 flex items-center justify-center gap-2 py-8">
          <Loader2 size={15} className="animate-spin" /> Loading your interview...
        </p>
      </Shell>
    );
  }

  if (loadError || !interview) {
    return (
      <Shell>
        <div className="text-center">
          <ShieldAlert size={22} className="text-ink/40 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            This link isn&apos;t valid
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            {loadError ?? "Please reply to the email you received and the hiring team can help."}
          </p>
        </div>
      </Shell>
    );
  }

  const FormatIcon =
    interview.format === "PHONE" ? Phone : interview.format === "IN_PERSON" ? MapPin : Video;

  // --- Booked ------------------------------------------------------------

  if (interview.status === "SCHEDULED" && interview.scheduledAt) {
    const isVideo = interview.format === "VIDEO";
    return (
      <Shell>
        <p className="text-xs font-semibold tracking-wide uppercase text-ink/40 mb-2">
          {interview.companyName}
        </p>
        <h1 className="font-display text-2xl text-ink font-semibold mb-1">
          Your interview is confirmed
        </h1>
        <p className="text-sm text-ink/60 mb-5">
          For the <strong className="text-ink">{interview.roleTitle}</strong> role
        </p>

        <div className="bg-sage/10 border border-sage/30 rounded-xl p-4 mb-5">
          <div className="flex items-start gap-2.5">
            <CalendarCheck size={16} className="text-ink/60 shrink-0 mt-0.5" />
            <div>
              <p className="text-base text-ink font-semibold">
                {formatSlot(interview.scheduledAt)}
              </p>
              <p className="text-xs text-ink/50 mt-0.5">
                Shown in {localZone()} &middot; about {interview.durationMins} minutes
              </p>
            </div>
          </div>
        </div>

        <dl className="text-sm space-y-2 mb-5">
          <div className="flex items-start gap-2.5">
            <FormatIcon size={15} className="text-ink/40 shrink-0 mt-0.5" />
            <dd className="text-ink/75">
              {interview.format === "PHONE"
                ? "A phone call"
                : interview.format === "IN_PERSON"
                  ? "An in-person meeting"
                  : interview.meetingProvider
                    ? /* Named rather than "in your browser": the promise that
                         nothing needs installing is ours to make about our own
                         room, and not ours to make about theirs. */
                      `A video call on ${interview.meetingProvider}`
                    : "A video call in your browser — nothing to install"}
              {interview.interviewerName ? ` with ${interview.interviewerName}` : ""}
            </dd>
          </div>
          {interview.locationNote ? (
            <div className="flex items-start gap-2.5">
              <MapPin size={15} className="text-ink/40 shrink-0 mt-0.5" />
              <dd className="text-ink/75 whitespace-pre-wrap">{interview.locationNote}</dd>
            </div>
          ) : null}
        </dl>

        {interview.notes ? (
          <div className="bg-paper border border-line rounded-xl p-4 mb-5">
            <p className="text-sm text-ink/75 leading-relaxed whitespace-pre-wrap">
              {interview.notes}
            </p>
          </div>
        ) : null}

        {joinError && (
          <div
            role="alert"
            className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3 py-2.5 text-sm mb-4"
          >
            <ShieldAlert size={14} className="shrink-0 mt-0.5" />
            {joinError}
          </div>
        )}

        {/* A company link is live from the moment they book — no window. The
            countdown below is only for the built-in room, which does not
            exist until someone asks for it. */}
        {isVideo && interview.joinUrl ? (
          /* The company's own Meet/Zoom/Teams room.
             A plain anchor rather than the POST button: there is nothing to
             provision, and a link the browser handles natively is one fewer
             thing between the candidate and their interview.
             New tab on purpose — this page is their only record of the time
             and the only place the link can be read again, so it must survive
             the click.
             The address is printed underneath as well, because the single
             click that matters most in this product is also the one most
             likely to be blocked: a locked-down work laptop, a redirect
             stripped by a browser extension, or someone on a phone who needs
             to paste it into the Meet app rather than open it in Safari. Until
             now a failure there left them with nothing at all to try. */
          <>
            <a
              href={interview.joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 flex items-center justify-center gap-2"
            >
              <Video size={16} />
              Join on {interview.meetingProvider ?? "video"}
            </a>
            <div className="mt-3 border border-line-2 rounded-xl p-3.5">
              <p className="text-xs text-ink/55 mb-1.5">
                Your meeting link — save it, or add it to your calendar:
              </p>
              <p className="text-xs text-ink font-mono break-all select-all leading-relaxed">
                {interview.joinUrl}
              </p>
              <button
                onClick={() => void copyJoinLink(interview.joinUrl!)}
                className="mt-2 inline-flex items-center gap-1.5 text-xs text-ink font-semibold hover:underline"
              >
                {copied ? <CheckCircle2 size={13} /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <p className="text-xs text-ink/45 leading-relaxed mt-3 text-center">
              {hasWaitingRoom(interview.joinUrl)
                ? `Join at your scheduled time. You may be asked to wait a moment before being let in — that's normal, stay on the call and ${interview.interviewerName ?? "the interviewer"} will admit you.`
                : "Join at your scheduled time."}
            </p>
          </>
        ) : isVideo && interview.join?.open ? (
          <button
            onClick={join}
            disabled={joining}
            className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {joining ? <Loader2 size={16} className="animate-spin" /> : <Video size={16} />}
            {joining ? "Opening the room..." : "Join the interview"}
          </button>
        ) : isVideo && interview.join?.tooEarly ? (
          <div className="border border-line-2 rounded-xl p-4 text-center">
            <Clock size={18} className="text-ink/40 mx-auto mb-2" />
            <p className="text-sm text-ink/70 leading-relaxed">
              The <strong className="text-ink">Join</strong> button appears 10 minutes before your
              interview starts. Keep this page open, or come back to this link on the day — it
              doesn&apos;t expire.
            </p>
          </div>
        ) : isVideo && interview.join?.tooLate ? (
          <div className="border border-line-2 rounded-xl p-4 text-center">
            <CheckCircle2 size={18} className="text-ink/40 mx-auto mb-2" />
            <p className="text-sm text-ink/70 leading-relaxed">
              This interview has finished. Thank you for your time — {interview.companyName} will be
              in touch about next steps.
            </p>
          </div>
        ) : null}

        <p className="text-xs text-ink/45 leading-relaxed mt-4 text-center">
          Need to rearrange? Reply to the confirmation email as early as you can.
        </p>
      </Shell>
    );
  }

  // --- Every offered time has passed -------------------------------------

  if (interview.lapsed) {
    return (
      <Shell>
        <div className="text-center">
          <Clock size={22} className="text-ink/40 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            These times have passed
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            The times {interview.companyName} offered for your{" "}
            <strong className="text-ink">{interview.roleTitle}</strong> interview have all gone by.
            Reply to the email you received and they&apos;ll send some fresh ones — this happens, and
            it doesn&apos;t count against you.
          </p>
        </div>
      </Shell>
    );
  }

  // --- Choosing ----------------------------------------------------------

  const bookable = interview.slots.filter((s) => s.bookable);
  const passed = interview.slots.filter((s) => !s.bookable);

  return (
    <Shell>
      <p className="text-xs font-semibold tracking-wide uppercase text-ink/40 mb-2">
        {interview.companyName}
      </p>
      <h1 className="font-display text-2xl text-ink font-semibold mb-1">Pick a time</h1>
      <p className="text-sm text-ink/60 mb-5">
        For your <strong className="text-ink">{interview.roleTitle}</strong> interview
      </p>

      <div className="bg-paper border border-line rounded-xl p-4 mb-5">
        <div className="flex items-start gap-2.5 text-sm text-ink/75">
          <FormatIcon size={15} className="text-ink/40 shrink-0 mt-0.5" />
          <span>
            {interview.format === "PHONE"
              ? "A phone call"
              : interview.format === "IN_PERSON"
                ? "An in-person meeting"
                : interview.meetingProvider
                  ? `A video call on ${interview.meetingProvider}`
                  : "A video call in your browser — nothing to install"}
            {interview.interviewerName ? ` with ${interview.interviewerName}` : ""}, about{" "}
            {interview.durationMins} minutes.
          </span>
        </div>
      </div>

      {interview.notes ? (
        <div className="border border-line rounded-xl p-4 mb-5">
          <p className="text-sm text-ink/75 leading-relaxed whitespace-pre-wrap">
            {interview.notes}
          </p>
        </div>
      ) : null}

      <p className="text-xs text-ink/45 mb-2">
        All times shown in <strong className="text-ink/65">{localZone()}</strong> — your own
        timezone.
      </p>

      <div className="border border-line rounded-xl divide-y divide-line mb-4 overflow-hidden">
        {bookable.map((slot) => (
          <label
            key={slot.id}
            className={`flex items-center gap-3 p-3.5 cursor-pointer hover:bg-paper ${
              selected === slot.id ? "bg-gold/10" : ""
            }`}
          >
            <input
              type="radio"
              name="slot"
              checked={selected === slot.id}
              onChange={() => setSelected(slot.id)}
              className="accent-ink shrink-0"
            />
            <span className="text-sm text-ink">{formatSlot(slot.startsAt)}</span>
          </label>
        ))}
        {/* Past times are shown greyed rather than hidden: a candidate who
            opens the email late would otherwise think the company offered
            nothing at all. */}
        {passed.map((slot) => (
          <div key={slot.id} className="flex items-center gap-3 p-3.5 opacity-40">
            <span className="w-[13px] shrink-0" />
            <span className="text-sm text-ink/60 line-through">{formatSlot(slot.startsAt)}</span>
            <span className="text-xs text-ink/40 ml-auto shrink-0">no longer available</span>
          </div>
        ))}
      </div>

      {bookError && (
        <div
          role="alert"
          className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3 py-2.5 text-sm mb-4 leading-relaxed"
        >
          <ShieldAlert size={14} className="shrink-0 mt-0.5" />
          {bookError}
        </div>
      )}

      <button
        onClick={book}
        disabled={!selected || booking}
        className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
      >
        {booking ? <Loader2 size={16} className="animate-spin" /> : null}
        {booking ? "Booking..." : "Confirm this time"}
      </button>
      <p className="text-center text-xs text-ink/40 mt-3">
        You&apos;ll get a confirmation email with a link to join on the day.
      </p>
      <p className="text-center text-xs text-ink/40 mt-2">
        None of these work? Reply to the email you received.
      </p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-muted py-10 px-4">
      <div className="max-w-[520px] mx-auto">
        <div className="bg-white border border-line rounded-2xl p-7">{children}</div>
      </div>
    </div>
  );
}
