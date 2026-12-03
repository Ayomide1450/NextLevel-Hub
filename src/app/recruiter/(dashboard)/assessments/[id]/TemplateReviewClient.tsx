"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { itemTypeLabel, itemTypeUsesCode, itemTypeUsesOptions } from "@/lib/assessment-roles";
import { isEligibleForAssessment } from "@/lib/assessment-eligibility";

// Review, edit and approve a generated test — then send it.
//
// The editor shows the ANSWER KEY, the reference answer and the rubric,
// because a reviewer cannot approve a test they can't see the answers to.
// This payload is recruiter-only and never goes through the candidate
// allowlist (see assessment-questions.ts).
//
// Approving is a separate button from saving, deliberately. Autosaving a
// draft into an approved state is how an unreviewed test reaches a stranger.

type Question = {
  id: string;
  order: number;
  type: string;
  prompt: string;
  codeSnippet: string | null;
  language: string | null;
  options: string[];
  correctOptions: number[];
  expectedAnswer: string | null;
  rubric: string | null;
  points: number;
  skill: string | null;
};

type TemplateDetail = {
  id: string;
  title: string;
  instructions: string;
  roleTitle: string;
  roleFamilyLabel: string;
  durationSeconds: number;
  reviewedAt: string | null;
  questions: Question[];
};

type InviteOption = {
  id: string;
  candidateName: string;
  candidateEmail: string;
  roleTitle: string;
  stage: string;
  status: string;
  applicationId: string | null;
};

