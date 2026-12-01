"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Save,
  ShieldAlert,
  UserCheck,
  XCircle,
} from "lucide-react";

// One candidate's assessment, and the reviewer's decision.
//
// The page is laid out in the order a fair review actually happens:
// integrity context FIRST (because "they ran out of time" changes how the
// score reads), then the score breakdown, then every question with the
// candidate's answer next to the key and the rubric, then the final
// decision box.
//
// Putting the integrity panel above the scores mirrors the choice already
// recorded for candidate-reported interview problems: context that could
// explain a weak result has to be read before the result, not after.

type AnswerDetail = {
  responseText: string | null;
  selectedOptions: number[];
  autoCorrect: boolean | null;
  pointsAwarded: number | null;
  aiScore: number | null;
  aiNotes: string | null;
  overrideScore: number | null;
  overrideBy: string | null;
  timeSpentMs: number;
};

type QuestionDetail = {
  id: string;
  order: number;
  type: string;
  typeLabel: string;
  prompt: string;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
  correctOptions: number[];
  expectedAnswer: string | null;
  rubric: string | null;
  points: number;
  skill: string | null;
  answer: AnswerDetail | null;
  resolvedPoints: number | null;
  scoreSource: "OVERRIDE" | "AUTO" | "AI" | "UNSCORED";
};

type Detail = {
  assessment: {
    id: string;
    title: string;
    status: string;
    roleFamilyLabel: string;
    durationSeconds: number | null;
    extraTimeSeconds: number;
    totalSeconds: number;
    startedAt: string | null;
    submittedAt: string | null;
    autoScore: number | null;
    maxScore: number | null;
    score: number | null;
    reviewerNotes: string | null;
    scoredAt: string | null;
    timedOut: boolean;
    selfRegistered: boolean;
    roleTitleAssessed: string;
  };
  candidate: {
    id: string;
    candidateName: string;
    candidateEmail: string;
    roleTitle: string;
    companyName: string;
    stage: string;
  };
  summary: {
    autoPoints: number;
    autoAvailable: number;
    resolvedPoints: number;
    maxPoints: number;
    percent: number | null;
    unscoredCount: number;
    unansweredCount: number;
    skills: Array<{ skill: string; earned: number; available: number; percent: number | null }>;
  };
  integrity: {
    flags: Array<{ kind: string; label: string; questions: number[] }>;
    faceMonitoringAvailable: boolean;
    clean: boolean;
  };
  questions: QuestionDetail[];
};

