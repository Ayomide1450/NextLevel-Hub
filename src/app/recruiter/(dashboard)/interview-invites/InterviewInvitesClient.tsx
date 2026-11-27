"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Video, Plus, Loader2, ShieldAlert, ChevronRight, Mail, X, CheckCircle2, AlertCircle, Info } from "lucide-react";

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
  const [canInviteCandidates, setCanInviteCandidates] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState("");
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => {
    fetch("/api/recruiter/interview-invites")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Couldn't load your invites.");
        return { invites: data.invites as Invite[], canInviteCandidates: Boolean(data.canInviteCandidates) };
      })
      .then((data) => {
        setInvites(data.invites);
        setCanInviteCandidates(data.canInviteCandidates);
      })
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
        {!showForm && canInviteCandidates && (
          <button
            onClick={() => setShowForm(true)}
            className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-5 py-2.5 rounded-xl shrink-0"
          >
            <Plus size={15} /> Invite a candidate
          </button>
        )}
      </div>

      {showForm && canInviteCandidates && (
        <NewInviteForm
          onCancel={() => setShowForm(false)}
          onCreated={() => {
            setShowForm(false);
            setInvites(null);
            load();
          }}
        />
      )}

      {canInviteCandidates === false && (
        <div className="flex items-start gap-2 text-ink/60 bg-muted border border-line rounded-xl px-4 py-3 text-sm mt-6">
          <Info size={15} className="shrink-0 mt-0.5" />
          You have view-only access. Ask the workspace owner for full access to invite candidates.
        </div>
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
            {canInviteCandidates === false
              ? "Your workspace has no interviews yet. Full-access teammates can invite candidates and their reports will appear here."
              : "Invite a candidate and we'll email them a link. They answer questions built from your job description, on camera, and you get a transcript, scores, and the recordings."}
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

const MAX_CANDIDATES = 25;

type CandidateRow = { name: string; email: string; phone: string };

type InviteResult = {
  email: string;
  name: string;
  status: "SENT" | "ALREADY_INVITED" | "DUPLICATE" | "INVALID" | "EMAIL_FAILED" | "RATE_LIMITED" | "FAILED";
  message?: string;
};

const RESULT_LABELS: Record<InviteResult["status"], string> = {
  SENT: "Invite sent",
  ALREADY_INVITED: "Already invited",
  DUPLICATE: "Listed twice",
  INVALID: "Not valid",
  EMAIL_FAILED: "Email failed",
  RATE_LIMITED: "Limit reached",
  FAILED: "Failed",
};

const emptyRow = (): CandidateRow => ({ name: "", email: "", phone: "" });

function NewInviteForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: () => void }) {
  const [rows, setRows] = useState<CandidateRow[]>([emptyRow()]);
  const [roleTitle, setRoleTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("mid");
  const [difficulty, setDifficulty] = useState("medium");
  const [targetQuestions, setTargetQuestions] = useState(6);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Per-candidate outcomes. Shown instead of a blanket success/failure
  // because a batch legitimately comes back mixed — some sent, one already
  // invited, one typo'd — and collapsing that into one message would either
  // hide real failures or tempt a re-send of the whole list.
  const [results, setResults] = useState<InviteResult[] | null>(null);

  function updateRow(index: number, patch: Partial<CandidateRow>) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setRows((prev) => (prev.length >= MAX_CANDIDATES ? prev : [...prev, emptyRow()]));
  }

  function removeRow(index: number) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  /**
   * Lets a recruiter paste a column straight out of a spreadsheet instead
   * of filling 20 rows by hand — the realistic flow when the shortlist came
   * from a LinkedIn search. Accepts "Name, email, phone" or tab-separated
   * per line, and expands into rows.
   */
  function handlePaste(index: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!text.includes("\n") && !text.includes("\t") && !text.includes(",")) return; // a plain single value — let the normal paste happen

    e.preventDefault();
    const parsed = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name = "", email = "", phone = ""] = line.split(/\t|,/).map((p) => p.trim());
        return { name, email, phone };
      });
    if (parsed.length === 0) return;

    setRows((prev) => {
      const next = [...prev];
      next.splice(index, 1, ...parsed);
      return next.slice(0, MAX_CANDIDATES);
    });
  }

  const filledRows = rows.filter((r) => r.name.trim() || r.email.trim());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");
    setResults(null);

    try {
      const res = await fetch("/api/recruiter/interview-invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          candidates: filledRows.map((r) => ({
            name: r.name.trim(),
            email: r.email.trim(),
            phone: r.phone.trim() || undefined,
          })),
          roleTitle,
          jobDescription,
          experienceLevel,
          difficulty,
          targetQuestions,
        }),
      });
      const data = await res.json();

      if (!res.ok && !Array.isArray(data.results)) {
        throw new Error(data.error || "Couldn't send those invites.");
      }

      setResults(data.results as InviteResult[]);
      setSubmitting(false);

      // Only close the form outright when the whole batch went cleanly —
      // otherwise the recruiter needs to stay here and read which rows
      // didn't, with the JD they typed still on screen.
      const allSent = (data.results as InviteResult[]).every((r) => r.status === "SENT");
      if (allSent) onCreated();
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
          <h2 className="font-display text-lg text-ink font-semibold">Invite candidates</h2>
          <p className="text-xs text-ink/50 mt-0.5">
            One role, as many candidates as you like. Each gets their own emailed link.
          </p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Cancel" className="text-ink/40 hover:text-ink/70 shrink-0">
          <X size={18} />
        </button>
      </div>

      <Field label="Role title" required hint="Shared by everyone below">
        <input
          value={roleTitle}
          onChange={(e) => setRoleTitle(e.target.value)}
          required
          maxLength={200}
          placeholder="e.g. Senior Backend Engineer"
          className="w-full border border-line-2 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
        />
      </Field>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-3 mb-1.5">
          <label className="block text-sm font-semibold text-ink">
            Candidates<span className="text-coral ml-0.5">*</span>
            <span className="font-normal text-ink/45 ml-1.5 text-xs">
              {filledRows.length}/{MAX_CANDIDATES}
            </span>
          </label>
        </div>
        <p className="text-xs text-ink/45 mb-2.5">
          Paste a list from a spreadsheet to fill several rows at once — one per line, as
          &ldquo;name, email, phone&rdquo;.
        </p>

        {/* One labelled card per candidate rather than a row of three
            squeezed inputs. The previous layout put name, email and phone
            side by side, which cut full names off mid-word and left the
            fields unlabelled — unreadable the moment a name was longer than
            "Ada Obi", and not something to put in front of a hiring
            company. Full name gets its own full-width line. */}
        <div className="space-y-3">
          {rows.map((row, i) => (
            <div key={i} className="border border-line-2 rounded-xl p-4 bg-muted/30">
              <div className="flex items-center justify-between gap-3 mb-3">
                <span className="font-mono text-xs uppercase tracking-wide text-ink/40">
                  Candidate {i + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeRow(i)}
                  disabled={rows.length === 1}
                  aria-label={`Remove candidate ${i + 1}`}
                  className="flex items-center gap-1 text-xs font-semibold text-ink/35 hover:text-coral disabled:opacity-25 disabled:hover:text-ink/35"
                >
                  <X size={13} /> Remove
                </button>
              </div>

              <div className="mb-3">
                <label htmlFor={`cand-name-${i}`} className="block text-xs font-semibold text-ink/70 mb-1">
                  Full name<span className="text-coral ml-0.5">*</span>
                </label>
                <input
                  id={`cand-name-${i}`}
                  value={row.name}
                  onChange={(e) => updateRow(i, { name: e.target.value })}
                  onPaste={(e) => handlePaste(i, e)}
                  maxLength={120}
                  placeholder="e.g. Adaeze Chukwuemeka-Obi"
                  className="w-full bg-white border border-line-2 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`cand-email-${i}`} className="block text-xs font-semibold text-ink/70 mb-1">
                    Email<span className="text-coral ml-0.5">*</span>
                  </label>
                  <input
                    id={`cand-email-${i}`}
                    type="email"
                    value={row.email}
                    onChange={(e) => updateRow(i, { email: e.target.value })}
                    onPaste={(e) => handlePaste(i, e)}
                    placeholder="name@company.com"
                    className="w-full bg-white border border-line-2 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
                  />
                </div>
                <div>
                  <label htmlFor={`cand-phone-${i}`} className="block text-xs font-semibold text-ink/70 mb-1">
                    Phone <span className="font-normal text-ink/40">(optional)</span>
                  </label>
                  <input
                    id={`cand-phone-${i}`}
                    type="tel"
                    value={row.phone}
                    onChange={(e) => updateRow(i, { phone: e.target.value })}
                    maxLength={40}
                    placeholder="+234 ..."
                    className="w-full bg-white border border-line-2 rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:border-gold"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {rows.length < MAX_CANDIDATES && (
          <button
            type="button"
            onClick={addRow}
            className="flex items-center gap-1.5 text-sm font-semibold text-ink/55 hover:text-ink mt-2.5"
          >
            <Plus size={14} /> Add another candidate
          </button>
        )}
      </div>

      <div className="mt-5" />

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

      {results && (
        <div className="border border-line rounded-xl divide-y divide-line mb-4 overflow-hidden">
          {results.map((r, i) => (
            <div key={`${r.email}-${i}`} className="flex items-start gap-3 px-3.5 py-2.5 text-sm">
              {r.status === "SENT" ? (
                <CheckCircle2 size={15} className="text-sage shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={15} className="text-gold-deep shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-ink truncate">
                  {r.name || r.email}
                  {r.name && <span className="text-ink/45"> · {r.email}</span>}
                </p>
                {r.message && <p className="text-xs text-ink/50 mt-0.5">{r.message}</p>}
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${r.status === "SENT" ? "text-sage" : "text-gold-deep"}`}
              >
                {RESULT_LABELS[r.status]}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="submit"
          disabled={submitting || filledRows.length === 0}
          className="flex items-center gap-2 bg-gold text-ink font-semibold text-sm px-6 py-3 rounded-xl disabled:opacity-50"
        >
          {submitting ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />}
          {submitting
            ? `Sending ${filledRows.length} invite${filledRows.length === 1 ? "" : "s"}...`
            : results
              ? "Send again"
              : `Send ${filledRows.length || ""} invite${filledRows.length === 1 ? "" : "s"}`.replace("  ", " ")}
        </button>
        <button type="button" onClick={results ? onCreated : onCancel} className="text-sm font-semibold text-ink/50 hover:text-ink/80">
          {results ? "Done" : "Cancel"}
        </button>
      </div>

      <p className="text-xs text-ink/45 leading-relaxed mt-4">
        Each candidate is told up front that their camera stays on, that every answer is recorded, and that the
        recordings and transcript are shared with you. They go straight in from the emailed link — no account and no
        code to type.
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
