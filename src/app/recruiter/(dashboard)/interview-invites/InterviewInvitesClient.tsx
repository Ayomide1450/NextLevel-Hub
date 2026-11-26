"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Video, Plus, Loader2, ShieldAlert, ChevronRight, Mail, X } from "lucide-react";

type Invite = {
  id: string;
  candidateName: string;
  candidateEmail: string;
  roleTitle: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  startedAt: string | null;
  emailSentAt: string | null;
  session: { id: string; status: string; overallScore: number | null; completedAt: string | null } | null;
};

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-ink/5 text-ink/60",
  STARTED: "bg-gold/15 text-gold-deep",
  COMPLETED: "bg-sage/15 text-sage",
  EXPIRED: "bg-ink/5 text-ink/40",
  REVOKED: "bg-coral/10 text-coral",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Not started",
  STARTED: "In progress",
  COMPLETED: "Complete",
  EXPIRED: "Expired",
  REVOKED: "Revoked",
};

export default function InterviewInvitesClient() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => {
    fetch("/api/recruiter/interview-invites")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Couldn't load your invites.");
        return data.invites as Invite[];
      })
      .then(setInvites)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Something went wrong."));
  }, []);

  useEffect(load, [load]);

  return (
    <div className="max-w-4xl">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-2">
        <div>
          <h1 className="font-display text-2xl text-ink font-semibold mb-1">AI Interviews</h1>
          <p className="text-ink/65 text-sm max-w-xl">
            Invite anyone to a role-specific AI interview — they don&apos;t need a NextLevel Hub account. Useful when you
            found the candidate somewhere else and just want them screened.
          </p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl shrink-0"
          >
            <Plus size={15} /> Invite a candidate
          </button>
        )}
      </div>

      {showForm && (
        <NewInviteForm
          onCancel={() => setShowForm(false)}
          onCreated={() => {
            setShowForm(false);
            setInvites(null);
            load();
          }}
        />
      )}

      {loadError && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 text-sm mt-6">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {loadError}
        </div>
      )}

      {!invites && !loadError && <p className="text-sm text-ink/40 mt-8">Loading...</p>}

      {invites && invites.length === 0 && !showForm && (
        <div className="bg-white border border-line rounded-2xl p-10 text-center mt-6">
          <Video size={22} className="text-ink/25 mx-auto mb-3" />
          <p className="font-display text-lg text-ink font-semibold mb-1.5">No interviews yet</p>
          <p className="text-sm text-ink/60 max-w-md mx-auto">
            Invite a candidate and we&apos;ll email them a link. They answer questions built from your job description,
            on camera, and you get a transcript, scores, and the recordings.
          </p>
        </div>
      )}

      {invites && invites.length > 0 && (
        <div className="mt-6 bg-white border border-line rounded-2xl divide-y divide-line">
          {invites.map((invite) => (
            <Link
              key={invite.id}
              href={`/recruiter/interview-invites/${invite.id}`}
              className="flex items-center gap-4 px-5 py-4 hover:bg-muted/50 transition-colors first:rounded-t-2xl last:rounded-b-2xl"
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink text-sm truncate">{invite.candidateName}</p>
                <p className="text-xs text-ink/50 truncate">
                  {invite.roleTitle} · {invite.candidateEmail}
                </p>
              </div>

              {/* Only shown once complete — a score mid-interview would be a
                  partial judgement, and there isn't one until the report
                  is generated anyway. */}
              {invite.status === "COMPLETED" && invite.session?.overallScore !== null && invite.session && (
                <span className="font-mono text-sm font-semibold text-ink shrink-0">{invite.session.overallScore}/100</span>
              )}

              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-lg shrink-0 ${STATUS_STYLES[invite.status] ?? "bg-ink/5 text-ink/50"}`}
              >
                {STATUS_LABELS[invite.status] ?? invite.status}
              </span>

              <ChevronRight size={16} className="text-ink/25 shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

const QUESTION_COUNTS = [4, 6, 8];
const EXPERIENCE_LEVELS = [
  { value: "entry", label: "Entry level" },
  { value: "mid", label: "Mid level" },
  { value: "senior", label: "Senior" },
];
const DIFFICULTIES = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

function NewInviteForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: () => void }) {
  const [candidateName, setCandidateName] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidatePhone, setCandidatePhone] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("mid");
  const [difficulty, setDifficulty] = useState("medium");
  const [targetQuestions, setTargetQuestions] = useState(6);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");

    try {
      const res = await fetch("/api/recruiter/interview-invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidateName,
          candidateEmail,
          candidatePhone: candidatePhone || undefined,
          roleTitle,
          jobDescription,
          experienceLevel,
          difficulty,
          targetQuestions,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't send that invite.");
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setSubmitting(false);
    }
  }

  const jdShort = jobDescription.trim().length > 0 && jobDescription.trim().length < 120;

  return (
    <form onSubmit={submit} className="bg-white border border-line rounded-2xl p-6 mt-6">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-lg text-ink font-semibold">Invite a candidate</h2>
          <p className="text-xs text-ink/50 mt-0.5">We&apos;ll email them a link and a 6-digit code.</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Cancel" className="text-ink/40 hover:text-ink/70 shrink-0">
          <X size={18} />
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-4">
        <Field label="Candidate name" required>
          <input
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
            required
            maxLength={120}
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
          />
        </Field>
        <Field label="Candidate email" required>
          <input
            type="email"
            value={candidateEmail}
            onChange={(e) => setCandidateEmail(e.target.value)}
            required
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
          />
        </Field>
      </div>

      <div className="grid sm:grid-cols-2 gap-4 mb-4">
        <Field label="Candidate phone" hint="Optional">
          <input
            type="tel"
            value={candidatePhone}
            onChange={(e) => setCandidatePhone(e.target.value)}
            maxLength={40}
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
          />
        </Field>
        <Field label="Role title" required>
          <input
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            required
            maxLength={200}
            placeholder="e.g. Senior Backend Engineer"
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
          />
        </Field>
      </div>

      <Field
        label="Job description"
        required
        hint="Every question is built from this — paste the real thing, not a summary"
      >
        <textarea
          value={jobDescription}
          onChange={(e) => setJobDescription(e.target.value)}
          required
          rows={8}
          maxLength={6000}
          placeholder="Paste the responsibilities, required skills, and seniority for this role..."
          className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold resize-y"
        />
        <div className="flex items-center justify-between mt-1.5">
          {jdShort ? (
            <span className="text-xs text-coral">A short paragraph at minimum — otherwise the questions come out generic.</span>
          ) : (
            <span />
          )}
          <span className="text-xs text-ink/35 shrink-0">{jobDescription.length}/6000</span>
        </div>
      </Field>

      <div className="grid sm:grid-cols-3 gap-4 mt-4 mb-5">
        <Field label="Experience level">
          <select
            value={experienceLevel}
            onChange={(e) => setExperienceLevel(e.target.value)}
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold bg-white"
          >
            {EXPERIENCE_LEVELS.map((l) => (
              <option key={l.value} value={l.value}>{l.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Difficulty">
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold bg-white"
          >
            {DIFFICULTIES.map((d) => (
              <option key={d.value} value={d.value}>{d.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Questions">
          <select
            value={targetQuestions}
            onChange={(e) => setTargetQuestions(Number(e.target.value))}
            className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold bg-white"
          >
            {QUESTION_COUNTS.map((n) => (
              <option key={n} value={n}>{n} questions</option>
            ))}
          </select>
        </Field>
      </div>

      {error && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-lg px-3.5 py-2.5 text-sm mb-4">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {error}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="submit"
          disabled={submitting}
          className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-50"
        >
          {submitting ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />}
          {submitting ? "Sending..." : "Send invite"}
        </button>
        <button type="button" onClick={onCancel} className="text-sm font-semibold text-ink/50 hover:text-ink/80">
          Cancel
        </button>
      </div>

      <p className="text-xs text-ink/45 leading-relaxed mt-4">
        The candidate is told up front that their camera stays on, that each answer is recorded, and that the recordings
        and transcript are shared with you.
      </p>
    </form>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-semibold text-ink mb-1.5">
        {label}
        {required && <span className="text-coral ml-0.5">*</span>}
        {hint && <span className="font-normal text-ink/45 ml-1.5 text-xs">{hint}</span>}
      </label>
      {children}
    </div>
  );
}
