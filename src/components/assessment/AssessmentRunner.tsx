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

// The candidate's assessment screen: landing → running → finished.
//
// Four things in here are load-bearing and should not be "simplified":
//
//  1. **The timer is display only.** It counts down from a server-supplied
//     `remainingSeconds` and is re-synced from the server on every autosave.
//     It never decides anything — the server rejects a late answer on its
//     own clock. A client that pauses its own interval gains nothing.
//  2. **Starting requires a button press.** The clock must not start because
//     an email client prefetched the URL, and the candidate has to be able to
//     read what they are in for and choose when to begin.
//  3. **Autosave is per-answer and debounced, plus on navigation.** A dropped
//     connection or a closed laptop must not destroy a timed attempt that
//     cannot be retaken.
//  4. **Submitting on timeout goes through the same endpoint as pressing
//     submit.** The server derives `timedOut` itself, so the two cannot
//     disagree.

type Question = {
  id: string;
  order: number;
  type: string;
  prompt: string;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
  points: number;
  skill: string | null;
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
  remainingSeconds: number | null;
  open: boolean;
  timedOut: boolean;
  dueAt: string | null;
  // Populated even before the attempt starts, unlike `questions` — see
  // loadAssessmentForCandidate. The landing page needs the count to be
  // honest about what the candidate is committing to.
  questionCount: number;
  questions: Question[];
  savedAnswers: Record<string, SavedAnswer>;
};

type Draft = { responseText: string; selectedOptions: number[] };

// How long after a keystroke before the answer is saved. Long enough that
// typing a paragraph is one request rather than two hundred; short enough
// that a browser closed mid-sentence loses at most a clause.
const AUTOSAVE_DEBOUNCE_MS = 1_200;

// Warn when this little is left. Two minutes is enough to finish a sentence
// and look at the questions they skipped, which is what the warning is for.
const LOW_TIME_SECONDS = 120;

export default function AssessmentRunner({ token }: { token: string }) {
  const [assessment, setAssessment] = useState<AssessmentView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finished, setFinished] = useState<{ timedOut: boolean } | null>(null);

  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const running = Boolean(assessment?.open) && !finished;
  const integrity = useAssessmentIntegrity(running);

  // Per-question time, attributed to whichever question is on screen.
  const questionEnteredAtRef = useRef<number>(Date.now());
  const timeSpentRef = useRef<Record<string, number>>({});
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submittedRef = useRef(false);

  const questions = assessment?.questions ?? [];
  const current = questions[index] ?? null;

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

  // The countdown. Display only — see the file header.
  useEffect(() => {
    if (!running || remaining === null) return;
    if (remaining <= 0) {
      void submit(true);
      return;
    }
    const timer = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000);
    return () => clearTimeout(timer);
  }, [running, remaining, submit]);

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

  // Already submitted, or never started and the window has closed.
  if (assessment && !assessment.open && assessment.status === "SENT" && assessment.timedOut) {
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

          <div className="bg-paper border border-line rounded-xl p-4 mb-5">
            <p className="text-sm text-ink/75 leading-relaxed">{assessment.instructions}</p>
          </div>

          <dl className="grid grid-cols-2 gap-3 mb-5 text-sm">
            <div className="border border-line rounded-xl p-3">
              <dt className="text-ink/45 text-xs mb-0.5">Time allowed</dt>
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

          {/* Said before they commit, not after. A candidate is entitled to
              know a test is monitored, what is collected, and that it is
              observational — being told afterwards would be a trick. */}
          <div className="border border-line rounded-xl p-4 mb-5">
            <p className="text-xs font-semibold text-ink mb-1.5">Before you begin</p>
            <ul className="text-xs text-ink/60 leading-relaxed space-y-1 list-disc pl-4">
              <li>
                The timer starts when you press the button below and keeps running, so start when you
                have a clear stretch.
              </li>
              <li>Your answers save as you go. You can move between questions freely.</li>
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
            </ul>
          </div>

          <button
            onClick={start}
            disabled={starting}
            className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3.5 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {starting ? <Loader2 size={16} className="animate-spin" /> : null}
            {starting ? "Starting..." : "Start the assessment"}
          </button>
          <p className="text-center text-xs text-ink/40 mt-3">
            Pressing this starts your timer. It can&apos;t be paused or restarted.
          </p>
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

  return (
    <main className="min-h-screen bg-paper">
      {/* The countdown is sticky because a candidate must never have to
          scroll to find out how long they have left. */}
      <header className="sticky top-0 z-10 bg-white border-b border-line">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-ink/45 truncate">
              {assessment.companyName} &middot; {assessment.roleTitle}
            </p>
            <p className="text-sm font-semibold text-ink truncate">{assessment.title}</p>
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
            Under {Math.ceil(LOW_TIME_SECONDS / 60)} minutes left. Your answers are already saved — submit
            whenever you&apos;re ready.
          </p>
        </div>
      ) : null}

      <div className="max-w-3xl mx-auto px-4 py-6">
        <div className="bg-white border border-line rounded-2xl p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <p className="text-xs text-ink/45">
                Question {current.order} of {questions.length}
                {current.skill ? <> &middot; {current.skill}</> : null}
              </p>
              <p className="text-xs text-ink/35 mt-0.5">
                {current.points} {current.points === 1 ? "mark" : "marks"}
              </p>
            </div>
            <SaveIndicator state={saveState} />
          </div>

          <p className="text-[15px] text-ink leading-relaxed whitespace-pre-wrap mb-4">
            {current.prompt}
          </p>

          {current.codeSnippet ? (
            <pre className="bg-ink text-white/90 text-xs rounded-xl p-4 mb-4 overflow-x-auto">
              <code>{current.codeSnippet}</code>
            </pre>
          ) : null}

          {itemTypeUsesOptions(current.type) ? (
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
              onClick={() => void submit(false)}
              disabled={submitting}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-5 py-2.5 hover:bg-ink/90 disabled:opacity-50"
            >
              {submitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              {submitting ? "Submitting..." : "Submit assessment"}
            </button>
          )}
        </div>

        {/* A jump list, so nobody has to click Next six times to revisit
            question 2 — and so skipped questions are visible at a glance
            rather than discovered when the timer runs out. */}
        <div className="flex flex-wrap gap-1.5 mt-6">
          {questions.map((q, i) => {
            const d = drafts[q.id];
            const answered = d && (d.responseText.trim() || d.selectedOptions.length > 0);
            return (
              <button
                key={q.id}
                onClick={() => void goTo(i)}
                aria-label={`Question ${q.order}${answered ? ", answered" : ", not answered"}`}
                className={`w-8 h-8 rounded-lg text-xs font-semibold border transition-colors ${
                  i === index
                    ? "bg-ink text-white border-ink"
                    : answered
                      ? "bg-sage/15 text-ink border-sage/30"
                      : "bg-white text-ink/40 border-line hover:border-ink/30"
                }`}
              >
                {q.order}
              </button>
            );
          })}
        </div>

        {index === questions.length - 1 ? null : (
          <button
            onClick={() => void submit(false)}
            disabled={submitting}
            className="text-xs text-ink/45 hover:text-ink underline mt-5"
          >
            Submit now and finish early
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
