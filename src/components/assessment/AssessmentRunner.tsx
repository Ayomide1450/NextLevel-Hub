"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Camera,
  CameraOff,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShieldAlert,
  Send,
} from "lucide-react";
import { formatRemaining } from "@/lib/assessment-timer";
import { itemTypeUsesOptions } from "@/lib/assessment-roles";
import { useAssessmentIntegrity } from "./useAssessmentIntegrity";

// The candidate's assessment screen: landing → (section intro → questions)*
// → finished.
//
// Six things in here are load-bearing and should not be "simplified":
//
//  1. **The timer is display only.** It counts down from a server-supplied
//     `remainingSeconds` and is re-synced from the server on every autosave.
//     It never decides anything — the server rejects a late answer on its
//     own clock. A client that pauses its own interval gains nothing.
//  2. **Starting requires a button press.** The clock must not start because
//     an email client prefetched the URL, and the candidate has to be able to
//     read what they are in for and choose when to begin.
//  3. **So does entering each later section.** A section's deadline is
//     stamped server-side when the candidate enters it, so the intro card
//     for section 2 is shown BEFORE the advance request fires — otherwise
//     they would be reading the intro on their own time.
//  4. **Autosave is per-answer and debounced, plus on navigation.** A dropped
//     connection or a closed laptop must not destroy a timed attempt that
//     cannot be retaken.
//  5. **A section running out advances; only the last one submits.** Running
//     out of time on the English section is an ordinary step forward, not the
//     end of the assessment.
//  6. **Submitting on timeout goes through the same endpoint as pressing
//     submit.** The server derives `timedOut` itself, so the two cannot
//     disagree.
//
// Note what this component never receives and therefore cannot show: marks.
// `points` is not in the candidate payload at all — see toCandidateQuestion
// in assessment-questions.ts for why that reversed an earlier decision.

type Question = {
  id: string;
  order: number;
  section: string;
  type: string;
  prompt: string;
  /** Reading passage or data table, rendered as prose above the prompt. */
  passage: string | null;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
};

type SectionView = {
  section: string;
  label: string;
  blurb: string;
  itemCount: number;
  durationSeconds: number;
  /** False for the work-style questionnaire, and told to the candidate. */
  scored: boolean;
  state: "DONE" | "CURRENT" | "UPCOMING";
};

type SavedAnswer = { responseText: string | null; selectedOptions: number[] };

type AssessmentView = {
  id: string;
  title: string;
  instructions: string;
  status: string;
  roleTitle: string;
  companyName: string;
  roleFamilyLabel: string;
  totalSeconds: number;
  /** Seconds left in the CURRENT SECTION, not in the whole battery. */
  remainingSeconds: number | null;
  open: boolean;
  timedOut: boolean;
  dueAt: string | null;
  /** Server-computed: the start-by deadline passed before they began. */
  startByPassed: boolean;
  sections: SectionView[];
  currentSectionIndex: number | null;
  /**
   * The candidate has started, but no section clock is running — they are
   * sitting between sections. Server-derived so a reload still knows, see
   * loadAssessmentForCandidate.
   */
  awaitingSectionStart: boolean;
  /** The index `/section` must advance FROM — the stored one, not resolved. */
  resumeFromIndex: number;
  previousSectionTimedOut: boolean;
  /** Shared stem above the work-style items; null elsewhere. */
  sectionStem: string | null;
  // Populated even before the attempt starts, unlike `questions` — see
  // loadAssessmentForCandidate. The landing page needs the count to be
  // honest about what the candidate is committing to.
  questionCount: number;
  questions: Question[];
  savedAnswers: Record<string, SavedAnswer>;
  /** False until the candidate confirms the invited address — see below. */
  identityConfirmed: boolean;
  /** Masked invited address, e.g. `ad•••••@example.com`. */
  candidateEmailHint: string;
};

type Draft = { responseText: string; selectedOptions: number[] };

// How long after a keystroke before the answer is saved. Long enough that
// typing a paragraph is one request rather than two hundred; short enough
// that a browser closed mid-sentence loses at most a clause.
const AUTOSAVE_DEBOUNCE_MS = 1_200;

// Warn when this little is left in the section. Two minutes is enough to
// finish a sentence and look at the questions they skipped, which is what
// the warning is for.
const LOW_TIME_SECONDS = 120;