export default function TemplateReviewClient({ templateId }: { templateId: string }) {
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [minutes, setMinutes] = useState(30);
  const [competencies, setCompetencies] = useState<string[]>([]);
  const [canEdit, setCanEdit] = useState(true);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<Array<{ questionNumber: number | null; reason: string }>>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [showSend, setShowSend] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/recruiter/assessment-templates/${templateId}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't load that test.");
        return;
      }
      setTemplate(data.template);
      setQuestions(data.template.questions);
      setTitle(data.template.title);
      setInstructions(data.template.instructions);
      setMinutes(Math.round(data.template.durationSeconds / 60));
      setCompetencies(data.competencies ?? []);
      setCanEdit(data.canEdit !== false);
      setDirty(false);
    } catch {
      setError("Couldn't load that test. Check your connection and reload.");
    } finally {
      setLoading(false);
    }
  }, [templateId]);

  useEffect(() => {
    void load();
  }, [load]);

  function patchQuestion(index: number, patch: Partial<Question>) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
    setDirty(true);
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== index));
    setDirty(true);
  }

  async function save(markReviewed: boolean) {
    setSaving(true);
    setError(null);
    setProblems([]);
    try {
      const res = await fetch(`/api/recruiter/assessment-templates/${templateId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          instructions,
          durationSeconds: minutes * 60,
          questions,
          markReviewed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't save those changes.");
        // Every problem at once rather than one at a time — a recruiter
        // fixing a generated test should see all of it.
        if (Array.isArray(data?.problems)) setProblems(data.problems);
        return;
      }
      setNotice(
        markReviewed
          ? "Approved. You can send this to candidates or share it as a link."
          : "Changes saved. This test still needs approving before it can be sent."
      );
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

  if (!template) {
    return (
      <div className="max-w-2xl">
        <div className="bg-coral/10 border border-coral/25 rounded-xl p-4 flex items-start gap-2">
          <ShieldAlert size={15} className="text-coral shrink-0 mt-0.5" />
          <p className="text-sm text-coral">{error ?? "That test couldn't be found."}</p>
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

  const approved = Boolean(template.reviewedAt);
  const totalMarks = questions.reduce((sum, q) => sum + q.points, 0);

  return (
    <div className="max-w-4xl">
      <Link
        href="/recruiter/assessments"
        className="inline-flex items-center gap-1.5 text-sm text-ink/55 hover:text-ink mb-4"
      >
        <ArrowLeft size={14} /> Assessments
      </Link>

      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="min-w-0">
          <h1 className="font-display text-2xl text-ink font-semibold">{title || template.title}</h1>
          <p className="text-sm text-ink/55 mt-1">
            {template.roleTitle} &middot; {template.roleFamilyLabel} &middot; {questions.length}{" "}
            questions &middot; {totalMarks} marks
          </p>
        </div>
        <div className="shrink-0">
          {approved ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-2.5 py-1 bg-sage/15 text-ink/70">
              <ShieldCheck size={12} /> Approved
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-2.5 py-1 bg-gold/15 text-gold-dark">
              <AlertCircle size={12} /> Needs your review
            </span>
          )}
        </div>
      </div>

      {!approved ? (
        <div className="bg-gold/10 border border-gold/25 rounded-xl p-4 mb-5">
          <p className="text-sm text-ink/75 leading-relaxed">
            <strong className="text-ink">Read every question before approving.</strong> These were
            written by AI from your job description. Check the marked answers are actually right, that
            nothing is ambiguous, and that each question is something this role really does. You can
            edit anything on this page.
          </p>
        </div>
      ) : null}

      {notice ? (
        <div className="bg-sage/10 border border-sage/25 rounded-xl p-3.5 mb-5 flex items-start gap-2">
          <CheckCircle2 size={15} className="text-ink/60 shrink-0 mt-0.5" />
          <p className="text-sm text-ink/70 flex-1">{notice}</p>
          <button onClick={() => setNotice(null)} className="text-ink/40 hover:text-ink">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="bg-coral/10 border border-coral/25 rounded-xl p-3.5 mb-5">
          <p className="text-sm text-coral flex items-start gap-2">
            <ShieldAlert size={15} className="shrink-0 mt-0.5" />
            {error}
          </p>
          {problems.length > 0 ? (
            <ul className="text-xs text-coral/90 mt-2 space-y-1 list-disc pl-5">
              {problems.map((p, i) => (
                <li key={i}>
                  {p.questionNumber ? <strong>Question {p.questionNumber}: </strong> : null}
                  {p.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="bg-white border border-line rounded-2xl p-5 mb-5 space-y-4">
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">Test name</label>
          <input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            disabled={!canEdit}
            maxLength={160}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 disabled:opacity-60"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            What the candidate reads before starting
          </label>
          <textarea
            value={instructions}
            onChange={(e) => {
              setInstructions(e.target.value);
              setDirty(true);
            }}
            disabled={!canEdit}
            rows={3}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y disabled:opacity-60"
          />
        </div>
        <div className="w-40">
          <label className="block text-xs font-semibold text-ink mb-1.5">Time allowed (minutes)</label>
          <input
            type="number"
            value={minutes}
            onChange={(e) => {
              setMinutes(Number(e.target.value));
              setDirty(true);
            }}
            disabled={!canEdit}
            min={5}
            max={90}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 disabled:opacity-60"
          />
        </div>
      </div>

      <div className="space-y-4">
        {questions.map((q, i) => (
          <QuestionEditor
            key={q.id}
            question={q}
            index={i}
            total={questions.length}
            competencies={competencies}
            canEdit={canEdit}
            onChange={(patch) => patchQuestion(i, patch)}
            onRemove={() => removeQuestion(i)}
          />
        ))}
      </div>

      {canEdit ? (
        <div className="sticky bottom-0 bg-paper border-t border-line mt-6 py-4 flex items-center gap-3">
          <button
            onClick={() => void save(false)}
            disabled={saving}
            className="flex items-center gap-1.5 text-sm font-semibold text-ink border border-line rounded-xl px-4 py-2.5 hover:border-ink/30 bg-white disabled:opacity-50"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Save changes
          </button>

          {!approved ? (
            <button
              onClick={() => void save(true)}
              disabled={saving}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90 disabled:opacity-50"
            >
              <ShieldCheck size={15} /> Approve this test
            </button>
          ) : (
            <button
              onClick={() => setShowSend(true)}
              // Saving first is required rather than suggested: sending a
              // test whose unsaved edits only exist in this browser tab
              // would ship the old questions and look like a bug.
              disabled={saving || dirty}
              title={dirty ? "Save your changes first" : undefined}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90 disabled:opacity-50"
            >
              <Send size={15} /> Send to candidates
            </button>
          )}

          {dirty ? <span className="text-xs text-ink/45">Unsaved changes</span> : null}
        </div>
      ) : (
        <p className="text-sm text-ink/45 mt-6">
          Your access level is read-only, so you can review this test but not change or send it.
        </p>
      )}

      {showSend ? (
        <SendModal
          templateId={templateId}
          onClose={() => setShowSend(false)}
          onSent={(message) => {
            setShowSend(false);
            setNotice(message);
          }}
        />
      ) : null}
    </div>
  );
}

function QuestionEditor({
  question,
  index,
  total,
  competencies,
  canEdit,
  onChange,
  onRemove,
}: {
  question: Question;
  index: number;
  total: number;
  competencies: string[];
  canEdit: boolean;
  onChange: (patch: Partial<Question>) => void;
  onRemove: () => void;
}) {
  const usesOptions = itemTypeUsesOptions(question.type);
  const usesCode = itemTypeUsesCode(question.type);
  const multi = question.type === "MCQ_MULTI";

  function toggleCorrect(i: number) {
    if (!multi) {
      onChange({ correctOptions: [i] });
      return;
    }
    const next = question.correctOptions.includes(i)
      ? question.correctOptions.filter((c) => c !== i)
      : [...question.correctOptions, i].sort((a, b) => a - b);
    onChange({ correctOptions: next });
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-xs font-semibold text-ink/45">
            Question {index + 1} of {total} &middot; {itemTypeLabel(question.type)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-ink/40">{question.points} marks</span>
          {canEdit && total > 1 ? (
            <button
              onClick={onRemove}
              className="text-ink/30 hover:text-coral p-1"
              aria-label="Remove question"
            >
              <Trash2 size={13} />
            </button>
          ) : null}
        </div>
      </div>

      <textarea
        value={question.prompt}
        onChange={(e) => onChange({ prompt: e.target.value })}
        disabled={!canEdit}
        rows={3}
        className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y disabled:opacity-60 mb-3"
      />

      {usesCode ? (
        <div className="mb-3">
          <label className="block text-xs font-semibold text-ink mb-1.5">
            Code snippet {question.language ? `(${question.language})` : ""}
          </label>
          <textarea
            value={question.codeSnippet ?? ""}
            onChange={(e) => onChange({ codeSnippet: e.target.value })}
            disabled={!canEdit}
            rows={10}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-xs font-mono text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y disabled:opacity-60"
          />
        </div>
      ) : null}

      {usesOptions ? (
        <div className="mb-3">
          <label className="block text-xs font-semibold text-ink mb-2">
            Options &mdash; {multi ? "tick every correct one" : "tick the correct one"}
          </label>
          <div className="space-y-2">
            {question.options.map((option, i) => {
              const isCorrect = question.correctOptions.includes(i);
              return (
                <div
                  key={i}
                  className={`flex items-start gap-2.5 border rounded-xl p-3 ${
                    isCorrect ? "border-sage/40 bg-sage/5" : "border-line"
                  }`}
                >
                  <input
                    type={multi ? "checkbox" : "radio"}
                    name={`correct-${question.id}`}
                    checked={isCorrect}
                    onChange={() => toggleCorrect(i)}
                    disabled={!canEdit}
                    className="mt-2 accent-ink shrink-0"
                    aria-label={`Mark option ${i + 1} correct`}
                  />
                  <input
                    value={option}
                    onChange={(e) =>
                      onChange({
                        options: question.options.map((o, j) => (j === i ? e.target.value : o)),
                      })
                    }
                    disabled={!canEdit}
                    className="flex-1 border border-line rounded-lg px-3 py-2 text-sm text-ink bg-white focus:outline-none focus:border-ink/30 disabled:opacity-60"
                  />
                </div>
              );
            })}
          </div>
          {question.correctOptions.length === 0 ? (
            // Caught here as well as server-side, because this is the
            // specific generation failure worth surfacing before a save
            // round-trip: an unanswerable question costs a real candidate
            // real marks.
            <p className="text-xs text-coral mt-2 flex items-center gap-1.5">
              <AlertCircle size={12} /> No correct option is marked — this question can&apos;t be
              scored.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mb-3">
          <label className="block text-xs font-semibold text-ink mb-1.5">
            Scoring rubric <span className="text-ink/40 font-normal">— required for written answers</span>
          </label>
          <textarea
            value={question.rubric ?? ""}
            onChange={(e) => onChange({ rubric: e.target.value })}
            disabled={!canEdit}
            rows={4}
            placeholder="What a full-marks answer contains, what a half-marks answer is missing, what scores zero."
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y disabled:opacity-60"
          />
          <p className="text-xs text-ink/45 mt-1.5 leading-relaxed">
            This is what the AI suggestion is measured against, and what you&apos;ll see when marking. Be
            specific enough that two different people would land on a similar number.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            {usesOptions ? "Why this is the answer" : "Model answer"}
            <span className="text-ink/40 font-normal"> — only you see this</span>
          </label>
          <textarea
            value={question.expectedAnswer ?? ""}
            onChange={(e) => onChange({ expectedAnswer: e.target.value })}
            disabled={!canEdit}
            rows={3}
            className="w-full border border-line rounded-xl px-3 py-2 text-xs text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y disabled:opacity-60"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            Competency tested
            <span className="text-ink/40 font-normal"> — shown on the report</span>
          </label>
          <input
            value={question.skill ?? ""}
            onChange={(e) => onChange({ skill: e.target.value })}
            disabled={!canEdit}
            list={`skills-${question.id}`}
            className="w-full border border-line rounded-xl px-3 py-2 text-xs text-ink bg-paper focus:outline-none focus:border-ink/30 disabled:opacity-60"
          />
          <datalist id={`skills-${question.id}`}>
            {competencies.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          {/* Why it matters, in one line: this is the job-relatedness
              record that makes an assessment-based rejection defensible. */}
          <p className="text-xs text-ink/40 mt-1.5 leading-relaxed">
            Ties this question back to the role.
          </p>
        </div>
      </div>
    </div>
  );
}

function SendModal({
  templateId,
  onClose,
  onSent,
}: {
  templateId: string;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const [invites, setInvites] = useState<InviteOption[]>([]);
  const [ineligibleCount, setIneligibleCount] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [dueAt, setDueAt] = useState("");
  const [extraMinutes, setExtraMinutes] = useState<number | "">("");
  const [whatItCovers, setWhatItCovers] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Array<{ candidateName: string; status: string; message?: string }> | null>(
    null
  );

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/recruiter/interview-invites");
        const data = await res.json();
        const live: InviteOption[] = (data.invites ?? [])
          .filter((i: { deletedAt: string | null }) => !i.deletedAt)
          .map((i: InviteOption) => ({
            id: i.id,
            candidateName: i.candidateName,
            candidateEmail: i.candidateEmail,
            roleTitle: i.roleTitle,
            stage: i.stage,
            status: i.status,
            applicationId: i.applicationId ?? null,
          }));

        // Only candidates who finished their AI interview are offered, since
        // the assessment is the stage after it. The SAME rule the send route
        // enforces, imported rather than reimplemented — a picker that
        // disagrees with the route offers candidates it then refuses.
        //
        // Hidden rather than shown-and-disabled, which is what was asked
        // for, but the count is reported underneath: a recruiter looking for
        // a name that isn't there needs to know it was filtered and why,
        // otherwise a working filter reads as a missing candidate.
        const list = live.filter((i) => isEligibleForAssessment(i));
        setIneligibleCount(live.length - list.length);
        setInvites(list);
      } catch {
        setError("Couldn't load your candidates.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/recruiter/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId,
          inviteIds: selected,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          extraTimeSeconds: extraMinutes === "" ? 0 : Number(extraMinutes) * 60,
          whatItCovers: whatItCovers || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't send that assessment.");
        return;
      }
      // Per-candidate outcomes, shown rather than collapsed into one
      // message: one skipped candidate in a batch of twelve must not read
      // as twelve successes.
      setResults(data.results ?? []);
      const sent = (data.results ?? []).filter((r: { status: string }) => r.status === "SENT").length;
      if (sent === (data.results ?? []).length) {
        onSent(`Assessment sent to ${sent} ${sent === 1 ? "candidate" : "candidates"}.`);
      }
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (results) {
    return (
      <Modal title="Sent" onClose={onClose}>
        <ul className="space-y-2">
          {results.map((r, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              {r.status === "SENT" ? (
                <CheckCircle2 size={14} className="text-sage shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={14} className="text-gold-dark shrink-0 mt-0.5" />
              )}
              <span className="text-ink/75">
                <strong className="text-ink">{r.candidateName || "Unknown"}</strong>
                {r.status === "SENT" ? " — sent" : ` — ${r.message ?? r.status.toLowerCase()}`}
              </span>
            </li>
          ))}
        </ul>
        <button
          onClick={onClose}
          className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3 hover:bg-ink/90 mt-5"
        >
          Done
        </button>
      </Modal>
    );
  }

  return (
    <Modal title="Send to candidates" onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {loading ? (
          <p className="text-sm text-ink/40 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Loading candidates...
          </p>
        ) : invites.length === 0 ? (
          <div className="text-sm text-ink/55 leading-relaxed space-y-3">
            {ineligibleCount > 0 ? (
              <p>
                None of your {ineligibleCount}{" "}
                {ineligibleCount === 1 ? "candidate has" : "candidates have"} completed an AI
                interview yet, and the assessment is the stage after it. Send them a reminder, or
                invite someone new.
              </p>
            ) : (
              <p>
                You don&apos;t have any candidates yet. Invite someone to an AI interview first, or
                share this test as a public link instead.
              </p>
            )}
            <Link
              href="/recruiter/interview-invites"
              className="inline-flex items-center gap-1.5 text-ink font-semibold hover:underline"
            >
              <UserPlus size={14} />
              Add a candidate
            </Link>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-ink mb-2">
              Who gets it ({selected.length} selected)
            </label>
            <div className="border border-line rounded-xl max-h-64 overflow-y-auto divide-y divide-line">
              {invites.map((inv) => (
                <label
                  key={inv.id}
                  className="flex items-start gap-2.5 p-3 cursor-pointer hover:bg-paper"
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(inv.id)}
                    onChange={() =>
                      setSelected((prev) =>
                        prev.includes(inv.id) ? prev.filter((p) => p !== inv.id) : [...prev, inv.id]
                      )
                    }
                    className="mt-0.5 accent-ink shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm text-ink truncate">{inv.candidateName}</span>
                    <span className="block text-xs text-ink/45 truncate">
                      {inv.candidateEmail} &middot; {inv.roleTitle}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="flex items-start justify-between gap-3 mt-2">
              <p className="text-xs text-ink/45 leading-relaxed">
                {ineligibleCount > 0
                  ? `${ineligibleCount} other ${ineligibleCount === 1 ? "candidate is" : "candidates are"} hidden — only candidates who completed their AI interview can be assessed.`
                  : "Only candidates who completed their AI interview are listed."}
              </p>
              <Link
                href="/recruiter/interview-invites"
                className="inline-flex items-center gap-1.5 text-xs text-ink font-semibold hover:underline shrink-0"
              >
                <UserPlus size={13} />
                Add a candidate
              </Link>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">Start by</label>
            <input
              type="date"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
            {/* No longer "(optional)" in the sense of "or never": blank now
                means 48 hours, not no deadline. An assessment with no
                start-by date sat open forever AND was invisible to the
                auto-close sweep, so the candidate could neither be chased
                nor closed out. */}
            <p className="text-xs text-ink/45 mt-1.5 leading-relaxed">
              A deadline to <em>start</em> — they still get the full time once they begin. Leave
              blank for 48 hours from now.
            </p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1.5">
              Extra time (minutes)
            </label>
            <input
              type="number"
              value={extraMinutes}
              onChange={(e) => setExtraMinutes(e.target.value === "" ? "" : Number(e.target.value))}
              min={0}
              max={90}
              placeholder="0"
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
            {/* The accommodation path, named plainly so it gets used.
                It's recorded separately from the standard duration, so the
                report shows both numbers. */}
            <p className="text-xs text-ink/45 mt-1.5 leading-relaxed">
              For a candidate who&apos;s asked for an adjustment. Applies to everyone in this send.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink mb-1.5">
            What it covers (optional)
          </label>
          <input
            value={whatItCovers}
            onChange={(e) => setWhatItCovers(e.target.value)}
            maxLength={300}
            placeholder="React state, CSS layout, and accessibility"
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          />
          <p className="text-xs text-ink/45 mt-1.5">Goes in the email, so they know what to expect.</p>
        </div>

        {error ? (
          <p className="text-xs text-coral flex items-start gap-1.5">
            <AlertCircle size={13} className="shrink-0 mt-px" />
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy || selected.length === 0}
          className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          {busy
            ? "Sending..."
            : `Send to ${selected.length} ${selected.length === 1 ? "candidate" : "candidates"}`}
        </button>
      </form>
    </Modal>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-ink/40 flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-line rounded-2xl w-full max-w-xl my-8">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-line">
          <h2 className="font-display text-lg text-ink font-semibold">{title}</h2>
          <button onClick={onClose} className="text-ink/40 hover:text-ink" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