export default function AssessmentResultClient({ assessmentId }: { assessmentId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [overrides, setOverrides] = useState<Record<string, number | null>>({});
  const [finalScore, setFinalScore] = useState<number | "">("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/recruiter/assessments/${assessmentId}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't load that assessment.");
        return;
      }
      setDetail(data);
      setNotes(data.assessment.reviewerNotes ?? "");
      // Seeded from the resolved total rather than left blank: the reviewer's
      // job is to confirm or adjust a number, not to add it up themselves.
      setFinalScore(data.assessment.score ?? data.summary.resolvedPoints);
      setOverrides({});
    } catch {
      setError("Couldn't load that assessment. Check your connection and reload.");
    } finally {
      setLoading(false);
    }
  }, [assessmentId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Recomputed locally as the reviewer edits, so the running total reflects
  // their overrides before anything is saved.
  function liveTotal(): number {
    if (!detail) return 0;
    return detail.questions.reduce((sum, q) => {
      const override = overrides[q.id];
      if (override !== undefined && override !== null) return sum + override;
      if (override === null) {
        // Explicitly cleared — fall back the same way the server does.
        if (q.answer?.pointsAwarded != null) return sum + q.answer.pointsAwarded;
        if (q.answer?.aiScore != null) return sum + q.answer.aiScore;
        return sum;
      }
      return sum + (q.resolvedPoints ?? 0);
    }, 0);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/recruiter/assessments/${assessmentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overrides: Object.entries(overrides).map(([questionId, score]) => ({ questionId, score })),
          score: finalScore === "" ? null : Number(finalScore),
          reviewerNotes: notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't save that review.");
        return;
      }
      setNotice(data.scored ? "Review saved and scored." : "Marks saved. No final score set yet.");
      await load();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <p className="text-sm text-ink/40 flex items-center gap-2 py-8">
        <Loader2 size={14} className="animate-spin" /> Loading...
      </p>
    );
  }

  if (!detail) {
    return (
      <div className="max-w-2xl">
        <div className="bg-coral/10 border border-coral/25 rounded-xl p-4 flex items-start gap-2">
          <ShieldAlert size={15} className="text-coral shrink-0 mt-0.5" />
          <p className="text-sm text-coral">{error ?? "That assessment couldn't be found."}</p>
        </div>
        <Link
          href="/recruiter/assessments"
          className="inline-flex items-center gap-1.5 text-sm text-ink/60 hover:text-ink mt-4"
        >
          <ArrowLeft size={14} /> Back to assessments
        </Link>
      </div>
    );
  }

  const { assessment, candidate, summary, integrity, questions } = detail;
  const notStarted = !assessment.startedAt;

  return (
    <div className="max-w-4xl">
      <Link
        href="/recruiter/assessments"
        className="inline-flex items-center gap-1.5 text-sm text-ink/55 hover:text-ink mb-4"
      >
        <ArrowLeft size={14} /> Assessments
      </Link>

      <div className="mb-5">
        <div className="flex items-center gap-2 flex-wrap mb-1">
          <h1 className="font-display text-2xl text-ink font-semibold">{candidate.candidateName}</h1>
          {assessment.selfRegistered ? (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-0.5 bg-ink/5 text-ink/55"
              title="Signed up through a shared link rather than being invited by name."
            >
              <UserCheck size={11} /> Self-registered
            </span>
          ) : null}
        </div>
        <p className="text-sm text-ink/55">
          {candidate.candidateEmail} &middot; {assessment.roleTitleAssessed} &middot; {assessment.title}
        </p>
        {assessment.selfRegistered ? (
          // Said once, plainly, where it affects a decision. The recruiter
          // may well know this person applied — but they should not assume
          // the address was verified, because it wasn't.
          <p className="text-xs text-ink/45 mt-1.5 leading-relaxed max-w-2xl">
            This candidate entered their own name and email on a shared link. We haven&apos;t verified
            that they control that address — match it against your own application records before acting
            on this result.
          </p>
        ) : null}
      </div>

      {notice ? (
        <div className="bg-sage/10 border border-sage/25 rounded-xl p-3.5 mb-5 flex items-start gap-2">
          <CheckCircle2 size={15} className="text-ink/60 shrink-0 mt-0.5" />
          <p className="text-sm text-ink/70">{notice}</p>
        </div>
      ) : null}

      {error ? (
        <div className="bg-coral/10 border border-coral/25 rounded-xl p-3.5 mb-5 flex items-start gap-2">
          <ShieldAlert size={15} className="text-coral shrink-0 mt-0.5" />
          <p className="text-sm text-coral">{error}</p>
        </div>
      ) : null}

      {notStarted ? (
        <div className="bg-white border border-line rounded-2xl p-6 text-center">
          <Clock size={20} className="text-ink/30 mx-auto mb-2.5" />
          <p className="text-sm font-semibold text-ink mb-1">They haven&apos;t started it yet</p>
          <p className="text-sm text-ink/55">
            {assessment.title} was sent but hasn&apos;t been opened. A reminder goes out automatically
            before the deadline.
          </p>
        </div>
      ) : (
        <>
          {/* Integrity FIRST — see the file header. */}
          <IntegrityPanel integrity={integrity} timedOut={assessment.timedOut} />

          <div className="bg-white border border-line rounded-2xl p-5 mb-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <p className="text-xs text-ink/45 mb-1">Marks so far</p>
                <p className="text-3xl font-semibold text-ink tabular-nums">
                  {liveTotal()}
                  <span className="text-xl text-ink/35">/{summary.maxPoints}</span>
                </p>
                {summary.unscoredCount > 0 ? (
                  <p className="text-xs text-gold-dark mt-1.5 flex items-center gap-1">
                    <AlertCircle size={11} /> {summary.unscoredCount}{" "}
                    {summary.unscoredCount === 1 ? "answer" : "answers"} still need marking
                  </p>
                ) : null}
              </div>
              <dl className="flex gap-6 text-sm">
                <div>
                  <dt className="text-xs text-ink/45">Auto-marked</dt>
                  <dd className="text-ink font-semibold tabular-nums">
                    {summary.autoPoints}/{summary.autoAvailable}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink/45">Unanswered</dt>
                  <dd className="text-ink font-semibold tabular-nums">{summary.unansweredCount}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink/45">Time allowed</dt>
                  <dd className="text-ink font-semibold">
                    {Math.round(assessment.totalSeconds / 60)} min
                    {/* Both numbers, never just the adjusted total: "everyone
                        got 30, this candidate was granted 40" is the
                        defensible record. */}
                    {assessment.extraTimeSeconds > 0 ? (
                      <span className="block text-[11px] font-normal text-ink/45">
                        {Math.round((assessment.durationSeconds ?? 0) / 60)} min standard +{" "}
                        {Math.round(assessment.extraTimeSeconds / 60)} granted
                      </span>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </div>

            {summary.skills.length > 0 ? (
              <div className="mt-5 pt-5 border-t border-line">
                <p className="text-xs font-semibold text-ink mb-3">By competency</p>
                <div className="space-y-2">
                  {summary.skills.map((s) => (
                    <div key={s.skill} className="flex items-center gap-3">
                      <span className="text-xs text-ink/60 w-48 shrink-0 truncate">{s.skill}</span>
                      <div className="flex-1 h-1.5 bg-line rounded-full overflow-hidden">
                        {s.percent !== null ? (
                          <div
                            className="h-full bg-ink/60 rounded-full"
                            style={{ width: `${s.percent}%` }}
                          />
                        ) : null}
                      </div>
                      <span className="text-xs text-ink/45 w-20 text-right tabular-nums shrink-0">
                        {s.percent === null ? "unmarked" : `${s.earned}/${s.available}`}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-ink/40 mt-3 leading-relaxed">
                  Each question declares the competency it tests, so a decision here can be traced back
                  to something the role requires.
                </p>
              </div>
            ) : null}
          </div>

          <h2 className="font-display text-lg text-ink font-semibold mb-3">Answers</h2>
          <div className="space-y-4 mb-6">
            {questions.map((q) => (
              <AnswerCard
                key={q.id}
                question={q}
                override={overrides[q.id]}
                onOverride={(score) => setOverrides((prev) => ({ ...prev, [q.id]: score }))}
              />
            ))}
          </div>

          <div className="bg-white border border-line rounded-2xl p-5">
            <h2 className="font-display text-lg text-ink font-semibold mb-1">Your decision</h2>
            <p className="text-sm text-ink/55 mb-4 leading-relaxed">
              The final score is yours. Auto-marking and the AI suggestions never write it — they give
              you a starting point.
            </p>

            <div className="flex items-end gap-4 mb-4">
              <div className="w-36">
                <label className="block text-xs font-semibold text-ink mb-1.5">
                  Final score (of {summary.maxPoints})
                </label>
                <input
                  type="number"
                  value={finalScore}
                  onChange={(e) => setFinalScore(e.target.value === "" ? "" : Number(e.target.value))}
                  min={0}
                  max={summary.maxPoints}
                  className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
                />
              </div>
              <button
                type="button"
                onClick={() => setFinalScore(liveTotal())}
                className="text-xs font-semibold text-ink/60 hover:text-ink underline pb-3"
              >
                Use {liveTotal()}
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-semibold text-ink mb-1.5">
                Notes <span className="text-ink/40 font-normal">— internal, never shown to the candidate</span>
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                maxLength={5000}
                className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => void save()}
                disabled={saving}
                className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90 disabled:opacity-50"
              >
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                {saving ? "Saving..." : "Save review"}
              </button>
              <Link
                href={`/recruiter/interview-invites/${candidate.id}`}
                className="text-sm font-semibold text-ink/65 hover:text-ink flex items-center gap-1.5"
              >
                <Eye size={14} /> Open their full profile
              </Link>
            </div>

            {assessment.scoredAt ? (
              <p className="text-xs text-ink/40 mt-3">
                Last scored {new Date(assessment.scoredAt).toLocaleString()}.
              </p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function IntegrityPanel({
  integrity,
  timedOut,
}: {
  integrity: Detail["integrity"];
  timedOut: boolean;
}) {
  // Three genuinely different states, which must never render the same way.
  const unmonitored = !integrity.faceMonitoringAvailable && integrity.flags.length === 0;

  return (
    <div
      className={`border rounded-2xl p-5 mb-5 ${
        integrity.clean ? "bg-sage/5 border-sage/25" : "bg-white border-line"
      }`}
    >
      <p className="text-xs font-semibold text-ink mb-2.5">While they were taking it</p>

      {integrity.clean ? (
        <p className="text-sm text-ink/70 flex items-start gap-2">
          <CheckCircle2 size={15} className="text-sage shrink-0 mt-0.5" />
          Nothing worth flagging. Presence monitoring was working throughout.
        </p>
      ) : (
        <ul className="space-y-2">
          {integrity.flags.map((flag, i) => (
            <li key={i} className="text-sm text-ink/70 flex items-start gap-2">
              {flag.kind === "RAN_OUT_OF_TIME" ? (
                <Clock size={15} className="text-ink/40 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={15} className="text-gold-dark shrink-0 mt-0.5" />
              )}
              {flag.label}
            </li>
          ))}
          {unmonitored ? (
            <li className="text-sm text-ink/70 flex items-start gap-2">
              <AlertCircle size={15} className="text-ink/35 shrink-0 mt-0.5" />
              Presence wasn&apos;t monitored — their browser doesn&apos;t support it, or they declined
              the camera. This is not the same as a clean result.
            </li>
          ) : null}
        </ul>
      )}

      {!integrity.faceMonitoringAvailable && integrity.flags.length > 0 ? (
        <p className="text-sm text-ink/70 flex items-start gap-2 mt-2">
          <AlertCircle size={15} className="text-ink/35 shrink-0 mt-0.5" />
          Presence wasn&apos;t monitored during this assessment.
        </p>
      ) : null}

      {/* Stated every time, not only when something is flagged. These
          signals are observations with innocent explanations, they are
          client-reported and defeatable, and a reviewer reading a flag needs
          both facts in front of them. */}
      <p className="text-xs text-ink/45 mt-3.5 leading-relaxed">
        These are observations, not conclusions — every one of them has an ordinary explanation (a
        notification, a draft written elsewhere, poor lighting). They&apos;re reported by the
        candidate&apos;s browser, so they can be circumvented, and they are not a score.
        {timedOut ? " This candidate's time ran out before they submitted." : ""}
      </p>
    </div>
  );
}

function AnswerCard({
  question,
  override,
  onOverride,
}: {
  question: QuestionDetail;
  override: number | null | undefined;
  onOverride: (score: number | null) => void;
}) {
  const a = question.answer;
  const answered = Boolean(a && (a.selectedOptions.length > 0 || (a.responseText ?? "").trim()));
  const effective = override !== undefined ? override : question.resolvedPoints;

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="text-xs text-ink/45">
            Question {question.order} &middot; {question.typeLabel}
            {question.skill ? <> &middot; {question.skill}</> : null}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {a && a.timeSpentMs > 0 ? (
            <span className="text-xs text-ink/35">{Math.round(a.timeSpentMs / 1000)}s</span>
          ) : null}
          <span className="text-xs text-ink/40">of {question.points}</span>
        </div>
      </div>

      <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap mb-3">{question.prompt}</p>

      {question.codeSnippet ? (
        <pre className="bg-ink text-white/90 text-xs rounded-xl p-3.5 mb-3 overflow-x-auto">
          <code>{question.codeSnippet}</code>
        </pre>
      ) : null}

      {!answered ? (
        <p className="text-sm text-ink/45 italic mb-3">Not answered.</p>
      ) : question.options.length > 0 ? (
        <div className="space-y-1.5 mb-3">
          {question.options.map((option, i) => {
            const picked = a?.selectedOptions.includes(i) ?? false;
            const correct = question.correctOptions.includes(i);
            return (
              <div
                key={i}
                className={`flex items-start gap-2 text-sm rounded-lg px-3 py-2 border ${
                  picked && correct
                    ? "border-sage/40 bg-sage/5"
                    : picked
                      ? "border-coral/30 bg-coral/5"
                      : correct
                        ? "border-sage/25 bg-sage/[0.02]"
                        : "border-line"
                }`}
              >
                {picked && correct ? (
                  <CheckCircle2 size={14} className="text-sage shrink-0 mt-0.5" />
                ) : picked ? (
                  <XCircle size={14} className="text-coral shrink-0 mt-0.5" />
                ) : correct ? (
                  <CheckCircle2 size={14} className="text-sage/50 shrink-0 mt-0.5" />
                ) : (
                  <span className="w-3.5 shrink-0" />
                )}
                <span className={picked ? "text-ink" : "text-ink/50"}>{option}</span>
                {correct && !picked ? (
                  <span className="text-xs text-ink/40 ml-auto shrink-0">correct answer</span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-paper border border-line rounded-xl p-3.5 mb-3">
          <p className="text-sm text-ink/80 leading-relaxed whitespace-pre-wrap">{a?.responseText}</p>
        </div>
      )}

      {question.rubric ? (
        <details className="mb-3">
          <summary className="text-xs font-semibold text-ink/60 cursor-pointer hover:text-ink">
            Rubric and model answer
          </summary>
          <div className="mt-2 space-y-2">
            <p className="text-xs text-ink/65 leading-relaxed whitespace-pre-wrap bg-paper border border-line rounded-lg p-3">
              {question.rubric}
            </p>
            {question.expectedAnswer ? (
              <p className="text-xs text-ink/65 leading-relaxed whitespace-pre-wrap bg-paper border border-line rounded-lg p-3">
                {question.expectedAnswer}
              </p>
            ) : null}
          </div>
        </details>
      ) : question.expectedAnswer ? (
        <details className="mb-3">
          <summary className="text-xs font-semibold text-ink/60 cursor-pointer hover:text-ink">
            Why that&apos;s the answer
          </summary>
          <p className="text-xs text-ink/65 leading-relaxed whitespace-pre-wrap bg-paper border border-line rounded-lg p-3 mt-2">
            {question.expectedAnswer}
          </p>
        </details>
      ) : null}

      {/* The AI's suggestion is labelled as one, with its reasoning, and sits
          visually apart from the marks. It is never presented as the score. */}
      {a?.aiScore != null ? (
        <div className="border border-line rounded-xl p-3 mb-3">
          <p className="text-xs font-semibold text-ink/60 flex items-center gap-1.5 mb-1">
            <Bot size={12} /> AI suggestion: {a.aiScore} of {question.points}
          </p>
          {a.aiNotes ? <p className="text-xs text-ink/60 leading-relaxed">{a.aiNotes}</p> : null}
          <p className="text-[11px] text-ink/40 mt-1.5">
            A suggestion only. Your mark below is what counts.
          </p>
        </div>
      ) : null}

      <div className="flex items-center gap-3 pt-3 border-t border-line">
        <label className="text-xs font-semibold text-ink">Your mark</label>
        <input
          type="number"
          value={override !== undefined ? (override ?? "") : (question.resolvedPoints ?? "")}
          onChange={(e) => onOverride(e.target.value === "" ? null : Number(e.target.value))}
          min={0}
          max={question.points}
          className="w-20 border border-line rounded-lg px-2.5 py-1.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 tabular-nums"
        />
        <span className="text-xs text-ink/40">of {question.points}</span>

        {/* Where the current number came from, so a reviewer never has to
            guess whether they are looking at a machine's mark, a model's
            guess, or their own earlier decision. */}
        <span className="text-xs text-ink/40 ml-auto">
          {override !== undefined
            ? override === null
              ? "cleared"
              : "your mark"
            : question.scoreSource === "OVERRIDE"
              ? "your mark"
              : question.scoreSource === "AUTO"
                ? "auto-marked"
                : question.scoreSource === "AI"
                  ? "from the AI suggestion"
                  : "not marked yet"}
        </span>
      </div>
      {effective === null ? (
        <p className="text-xs text-gold-dark mt-2 flex items-center gap-1">
          <AlertCircle size={11} /> Needs a mark.
        </p>
      ) : null}
    </div>
  );
}