export default function AssessmentRunner({ token }: { token: string }) {
  const [assessment, setAssessment] = useState<AssessmentView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finished, setFinished] = useState<{ timedOut: boolean } | null>(null);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  /**
   * Set when the candidate has finished a section but has NOT yet entered
   * the next one.
   *
   * This gap exists on purpose: the server stamps the next section's
   * deadline when the advance request arrives, so the intro card has to be
   * read before that request fires. Holding the candidate here costs them
   * nothing, and skipping it would charge them for reading.
   *
   * Carries which section ended and why, because "you ran out of time on
   * that section" and "you finished that section" need different wording —
   * and the first must not read as a failure.
   */
  const [betweenSections, setBetweenSections] = useState<{
    fromIndex: number;
    ranOutOfTime: boolean;
  } | null>(null);

  /**
   * Where the candidate actually is between sections, from the server when
   * this tab did not witness the transition.
   *
   * Local state alone was not enough: a section clock that expires while
   * the tab is shut leaves the candidate reloading into the landing card,
   * whose Start button is idempotent and does nothing — locked out of the
   * rest of their own assessment. The server knows where they are, so it
   * is allowed to say so. Local state still wins while it is set, because
   * within a live tab it is the more immediate truth.
   */
  const serverBetweenSections =
    assessment && assessment.awaitingSectionStart && !finished
      ? {
          fromIndex: assessment.resumeFromIndex,
          ranOutOfTime: assessment.previousSectionTimedOut,
        }
      : null;
  const pendingSection = betweenSections ?? serverBetweenSections;

  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Not running while the candidate sits between sections — the clock is
  // genuinely stopped there, and leaving the countdown live would show it
  // ticking down time they are not being charged.
  const running = Boolean(assessment?.open) && !finished && !pendingSection;
  const integrity = useAssessmentIntegrity(running);

  // Per-question time, attributed to whichever question is on screen.
  const questionEnteredAtRef = useRef<number>(Date.now());
  const timeSpentRef = useRef<Record<string, number>>({});
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittedRef = useRef(false);

  const questions = assessment?.questions ?? [];
  const current = questions[index] ?? null;

  const sections = assessment?.sections ?? [];
  const sectionIndex = assessment?.currentSectionIndex ?? 0;
  const currentSection = sections[sectionIndex] ?? null;
  const isLastSection = sectionIndex >= sections.length - 1;

  // --- loading ---

  const applyView = useCallback((view: AssessmentView) => {
    setAssessment(view);
    setRemaining(view.remainingSeconds);
    setDrafts((prev) => {
      const next = { ...prev };
      for (const q of view.questions) {
        // Server state seeds the draft, but never overwrites something the
        // candidate has already typed in this session — a re-sync mid-answer
        // must not wipe the sentence they are in the middle of.
        if (next[q.id]) continue;
        const saved = view.savedAnswers[q.id];
        next[q.id] = {
          responseText: saved?.responseText ?? "",
          selectedOptions: saved?.selectedOptions ?? [],
        };
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/assessments/${token}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(data?.error ?? "This assessment link isn't valid.");
          return;
        }
        applyView(data.assessment);
        if (data.assessment.status === "SUBMITTED" || data.assessment.status === "SCORED") {
          setFinished({ timedOut: false });
        }
      } catch {
        if (!cancelled) setLoadError("We couldn't load this assessment. Check your connection and reload.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, applyView]);

  // --- saving ---

  const saveAnswer = useCallback(
    async (questionId: string, draft: Draft, extraTimeMs = 0) => {
      setSaveState("saving");
      try {
        const counters = integrity.read();
        const res = await fetch(`/api/assessments/${token}/answer`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            questionId,
            responseText: draft.responseText,
            selectedOptions: draft.selectedOptions,
            timeSpentMs: (timeSpentRef.current[questionId] ?? 0) + extraTimeMs,
            ...counters,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setSaveState("error");
          return;
        }
        setSaveState("saved");
        // The server's clock wins. This is what corrects a client interval
        // that drifted while the laptop slept or the tab was throttled.
        if (typeof data?.remainingSeconds === "number") setRemaining(data.remainingSeconds);
      } catch {
        setSaveState("error");
      }
    },
    [token, integrity]
  );

  const updateDraft = useCallback(
    (questionId: string, patch: Partial<Draft>) => {
      setDrafts((prev) => {
        const next = { ...prev, [questionId]: { ...prev[questionId], ...patch } as Draft };
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          void saveAnswer(questionId, next[questionId]);
        }, AUTOSAVE_DEBOUNCE_MS);
        return next;
      });
    },
    [saveAnswer]
  );

  /** Flushes the current question before moving, so navigation never loses work. */
  const flushCurrent = useCallback(async () => {
    if (!current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const elapsed = Date.now() - questionEnteredAtRef.current;
    timeSpentRef.current[current.id] = (timeSpentRef.current[current.id] ?? 0) + elapsed;
    questionEnteredAtRef.current = Date.now();
    await saveAnswer(current.id, drafts[current.id] ?? { responseText: "", selectedOptions: [] });
  }, [current, drafts, saveAnswer]);

  const goTo = useCallback(
    async (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= questions.length) return;
      await flushCurrent();
      setIndex(nextIndex);
    },
    [flushCurrent, questions.length]
  );

  // --- identity ---

  /**
   * The candidate claims the invitation before the clock will start.
   *
   * Shown instead of the Start button, not as an extra step after it: the
   * landing card already describes what they are committing to, and the
   * identity form is part of committing. The server refuses /start without
   * this regardless of what the client renders, so this screen is the
   * courtesy, not the gate.
   */
  async function confirmIdentity(name: string, email: string) {
    setIdentityBusy(true);
    setIdentityError(null);
    try {
      const res = await fetch(`/api/assessments/${token}/identity`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIdentityError(data?.error ?? "We couldn't confirm that. Please try again.");
        return;
      }
      applyView(data.assessment);
    } catch {
      setIdentityError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setIdentityBusy(false);
    }
  }

  // --- starting ---

  async function start() {
    setStarting(true);
    try {
      const res = await fetch(`/api/assessments/${token}/start`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data?.error ?? "This assessment can't be started.");
        return;
      }
      applyView(data.assessment);
      setIndex(0);
      questionEnteredAtRef.current = Date.now();
      // Offered, never forced. A candidate who declines still sits the test;
      // the report simply records that presence wasn't monitored, which is
      // the honest outcome rather than a blocked application.
      void enableCamera();
    } catch {
      setLoadError("We couldn't start the assessment. Check your connection and try again.");
    } finally {
      setStarting(false);
    }
  }

  // --- moving between sections ---

  async function beginNextSection() {
    if (!pendingSection) return;
    setAdvancing(true);
    try {
      const res = await fetch(`/api/assessments/${token}/section`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromIndex: pendingSection.fromIndex }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data?.error ?? "We couldn't move you to the next section.");
        return;
      }
      if (data.done) {
        await submit(false);
        return;
      }
      applyView(data.assessment);
      setBetweenSections(null);
      setIndex(0);
      setSaveState("idle");
      questionEnteredAtRef.current = Date.now();
    } catch {
      setLoadError("We couldn't move you to the next section. Check your connection and try again.");
    } finally {
      setAdvancing(false);
    }
  }

  async function enableCamera() {
    if (!integrity.faceMonitoringAvailable) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      setCameraOn(true);
      setCameraDenied(false);
      // Wait a tick for the <video> to exist now that cameraOn is true.
      requestAnimationFrame(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) return;
        video.srcObject = stream;
        void video.play().catch(() => {});
        integrity.startFaceMonitoring(video, canvas);
      });
    } catch {
      setCameraDenied(true);
    }
  }

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // --- submitting ---

  const submit = useCallback(
    async (dueToTimeout: boolean) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);

      integrity.stopFaceMonitoring();
      streamRef.current?.getTracks().forEach((t) => t.stop());

      // Flush before submitting, so the last thing they typed counts. Allowed
      // to fail without blocking: the grace window covers a save landing
      // just after the deadline, and a failed flush must not prevent the
      // submit itself.
      try {
        await flushCurrent();
      } catch {
        /* the submit below is what matters */
      }

      try {
        const res = await fetch(`/api/assessments/${token}/submit`, { method: "POST" });
        const data = await res.json().catch(() => null);
        // A 409 here is almost always "already submitted", which from the
        // candidate's point of view is success — showing them an error for
        // an assessment that is safely in would be wrong.
        setFinished({ timedOut: Boolean(data?.timedOut ?? dueToTimeout) });
      } catch {
        // Their answers were saved as they worked. Say so rather than
        // implying the whole attempt was lost.
        setFinished({ timedOut: dueToTimeout });
      } finally {
        setSubmitting(false);
      }
    },
    [token, flushCurrent, integrity]
  );

  /**
   * Ends the current section. Submits if it was the last one, otherwise
   * parks the candidate on the next section's intro card.
   *
   * Does NOT fire the advance request. That happens when they press the
   * button on the intro card, because the request is what starts the next
   * section's clock — see the note in the file header.
   *
   * Declared after `submit` rather than before it so `submit` can be a real
   * dependency. An earlier version sat above it and suppressed the
   * exhaustive-deps warning, which would have let this close over a stale
   * submit and, on the last section, silently fail to submit at all.
   */
  const endSection = useCallback(
    async (ranOutOfTime: boolean) => {
      if (isLastSection) {
        await submit(ranOutOfTime);
        return;
      }
      try {
        await flushCurrent();
      } catch {
        /* answers were autosaved as they worked; moving on matters more */
      }
      setBetweenSections({ fromIndex: sectionIndex, ranOutOfTime });
    },
    [isLastSection, submit, flushCurrent, sectionIndex]
  );

  // The countdown. Display only — see the file header.
  //
  // Reaching zero ENDS THE SECTION rather than the assessment. Only the last
  // section's clock submits; running out on the English section is a step
  // forward, and treating it as the end would throw away the rest of a
  // battery the candidate was perfectly able to sit.
  useEffect(() => {
    if (!running || remaining === null) return;
    if (remaining <= 0) {
      void endSection(true);
      return;
    }
    const timer = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000);
    return () => clearTimeout(timer);
  }, [running, remaining, endSection]);

  // A refresh mid-attempt is recoverable (answers are saved), but a candidate
  // who closes the tab by accident should be asked first.
  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [running]);

  // --- rendering ---

  if (loading) {
    return (
      <Shell>
        <p className="text-center text-sm text-ink/40">Loading your assessment...</p>
      </Shell>
    );
  }

  if (loadError) {
    return (
      <Shell>
        <div className="bg-white border border-coral/30 rounded-2xl p-7 text-center">
          <ShieldAlert size={22} className="text-coral mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">This link isn&apos;t valid</h1>
          <p className="text-sm text-ink/65 leading-relaxed">{loadError}</p>
          <p className="text-sm text-ink/50 leading-relaxed mt-3">
            If you were asked to complete an assessment, reply to the email you received and ask for a
            new link.
          </p>
        </div>
      </Shell>
    );
  }

  if (finished) {
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          <CheckCircle2 size={22} className="text-sage mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            {finished.timedOut ? "Time's up — your answers are in" : "Assessment submitted"}
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            {finished.timedOut ? (
              <>
                The time limit was reached before you pressed submit.{" "}
                <strong className="text-ink">Everything you answered was saved and has been sent</strong>{" "}
                &mdash; nothing was lost.
              </>
            ) : (
              <>
                Thank you. Your answers for{" "}
                <strong className="text-ink">{assessment?.roleTitle}</strong> have been sent to{" "}
                {assessment?.companyName}.
              </>
            )}
          </p>
          <p className="text-sm text-ink/50 leading-relaxed mt-3">
            They&apos;ll review it alongside the other applications and be in touch about the next step.
            You can close this page.
          </p>
        </div>
      </Shell>
    );
  }

  // Between sections: the next section's intro, and the one place the clock
  // is genuinely stopped.
  if (assessment && pendingSection) {
    const next = sections[pendingSection.fromIndex + 1];
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7">
          <p className="text-xs font-semibold tracking-wide uppercase text-ink/40 mb-2">
            Section {pendingSection.fromIndex + 2} of {sections.length}
          </p>

          {pendingSection.ranOutOfTime ? (
            // Framed as a normal step, not a failure. Each section has its
            // own clock precisely so running out of one does not cost them
            // the rest, and the wording has to say that plainly or the
            // candidate will assume the worst at exactly the wrong moment.
            <div className="bg-paper border border-line rounded-xl p-3.5 mb-4 flex gap-2.5">
              <Clock size={15} className="text-ink/40 shrink-0 mt-0.5" />
              <p className="text-xs text-ink/65 leading-relaxed">
                That section&apos;s time ran out. Everything you answered was saved. Each section is timed
                separately, so this doesn&apos;t affect the time you get for the rest.
              </p>
            </div>
          ) : (
            <div className="bg-sage/10 border border-sage/25 rounded-xl p-3.5 mb-4 flex gap-2.5">
              <CheckCircle2 size={15} className="text-sage shrink-0 mt-0.5" />
              <p className="text-xs text-ink/65 leading-relaxed">
                Section finished and saved. Take a moment if you need one &mdash;{" "}
                <strong className="text-ink">the clock is stopped</strong> until you press the button
                below.
              </p>
            </div>
          )}

          <h1 className="font-display text-2xl text-ink font-semibold mb-1">{next?.label}</h1>
          <p className="text-sm text-ink/65 leading-relaxed mb-5">{next?.blurb}</p>

          {/*
            The recruiter's own instructions belong HERE, on the role
            section, and nowhere else. They are written by the generator
            against the role questions alone, so on the battery landing page
            they read as a description of the whole test — telling a
            candidate "you will answer role-specific questions" immediately
            before handing them twelve comprehension items. Seen in a
            browser on the first real battery.
          */}
          {next?.section === "ROLE" && assessment.instructions ? (
            <div className="bg-paper border border-line rounded-xl p-4 mb-5">
              <p className="text-sm text-ink/75 leading-relaxed">{assessment.instructions}</p>
            </div>
          ) : null}

          <dl className="grid grid-cols-2 gap-3 mb-5 text-sm">
            <div className="border border-line rounded-xl p-3">
              <dt className="text-ink/45 text-xs mb-0.5">Time for this section</dt>
              <dd className="text-ink font-semibold">
                {Math.round((next?.durationSeconds ?? 0) / 60)} minutes
              </dd>
            </div>
            <div className="border border-line rounded-xl p-3">
              <dt className="text-ink/45 text-xs mb-0.5">Questions</dt>
              <dd className="text-ink font-semibold">{next?.itemCount}</dd>
            </div>
          </dl>

          <p className="text-xs text-ink/50 leading-relaxed mb-5">
            Once you start this section you can move freely between its questions, but you can&apos;t go
            back to a section you&apos;ve finished.
          </p>

          <button
            onClick={beginNextSection}
            disabled={advancing}
            className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {advancing ? <Loader2 size={16} className="animate-spin" /> : null}
            {advancing ? "Starting..." : `Start the ${next?.label.toLowerCase()} section`}
          </button>
          <p className="text-center text-xs text-ink/40 mt-3">
            Pressing this starts this section&apos;s timer.
          </p>
        </div>
      </Shell>
    );
  }

  // The window has closed — whether they never started, or started and ran
  // past the whole-battery backstop. STARTED is included deliberately: that
  // is the state of someone who idled between sections past `attemptEndsAt`,
  // and without it they fall through to the landing card whose Start button
  // can do nothing for them.
  if (
    assessment &&
    !assessment.open &&
    (assessment.status === "SENT" || assessment.status === "STARTED") &&
    assessment.timedOut
  ) {
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          <Clock size={22} className="text-ink/40 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            This assessment has closed
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            The time limit for this assessment has already been reached. Reply to the email you received
            if you&apos;d like to ask about it.
          </p>
        </div>
      </Shell>
    );
  }

  // The start-by deadline passed before they ever began.
  //
  // Said HERE rather than when they press Start. Every assessment now carries
  // a deadline (48 hours by default — see DEFAULT_ASSESSMENT_DUE_MS), so this
  // is no longer the rare case it was when dueAt was usually null: a
  // candidate who opens the link on day three would otherwise read the whole
  // landing card, confirm their identity, press Start and only then be told
  // they were too late. Being refused after being asked to prove who you are
  // is the worst possible ordering.
  //
  // Distinct from the "time limit reached" screen above, which is about a
  // clock that ran while they were sitting the test. Conflating them would
  // tell somebody who never got to start that they ran out of time.
  // `startByPassed` comes from the server, not from comparing `dueAt` to this
  // device's clock — a wrong clock would otherwise disagree with the server
  // and tell somebody they are too late when they are not.
  if (assessment && !assessment.open && assessment.startByPassed && assessment.dueAt) {
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          <Clock size={22} className="text-ink/40 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">
            The window to start this assessment has passed
          </h1>
          <p className="text-sm text-ink/65 leading-relaxed">
            This assessment had to be started by{" "}
            {new Date(assessment.dueAt).toLocaleString(undefined, {
              dateStyle: "long",
              timeStyle: "short",
            })}
            . If something got in the way, reply to the email you received — {assessment.companyName}{" "}
            can reopen it for you.
          </p>
        </div>
      </Shell>
    );
  }

  // The landing screen — what they are in for, before the clock starts.
  if (assessment && !assessment.open) {
    return (
      <Shell>
        <div className="bg-white border border-line rounded-2xl p-7">
          <p className="text-xs font-semibold tracking-wide uppercase text-ink/40 mb-2">
            {assessment.companyName}
          </p>
          <h1 className="font-display text-2xl text-ink font-semibold mb-1">{assessment.title}</h1>
          <p className="text-sm text-ink/60 mb-5">
            For the <strong className="text-ink">{assessment.roleTitle}</strong> role &middot;{" "}
            {assessment.roleFamilyLabel}
          </p>

          {/*
            A multi-section battery describes itself with the section list
            below, not with the template's instructions — those are written
            about the role questions alone and would promise the wrong test.
            They move to the role section's own intro card. A role-only
            battery has no such mismatch, so it still shows them here.
          */}
          <div className="bg-paper border border-line rounded-xl p-4 mb-5">
            <p className="text-sm text-ink/75 leading-relaxed">
              {sections.length > 1
                ? `This assessment has ${sections.length} parts, taken in the order below. Each part is timed on its own, and your answers save as you go.`
                : assessment.instructions}
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-3 mb-5 text-sm">
            <div className="border border-line rounded-xl p-3">
              <dt className="text-ink/45 text-xs mb-0.5">Total time</dt>
              <dd className="text-ink font-semibold">
                {Math.round(assessment.totalSeconds / 60)} minutes
              </dd>
            </div>
            <div className="border border-line rounded-xl p-3">
              <dt className="text-ink/45 text-xs mb-0.5">Questions</dt>
              {/* questionCount, not questions.length — the questions are
                  withheld until the clock starts, so the array is empty here. */}
              <dd className="text-ink font-semibold">{assessment.questionCount}</dd>
            </div>
          </dl>

          {/* The whole battery laid out before they commit. Someone deciding
              whether to start an hour-long assessment right now needs to see
              all four sections and their individual clocks — discovering a
              third section halfway through is the kind of surprise that makes
              people abandon a test they would have passed. */}
          <div className="border border-line rounded-xl overflow-hidden mb-5">
            <p className="text-xs font-semibold text-ink px-4 py-2.5 bg-paper border-b border-line">
              What you&apos;ll be asked, in order
            </p>
            <ol className="divide-y divide-line">
              {assessment.sections.map((section, i) => (
                <li key={section.section} className="px-4 py-3 flex gap-3">
                  <span className="w-5 h-5 shrink-0 rounded-full bg-ink/5 text-ink/50 text-[11px] font-semibold flex items-center justify-center mt-0.5">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">
                      {section.label}
                      {!section.scored ? (
                        // Said on the landing page as well as above the
                        // items themselves. A candidate who believes the
                        // work-style section is marked answers it
                        // strategically, which makes it worthless.
                        <span className="ml-1.5 text-[11px] font-normal text-ink/45">
                          &mdash; not marked
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-ink/45 mt-0.5">
                      {section.itemCount} questions &middot;{" "}
                      {Math.round(section.durationSeconds / 60)} minutes
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Said before they commit, not after. A candidate is entitled to
              know a test is monitored, what is collected, and that it is
              observational — being told afterwards would be a trick. */}
          <div className="border border-line rounded-xl p-4 mb-5">
            <p className="text-xs font-semibold text-ink mb-1.5">Before you begin</p>
            <ul className="text-xs text-ink/60 leading-relaxed space-y-1 list-disc pl-4">
              <li>
                <strong className="text-ink/80">Each section is timed separately.</strong> The clock
                stops between sections, so you can take a breather before starting the next one.
              </li>
              <li>
                You can move freely between the questions in a section, but you can&apos;t go back to a
                section you&apos;ve finished.
              </li>
              <li>Your answers save as you go.</li>
              <li>
                We record how long each answer took, whether you leave the page, and whether text is
                pasted in. This is shown to {assessment.companyName} as context, never as a judgement.
              </li>
              {integrity.faceMonitoringAvailable ? (
                <li>
                  You&apos;ll be asked for camera access so we can note whether you were present. You can
                  decline and still take the assessment.
                </li>
              ) : (
                <li>Your browser doesn&apos;t support presence monitoring, so no camera is needed.</li>
              )}
              <li>
                If you need an adjustment to take part, reply to the email you received before starting.
              </li>
              <li>
                What we collect and how long we keep it is in our{" "}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal font-semibold underline"
                >
                  privacy policy
                </a>
                .
              </li>
            </ul>
          </div>

          {assessment.identityConfirmed ? (
            <>
              <button
                onClick={start}
                disabled={starting}
                className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {starting ? <Loader2 size={16} className="animate-spin" /> : null}
                {starting ? "Starting..." : "Start the assessment"}
              </button>
              <p className="text-center text-xs text-ink/40 mt-3">
                Pressing this starts the timer for the first section.
              </p>
            </>
          ) : (
            <IdentityGate
              emailHint={assessment.candidateEmailHint}
              busy={identityBusy}
              error={identityError}
              onSubmit={confirmIdentity}
            />
          )}
        </div>
      </Shell>
    );
  }

  if (!assessment || !current) {
    return (
      <Shell>
        <p className="text-center text-sm text-ink/40">Preparing your questions...</p>
      </Shell>
    );
  }

  const draft = drafts[current.id] ?? { responseText: "", selectedOptions: [] };
  const lowTime = remaining !== null && remaining <= LOW_TIME_SECONDS;
  const answeredCount = questions.filter((q) => {
    const d = drafts[q.id];
    return d && (d.responseText.trim() || d.selectedOptions.length > 0);
  }).length;
  const isLikert = current.type === "LIKERT_5";

  return (
    <main className="min-h-screen bg-paper">
      {/* The countdown is sticky because a candidate must never have to
          scroll to find out how long they have left. */}
      <header className="sticky top-0 z-10 bg-white border-b border-line">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-ink/45 truncate">
              Section {sectionIndex + 1} of {sections.length} &middot; {assessment.companyName}
            </p>
            <p className="text-sm font-semibold text-ink truncate">
              {currentSection?.label ?? assessment.title}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {cameraOn ? (
              <Camera size={15} className="text-sage" aria-label="Camera on" />
            ) : integrity.faceMonitoringAvailable ? (
              <button
                onClick={enableCamera}
                className="text-ink/40 hover:text-ink"
                aria-label="Turn on camera"
                title={cameraDenied ? "Camera was blocked — click to try again" : "Turn on camera"}
              >
                <CameraOff size={15} />
              </button>
            ) : null}
            <div
              className={`font-mono text-base font-semibold tabular-nums px-2.5 py-1 rounded-lg ${
                lowTime ? "bg-coral/10 text-coral" : "text-ink"
              }`}
              role="timer"
              aria-live="off"
              // Named explicitly: with four clocks in an assessment, a bare
              // number is ambiguous about which one is running out.
              title="Time left in this section"
            >
              {remaining === null ? "--:--" : formatRemaining(remaining)}
            </div>
          </div>
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-2.5 flex items-center gap-2">
          <div className="flex-1 h-1 bg-line rounded-full overflow-hidden">
            <div
              className="h-full bg-ink rounded-full transition-all"
              style={{ width: `${(answeredCount / Math.max(1, questions.length)) * 100}%` }}
            />
          </div>
          <span className="text-xs text-ink/45 shrink-0">
            {answeredCount} of {questions.length} answered
          </span>
        </div>
      </header>

      {lowTime ? (
        <div className="bg-coral/10 border-b border-coral/20">
          <p className="max-w-3xl mx-auto px-4 py-2 text-xs text-coral font-medium flex items-center gap-1.5">
            <AlertCircle size={13} />
            Under {Math.ceil(LOW_TIME_SECONDS / 60)} minutes left in this section. Your answers are
            already saved.
          </p>
        </div>
      ) : null}

      <div className="max-w-3xl mx-auto px-4 py-6">
        {/* The work-style section's framing, repeated above the items rather
            than only on its intro card. It is the single most important
            sentence in the whole battery: a candidate who thinks this part is
            marked answers it as they imagine an employer wants, and the
            profile that comes out is a measure of their guess about the
            employer rather than of them. */}
        {assessment.sectionStem ? (
          <div className="bg-white border border-line rounded-2xl p-5 mb-4">
            <p className="text-sm text-ink/75 leading-relaxed">{assessment.sectionStem}</p>
            <p className="text-xs text-ink/50 leading-relaxed mt-2">
              This section isn&apos;t marked and there are no right answers.
            </p>
          </div>
        ) : null}

        <div className="bg-white border border-line rounded-2xl p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <p className="text-xs text-ink/45">
              Question {index + 1} of {questions.length}
            </p>
            <SaveIndicator state={saveState} />
          </div>

          {/* The shared stimulus — a reading passage or a data table — above
              the question it belongs to. Rendered as prose in a tinted panel
              rather than in a code block: a comprehension passage set in
              monospace reads as a configuration file. */}
          {current.passage ? (
            <div className="bg-paper border border-line rounded-xl p-4 mb-4">
              <p className="text-sm text-ink/80 leading-relaxed whitespace-pre-wrap">
                {current.passage}
              </p>
            </div>
          ) : null}

          <p className="text-[15px] text-ink leading-relaxed whitespace-pre-wrap mb-4">
            {current.prompt}
          </p>

          {current.codeSnippet ? (
            <pre className="bg-ink text-white/90 text-xs rounded-xl p-4 mb-4 overflow-x-auto">
              <code>{current.codeSnippet}</code>
            </pre>
          ) : null}

          {isLikert ? (
            <LikertScale
              question={current}
              selected={draft.selectedOptions[0] ?? null}
              onChange={(i) => updateDraft(current.id, { selectedOptions: [i] })}
            />
          ) : itemTypeUsesOptions(current.type) ? (
            <OptionList
              question={current}
              // MCQ_MULTI is the only type that allows more than one, and
              // the control type follows from that rather than from a
              // separate flag — radio for one answer, checkbox for several,
              // which is also what tells the candidate how many to pick.
              multiple={current.type === "MCQ_MULTI"}
              selected={draft.selectedOptions}
              onChange={(selectedOptions) => updateDraft(current.id, { selectedOptions })}
            />
          ) : (
            <div>
              <textarea
                value={draft.responseText}
                onChange={(e) => updateDraft(current.id, { responseText: e.target.value })}
                rows={current.type === "CODE_WRITE" ? 14 : 8}
                spellCheck={current.type !== "CODE_WRITE"}
                placeholder={
                  current.type === "CODE_WRITE"
                    ? "Write your code here. Nothing is executed — you're assessed on the approach."
                    : "Type your answer here."
                }
                className={`w-full border border-line rounded-xl p-3.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y ${
                  current.type === "CODE_WRITE" ? "font-mono text-xs" : ""
                }`}
              />
              {current.type === "CODE_WRITE" ? (
                <p className="text-xs text-ink/40 mt-1.5">
                  Your code isn&apos;t run. Explain your reasoning in comments if it helps.
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 mt-5">
          <button
            onClick={() => void goTo(index - 1)}
            disabled={index === 0}
            className="flex items-center gap-1.5 text-sm font-medium text-ink/70 hover:text-ink disabled:opacity-30 px-3 py-2"
          >
            <ChevronLeft size={16} /> Previous
          </button>

          {index < questions.length - 1 ? (
            <button
              onClick={() => void goTo(index + 1)}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-5 py-2.5 hover:bg-ink/90"
            >
              Next <ChevronRight size={16} />
            </button>
          ) : (
            <button
              onClick={() => void endSection(false)}
              disabled={submitting || advancing}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-5 py-2.5 hover:bg-ink/90 disabled:opacity-50"
            >
              {submitting || advancing ? (
                <Loader2 size={15} className="animate-spin" />
              ) : isLastSection ? (
                <Send size={15} />
              ) : (
                <ChevronRight size={15} />
              )}
              {submitting
                ? "Submitting..."
                : isLastSection
                  ? "Submit assessment"
                  : "Finish this section"}
            </button>
          )}
        </div>

        {/* A jump list, so nobody has to click Next six times to revisit
            question 2 — and so skipped questions are visible at a glance
            rather than discovered when the timer runs out. Scoped to this
            section, which is all the candidate can reach. */}
        <div className="flex flex-wrap gap-1.5 mt-6">
          {questions.map((q, i) => {
            const d = drafts[q.id];
            const answered = d && (d.responseText.trim() || d.selectedOptions.length > 0);
            return (
              <button
                key={q.id}
                onClick={() => void goTo(i)}
                aria-label={`Question ${i + 1}${answered ? ", answered" : ", not answered"}`}
                className={`w-8 h-8 rounded-lg text-xs font-semibold border transition-colors ${
                  i === index
                    ? "bg-ink text-white border-ink"
                    : answered
                      ? "bg-sage/15 text-ink border-sage/30"
                      : "bg-white text-ink/40 border-line hover:border-ink/30"
                }`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>

        {index === questions.length - 1 ? null : (
          <button
            onClick={() => void endSection(false)}
            disabled={submitting || advancing}
            className="text-xs text-ink/45 hover:text-ink underline mt-5"
          >
            {isLastSection ? "Submit now and finish early" : "Finish this section early"}
          </button>
        )}
      </div>

      {/* Kept in the DOM but visually tiny: the detector needs a live video
          element to draw from, and a candidate seeing themselves is also the
          clearest possible signal that the camera is on. */}
      {cameraOn ? (
        <div className="fixed bottom-4 right-4 z-20">
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-28 h-20 object-cover rounded-xl border border-line bg-ink shadow-lg"
          />
          <canvas ref={canvasRef} className="hidden" />
        </div>
      ) : null}
    </main>
  );
}

/**
 * Name + the invited email, before the clock will start.
 *
 * Two deliberate choices in here. The masked hint is shown up front rather
 * than only after a failure, because the common real case is a candidate
 * with two addresses who simply picks the wrong one — telling them the
 * domain first turns a locked door into a one-line fix. And the name field
 * comes first and is described as theirs, not as a check: it genuinely is
 * not checked (see assessment-identity.ts), and a field that looks like a
 * test somebody can fail would have people guessing at the spelling the
 * recruiter used.
 */
function IdentityGate({
  emailHint,
  busy,
  error,
  onSubmit,
}: {
  emailHint: string;
  busy: boolean;
  error: string | null;
  onSubmit: (name: string, email: string) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) onSubmit(name, email);
      }}
      className="border border-line-2 rounded-xl p-4"
    >
      <p className="text-sm font-semibold text-ink mb-1">Confirm it&apos;s you</p>
      <p className="text-xs text-ink/55 leading-relaxed mb-3.5">
        This assessment was sent to <strong className="text-ink/75">{emailHint}</strong>. Enter that
        address to begin — it&apos;s how we make sure the right person sits the test.
      </p>

      <label htmlFor="identity-name" className="block text-xs font-semibold text-ink mb-1">
        Your full name
      </label>
      <input
        id="identity-name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoComplete="name"
        placeholder="e.g. Ada Lovelace"
        className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm mb-3 focus:outline-none focus:border-gold"
      />

      <label htmlFor="identity-email" className="block text-xs font-semibold text-ink mb-1">
        The email this was sent to
      </label>
      <input
        id="identity-email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
      />

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3 py-2.5 text-xs mt-3 leading-relaxed"
        >
          <ShieldAlert size={14} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={busy || !name.trim() || !email.trim()}
        className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2 mt-4"
      >
        {busy ? <Loader2 size={16} className="animate-spin" /> : null}
        {busy ? "Checking..." : "Continue"}
      </button>
      <p className="text-center text-xs text-ink/40 mt-3">
        This doesn&apos;t start the timer — you&apos;ll get the Start button next.
      </p>
    </form>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-paper flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <Image src="/logo.png" alt="NextLevel Hub" width={30} height={30} className="rounded-lg" />
          <span className="font-display font-bold text-lg text-ink">NextLevel Hub</span>
        </div>
        {children}
      </div>
    </main>
  );
}

function SaveIndicator({ state }: { state: "idle" | "saving" | "saved" | "error" }) {
  if (state === "idle") return null;
  if (state === "saving") {
    return (
      <span className="text-xs text-ink/40 flex items-center gap-1 shrink-0">
        <Loader2 size={11} className="animate-spin" /> Saving
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="text-xs text-sage flex items-center gap-1 shrink-0">
        <CheckCircle2 size={11} /> Saved
      </span>
    );
  }
  // Named plainly rather than hidden. A candidate whose answers are not
  // reaching the server needs to know now, not when they submit.
  return (
    <span className="text-xs text-coral flex items-center gap-1 shrink-0">
      <AlertCircle size={11} /> Not saved — check your connection
    </span>
  );
}

/**
 * The five-point work-style scale.
 *
 * A separate control from OptionList, not a variant of it, because the two
 * are answering different questions. OptionList presents four independent
 * choices where one is correct; this presents one ORDERED scale where none
 * is. Rendering it as a vertical list of radio buttons would hide the order
 * that is the entire meaning of the item, so it lays out left-to-right with
 * the ends labelled — and collapses to a stack on narrow screens, where
 * horizontal would be unreadable rather than merely tight.
 */
function LikertScale({
  question,
  selected,
  onChange,
}: {
  question: Question;
  selected: number | null;
  onChange: (index: number) => void;
}) {
  return (
    <fieldset>
      <legend className="text-xs text-ink/45 mb-2.5">
        How accurately does this describe you?
      </legend>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {question.options.map((option, i) => {
          const isSelected = selected === i;
          return (
            <label
              key={i}
              className={`flex sm:flex-col items-center sm:justify-center gap-2 sm:gap-1.5 border rounded-xl p-3 sm:py-3.5 sm:px-2 cursor-pointer transition-colors text-center ${
                isSelected ? "border-ink/40 bg-ink/[0.03]" : "border-line hover:border-ink/20"
              }`}
            >
              <input
                type="radio"
                name={`q-${question.id}`}
                checked={isSelected}
                onChange={() => onChange(i)}
                className="accent-ink shrink-0"
              />
              <span className="text-xs text-ink leading-snug">{option}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function OptionList({
  question,
  multiple,
  selected,
  onChange,
}: {
  question: Question;
  multiple: boolean;
  selected: number[];
  onChange: (next: number[]) => void;
}) {
  function toggle(i: number) {
    if (!multiple) {
      onChange([i]);
      return;
    }
    onChange(selected.includes(i) ? selected.filter((s) => s !== i) : [...selected, i].sort((a, b) => a - b));
  }

  return (
    <div>
      {multiple ? (
        <p className="text-xs text-ink/45 mb-2.5">Select all that apply.</p>
      ) : (
        <p className="text-xs text-ink/45 mb-2.5">Select one.</p>
      )}
      <div className="space-y-2">
        {question.options.map((option, i) => {
          const isSelected = selected.includes(i);
          return (
            <label
              key={i}
              className={`flex items-start gap-3 border rounded-xl p-3.5 cursor-pointer transition-colors ${
                isSelected ? "border-ink/40 bg-ink/[0.03]" : "border-line hover:border-ink/20"
              }`}
            >
              <input
                type={multiple ? "checkbox" : "radio"}
                name={`q-${question.id}`}
                checked={isSelected}
                onChange={() => toggle(i)}
                className="mt-0.5 accent-ink"
              />
              <span className="text-sm text-ink leading-relaxed">{option}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
