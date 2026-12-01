"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import {
  ASSESSMENT_ROLE_FAMILIES,
  MAX_DURATION_SECONDS,
  MIN_DURATION_SECONDS,
  inferRoleFamily,
  questionCountFor,
} from "@/lib/assessment-roles";
import {
  ASSESSMENT_SECTIONS,
  DEFAULT_SECTIONS,
  buildSectionPlan,
  planTotalItems,
  planTotalSeconds,
  type AssessmentSectionValue,
} from "@/lib/assessment-sections";

// The recruiter's assessment hub: three tabs, because the three things a
// recruiter does here are genuinely separate activities rather than steps of
// one wizard.
//
//   Results — who has sat what, and what needs marking. The default,
//     because on any day after the first this is the reason they came.
//   Tests — the question sets they own: build, review, approve, send.
//   Shared links — the public URLs for candidates nobody emailed.

type Template = {
  id: string;
  title: string;
  roleTitle: string;
  roleFamily: string;
  roleFamilyLabel: string;
  durationSeconds: number;
  reviewedAt: string | null;
  createdAt: string;
  questionCount: number;
  sentCount: number;
  publicLinkCount: number;
};

type AssessmentRow = {
  id: string;
  title: string;
  status: string;
  roleFamilyLabel: string;
  autoScore: number | null;
  maxScore: number | null;
  score: number | null;
  totalSeconds: number;
  startedAt: string | null;
  submittedAt: string | null;
  scoredAt: string | null;
  dueAt: string | null;
  createdAt: string;
  selfRegistered: boolean;
  questionCount: number;
  invite: {
    id: string;
    candidateName: string;
    candidateEmail: string;
    roleTitle: string;
    stage: string;
  };
};

type PublicLink = {
  id: string;
  url: string;
  enabled: boolean;
  maxUses: number | null;
  useCount: number;
  expiresAt: string | null;
  createdAt: string;
  template: { id: string; title: string; roleTitle: string };
  open: boolean;
  submissionCount: number;
};

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  SENT: { label: "Sent", className: "bg-ink/5 text-ink/60" },
  STARTED: { label: "In progress", className: "bg-gold/15 text-gold-dark" },
  // The one a recruiter has to act on, so it is the one that looks urgent.
  SUBMITTED: { label: "Needs marking", className: "bg-coral/10 text-coral" },
  SCORED: { label: "Scored", className: "bg-sage/15 text-ink/70" },
  EXPIRED: { label: "Expired", className: "bg-ink/5 text-ink/40" },
  WITHDRAWN: { label: "Withdrawn", className: "bg-ink/5 text-ink/40" },
};

export default function AssessmentsClient() {
  const [tab, setTab] = useState<"results" | "tests" | "links">("results");

  const [templates, setTemplates] = useState<Template[]>([]);
  const [assessments, setAssessments] = useState<AssessmentRow[]>([]);
  const [links, setLinks] = useState<PublicLink[]>([]);
  const [canManage, setCanManage] = useState(true);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showBuild, setShowBuild] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [t, a, l] = await Promise.all([
        fetch("/api/recruiter/assessment-templates").then((r) => r.json()),
        fetch("/api/recruiter/assessments").then((r) => r.json()),
        fetch("/api/recruiter/assessment-links").then((r) => r.json()),
      ]);
      if (t?.error || a?.error || l?.error) {
        setError(t?.error ?? a?.error ?? l?.error);
        return;
      }
      setTemplates(t.templates ?? []);
      setAssessments(a.assessments ?? []);
      setLinks(l.links ?? []);
      setCanManage(l.canManage !== false);
    } catch {
      setError("Couldn't load your assessments. Check your connection and reload.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const needsMarking = useMemo(
    () => assessments.filter((a) => a.status === "SUBMITTED").length,
    [assessments]
  );

  return (
    <div className="max-w-5xl">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl text-ink font-semibold flex items-center gap-2">
            <ClipboardCheck size={22} /> Assessments
          </h1>
          <p className="text-sm text-ink/55 mt-1 max-w-xl leading-relaxed">
            Timed, role-specific tests. Build one for a role, review the questions, then send it to
            candidates or share a link for people who applied elsewhere.
          </p>
        </div>
        {canManage ? (
          <button
            onClick={() => setShowBuild(true)}
            className="shrink-0 flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90"
          >
            <Plus size={15} /> Build a test
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="bg-coral/10 border border-coral/25 rounded-xl p-3.5 mb-5 flex items-start gap-2">
          <ShieldAlert size={15} className="text-coral shrink-0 mt-0.5" />
          <p className="text-sm text-coral">{error}</p>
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

      <div className="flex items-center gap-1 border-b border-line mb-5">
        <Tab active={tab === "results"} onClick={() => setTab("results")}>
          Results
          {needsMarking > 0 ? (
            <span className="ml-1.5 bg-coral text-white text-[10px] font-bold rounded-full px-1.5 py-0.5">
              {needsMarking}
            </span>
          ) : null}
        </Tab>
        <Tab active={tab === "tests"} onClick={() => setTab("tests")}>
          Tests ({templates.length})
        </Tab>
        <Tab active={tab === "links"} onClick={() => setTab("links")}>
          Shared links ({links.length})
        </Tab>
      </div>

      {loading ? (
        <p className="text-sm text-ink/40 flex items-center gap-2 py-8">
          <Loader2 size={14} className="animate-spin" /> Loading...
        </p>
      ) : tab === "results" ? (
        <ResultsTab assessments={assessments} />
      ) : tab === "tests" ? (
        <TestsTab
          templates={templates}
          canManage={canManage}
          onChanged={load}
          onNotice={setNotice}
          onBuild={() => setShowBuild(true)}
        />
      ) : (
        <LinksTab
          links={links}
          templates={templates}
          canManage={canManage}
          onChanged={load}
          onNotice={setNotice}
        />
      )}

      {showBuild ? (
        <BuildTestModal
          onClose={() => setShowBuild(false)}
          onBuilt={(id) => {
            setShowBuild(false);
            void load();
            setNotice(
              "Test generated. Review the questions and approve it — nothing can be sent until you do."
            );
            window.location.href = `/recruiter/assessments/${id}`;
          }}
        />
      ) : null}
    </div>
  );
}

function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-3.5 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
        active ? "border-ink text-ink" : "border-transparent text-ink/50 hover:text-ink/75"
      }`}
    >
      {children}
    </button>
  );
}

function ResultsTab({ assessments }: { assessments: AssessmentRow[] }) {
  if (assessments.length === 0) {
    return (
      <EmptyState
        icon={<UserCheck size={20} className="text-ink/30" />}
        title="No assessments sent yet"
        body="Build a test for a role, approve the questions, then send it to candidates from the Tests tab."
      />
    );
  }

  // Needs-marking first, then in-progress, then everything else by date.
  // A recruiter opening this page has one job most days, and it should be at
  // the top rather than mixed into a chronological list.
  const order: Record<string, number> = { SUBMITTED: 0, STARTED: 1, SENT: 2, SCORED: 3 };
  const sorted = [...assessments].sort((a, b) => {
    const d = (order[a.status] ?? 9) - (order[b.status] ?? 9);
    if (d !== 0) return d;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return (
    <div className="space-y-2.5">
      {sorted.map((a) => {
        const badge = STATUS_BADGES[a.status] ?? { label: a.status, className: "bg-ink/5 text-ink/50" };
        const finalScore = a.score ?? null;
        return (
          <Link
            key={a.id}
            href={`/recruiter/assessments/result/${a.id}`}
            className="block bg-white border border-line rounded-xl p-4 hover:border-ink/25 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-ink truncate">{a.invite.candidateName}</p>
                  <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${badge.className}`}>
                    {badge.label}
                  </span>
                  {/* Surfaced on the row, not buried in the detail view: how
                      this candidate's identity was established changes how
                      the score should be read. */}
                  {a.selfRegistered ? (
                    <span
                      className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-ink/5 text-ink/50"
                      title="Signed up through a shared link. Their email address is self-reported and hasn't been verified."
                    >
                      Self-registered
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-ink/50 mt-1 truncate">
                  {a.invite.roleTitle} &middot; {a.title}
                </p>
                <p className="text-xs text-ink/35 mt-0.5">
                  {a.invite.candidateEmail} &middot; {a.questionCount} questions &middot;{" "}
                  {Math.round(a.totalSeconds / 60)} min
                </p>
              </div>
              <div className="text-right shrink-0">
                {finalScore !== null ? (
                  <>
                    <p className="text-lg font-semibold text-ink tabular-nums">
                      {finalScore}
                      <span className="text-sm text-ink/40">/{a.maxScore ?? "—"}</span>
                    </p>
                    <p className="text-[11px] text-ink/40">Final score</p>
                  </>
                ) : a.autoScore !== null && a.status === "SUBMITTED" ? (
                  <>
                    <p className="text-lg font-semibold text-ink/60 tabular-nums">
                      {a.autoScore}
                      <span className="text-sm text-ink/30">/{a.maxScore ?? "—"}</span>
                    </p>
                    {/* Labelled as the machine's number, never as "the
                        score" — the final one is a human's and doesn't
                        exist yet. */}
                    <p className="text-[11px] text-ink/40">Auto-marked so far</p>
                  </>
                ) : (
                  <p className="text-xs text-ink/35">
                    {a.status === "STARTED" ? "Sitting it now" : "Not started"}
                  </p>
                )}
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function TestsTab({
  templates,
  canManage,
  onChanged,
  onNotice,
  onBuild,
}: {
  templates: Template[];
  canManage: boolean;
  onChanged: () => void;
  onNotice: (message: string) => void;
  onBuild: () => void;
}) {
  const [deleting, setDeleting] = useState<string | null>(null);

  if (templates.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles size={20} className="text-ink/30" />}
        title="No tests built yet"
        body="Give us a role title and the job description. We'll write a role-appropriate timed test — spot-the-bug questions for an engineer, scenario questions for a sales role — and you review every question before anyone sees it."
        action={
          canManage ? (
            <button
              onClick={onBuild}
              className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90"
            >
              <Plus size={15} /> Build your first test
            </button>
          ) : null
        }
      />
    );
  }

  async function remove(id: string) {
    setDeleting(id);
    try {
      const res = await fetch(`/api/recruiter/assessment-templates/${id}`, { method: "DELETE" });
      if (res.ok) {
        onNotice("Test removed. Assessments already sent keep their questions and scores.");
        onChanged();
      }
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-2.5">
      {templates.map((t) => (
        <div key={t.id} className="bg-white border border-line rounded-xl p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-semibold text-ink truncate">{t.title}</p>
                {t.reviewedAt ? (
                  <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-sage/15 text-ink/70">
                    Approved
                  </span>
                ) : (
                  // Not a neutral state. An unapproved test cannot be sent
                  // or shared, and saying so here is what makes that make
                  // sense rather than feeling like a bug.
                  <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-gold/15 text-gold-dark">
                    Needs your review
                  </span>
                )}
              </div>
              <p className="text-xs text-ink/50 mt-1 truncate">
                {t.roleTitle} &middot; {t.roleFamilyLabel}
              </p>
              <p className="text-xs text-ink/35 mt-0.5">
                {t.questionCount} questions &middot; {Math.round(t.durationSeconds / 60)} min
                {t.sentCount > 0 ? <> &middot; sent to {t.sentCount}</> : null}
                {t.publicLinkCount > 0 ? <> &middot; {t.publicLinkCount} shared link</> : null}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href={`/recruiter/assessments/${t.id}`}
                className="text-sm font-semibold text-ink border border-line rounded-lg px-3 py-1.5 hover:border-ink/30"
              >
                {t.reviewedAt ? "Edit" : "Review"}
              </Link>
              {canManage ? (
                <button
                  onClick={() => void remove(t.id)}
                  disabled={deleting === t.id}
                  className="text-ink/35 hover:text-coral p-1.5 disabled:opacity-40"
                  aria-label="Remove test"
                >
                  {deleting === t.id ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function LinksTab({
  links,
  templates,
  canManage,
  onChanged,
  onNotice,
}: {
  links: PublicLink[];
  templates: Template[];
  canManage: boolean;
  onChanged: () => void;
  onNotice: (message: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const approved = templates.filter((t) => t.reviewedAt);

  return (
    <div>
      <div className="bg-paper border border-line rounded-xl p-4 mb-4">
        <p className="text-sm text-ink/70 leading-relaxed">
          A shared link lets someone who applied through LinkedIn, a job board, or your own careers page
          take the assessment without you emailing them first. They enter their name and the address
          they applied with, and appear in your Results list.
        </p>
        <p className="text-xs text-ink/45 mt-2 leading-relaxed">
          Their email address is self-reported, so these candidates are marked{" "}
          <strong className="text-ink/60">Self-registered</strong> on every result.
        </p>
      </div>

      {canManage ? (
        approved.length === 0 ? (
          <p className="text-sm text-ink/45 mb-4">
            Approve a test first — a shared link can only point at a test you&apos;ve reviewed.
          </p>
        ) : (
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-1.5 bg-ink text-white font-semibold text-sm rounded-xl px-4 py-2.5 hover:bg-ink/90 mb-4"
          >
            <Link2 size={15} /> Create a shared link
          </button>
        )
      ) : null}

      {links.length === 0 ? (
        <EmptyState
          icon={<Link2 size={20} className="text-ink/30" />}
          title="No shared links yet"
          body="Create one to paste into a job post or a LinkedIn message."
        />
      ) : (
        <div className="space-y-2.5">
          {links.map((l) => (
            <LinkRow
              key={l.id}
              link={l}
              canManage={canManage}
              onChanged={onChanged}
              onNotice={onNotice}
            />
          ))}
        </div>
      )}

      {creating ? (
        <CreateLinkModal
          templates={approved}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            onChanged();
            onNotice("Shared link created. Copy it into your job post.");
          }}
        />
      ) : null}
    </div>
  );
}

function LinkRow({
  link,
  canManage,
  onChanged,
  onNotice,
}: {
  link: PublicLink;
  canManage: boolean;
  onChanged: () => void;
  onNotice: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(`/api/recruiter/assessment-links/${link.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        onNotice(data?.error ?? "Couldn't update that link.");
        return;
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white border border-line rounded-xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-ink truncate">{link.template.title}</p>
            {link.open ? (
              <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-sage/15 text-ink/70">
                Open
              </span>
            ) : (
              <span className="text-[11px] font-semibold rounded-full px-2 py-0.5 bg-ink/5 text-ink/45">
                Closed
              </span>
            )}
          </div>
          <p className="text-xs text-ink/50 mt-1">{link.template.roleTitle}</p>

          <div className="flex items-center gap-1.5 mt-2.5">
            <code className="text-xs text-ink/55 bg-paper border border-line rounded-lg px-2.5 py-1.5 truncate flex-1 min-w-0">
              {link.url}
            </code>
            <button
              onClick={() => {
                void navigator.clipboard.writeText(link.url);
                onNotice("Link copied.");
              }}
              className="text-ink/45 hover:text-ink p-1.5 shrink-0"
              aria-label="Copy link"
            >
              <Copy size={14} />
            </button>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-ink/45 hover:text-ink p-1.5 shrink-0"
              aria-label="Open link"
            >
              <ExternalLink size={14} />
            </a>
          </div>

          <p className="text-xs text-ink/35 mt-2">
            {link.submissionCount} started
            {link.maxUses !== null ? (
              <>
                {" "}
                &middot; {link.useCount} of {link.maxUses} sign-ups used
              </>
            ) : null}
            {link.expiresAt ? (
              <> &middot; expires {new Date(link.expiresAt).toLocaleDateString()}</>
            ) : null}
          </p>
        </div>

        {canManage ? (
          <div className="flex flex-col items-end gap-2 shrink-0">
            <button
              onClick={() => void patch({ enabled: !link.enabled })}
              disabled={busy}
              className="text-xs font-semibold text-ink border border-line rounded-lg px-3 py-1.5 hover:border-ink/30 disabled:opacity-40"
            >
              {busy ? "..." : link.enabled ? "Turn off" : "Turn on"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function BuildTestModal({
  onClose,
  onBuilt,
}: {
  onClose: () => void;
  onBuilt: (templateId: string) => void;
}) {
  const [roleTitle, setRoleTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [roleFamily, setRoleFamily] = useState("");
  const [experienceLevel, setExperienceLevel] = useState("");
  const [difficulty, setDifficulty] = useState("MEDIUM");
  const [minutes, setMinutes] = useState<number | "">("");
  // ROLE is in the list and has no checkbox — the server refuses a battery
  // without it, because the role section is the only part that is about this
  // job. Everything else is genuinely optional.
  const [sections, setSections] = useState<AssessmentSectionValue[]>([...DEFAULT_SECTIONS]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The suggestion follows what they type, but an explicit choice sticks.
  // A recruiter knows what kind of role they're hiring for and we're
  // guessing, so the guess must never override them.
  const suggested = useMemo(
    () => inferRoleFamily(roleTitle, jobDescription),
    [roleTitle, jobDescription]
  );
  const effectiveFamily = roleFamily || suggested;
  const family = ASSESSMENT_ROLE_FAMILIES.find((f) => f.value === effectiveFamily);

  // Computed with the same buildSectionPlan the server will use, so the
  // number the recruiter is shown is the number the candidate gets rather
  // than a second estimate that can drift from it.
  const plan = useMemo(
    () =>
      buildSectionPlan({
        sections,
        roleItemCount: family ? questionCountFor(family) : null,
        roleDurationSeconds: minutes !== "" ? Number(minutes) * 60 : family?.defaultDurationSeconds,
      }),
    [sections, family, minutes]
  );
  const batteryItems = planTotalItems(plan);
  const batterySeconds = planTotalSeconds(plan);

  async function build(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/recruiter/assessment-templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roleTitle,
          jobDescription,
          roleFamily: effectiveFamily,
          experienceLevel: experienceLevel || null,
          difficulty,
          sections,
          ...(minutes !== "" ? { durationSeconds: Number(minutes) * 60 } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't generate that test.");
        return;
      }
      onBuilt(data.templateId);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose} title="Build a test">
      <form onSubmit={build} className="space-y-4">
        <Field label="Role title" hint="What you'd put on the job post.">
          <input
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            required
            maxLength={160}
            placeholder="Senior Frontend Engineer"
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          />
        </Field>

        <Field
          label="Job description"
          hint="Paste the real one. The questions are written from this, so the more specific it is, the more the test looks like the job."
        >
          <textarea
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            rows={6}
            maxLength={6000}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30 resize-y"
          />
        </Field>

        <Field
          label="Type of role"
          hint={
            roleFamily
              ? "This decides what kinds of question the test contains."
              : `Suggested from the title: ${family?.label ?? "General"}. Change it if that's wrong.`
          }
        >
          <select
            value={effectiveFamily}
            onChange={(e) => setRoleFamily(e.target.value)}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          >
            {ASSESSMENT_ROLE_FAMILIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>

        {/* Shown before they generate, so the shape of the test is a choice
            rather than a surprise. */}
        {family ? (
          <div className="bg-paper border border-line rounded-xl p-3.5">
            <p className="text-xs font-semibold text-ink mb-1.5">
              What a {family.label.toLowerCase()} test contains
            </p>
            <ul className="text-xs text-ink/60 space-y-0.5">
              {family.itemMix.map((m) => (
                <li key={m.type}>
                  {m.count} × {m.type.toLowerCase().replace(/_/g, " ")}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink/45 mt-2">
              Testing: {family.skills.slice(0, 4).join(", ")}.
            </p>
          </div>
        ) : null}

        {/* The battery, with its real total. A recruiter choosing to send a
            one-hour assessment should be choosing it with the number in
            front of them — the commonest way to lose good applicants at this
            stage is to send something far longer than they expected. */}
        <Field
          label="Sections"
          hint="Every candidate for this role sits the same sections, in this order."
        >
          <div className="border border-line rounded-xl divide-y divide-line overflow-hidden">
            {ASSESSMENT_SECTIONS.map((section) => {
              const isRole = section.value === "ROLE";
              const on = sections.includes(section.value);
              return (
                <label
                  key={section.value}
                  className={`flex items-start gap-3 p-3 ${
                    isRole ? "bg-paper cursor-default" : "cursor-pointer hover:bg-paper/60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={isRole}
                    onChange={(e) =>
                      setSections((prev) =>
                        e.target.checked
                          ? [...prev, section.value]
                          : prev.filter((v) => v !== section.value)
                      )
                    }
                    className="mt-0.5 accent-ink"
                  />
                  <span className="min-w-0">
                    <span className="text-sm text-ink block">
                      {section.label}
                      {isRole ? (
                        <span className="text-xs text-ink/40 font-normal"> &middot; always included</span>
                      ) : null}
                    </span>
                    <span className="text-xs text-ink/50 block leading-relaxed mt-0.5">
                      {section.hint}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-ink/55 mt-2">
            {batteryItems} questions, about {Math.round(batterySeconds / 60)} minutes in total &mdash;
            each section timed separately.
          </p>
        </Field>

        <div className="grid grid-cols-3 gap-3">
          <Field label="Experience level">
            <input
              value={experienceLevel}
              onChange={(e) => setExperienceLevel(e.target.value)}
              maxLength={60}
              placeholder="Mid-level"
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </Field>
          <Field label="Difficulty">
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            >
              <option value="EASY">Straightforward</option>
              <option value="MEDIUM">Moderate</option>
              <option value="HARD">Demanding</option>
            </select>
          </Field>
          <Field label="Minutes">
            <input
              type="number"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value === "" ? "" : Number(e.target.value))}
              min={Math.round(MIN_DURATION_SECONDS / 60)}
              max={Math.round(MAX_DURATION_SECONDS / 60)}
              placeholder={String(Math.round((family?.defaultDurationSeconds ?? 1800) / 60))}
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </Field>
        </div>

        {error ? (
          <p className="text-xs text-coral flex items-start gap-1.5">
            <AlertCircle size={13} className="shrink-0 mt-px" />
            {error}
          </p>
        ) : null}

        <div className="bg-gold/10 border border-gold/25 rounded-xl p-3.5">
          <p className="text-xs text-ink/70 leading-relaxed">
            <strong className="text-ink">You review it before anyone sees it.</strong> The questions are
            written by AI and nothing can be sent or shared until you&apos;ve read them and approved the
            test.
          </p>
        </div>

        <button
          type="submit"
          disabled={busy || !roleTitle.trim()}
          className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {busy ? "Writing the questions..." : "Generate the test"}
        </button>
        {busy ? (
          <p className="text-center text-xs text-ink/40">
            This takes up to a minute. Don&apos;t close this window.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

function CreateLinkModal({
  templates,
  onClose,
  onCreated,
}: {
  templates: Template[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [maxUses, setMaxUses] = useState<number | "">(50);
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/recruiter/assessment-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId,
          maxUses: maxUses === "" ? null : Number(maxUses),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? "Couldn't create that link.");
        return;
      }
      onCreated();
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose} title="Create a shared link">
      <form onSubmit={create} className="space-y-4">
        <Field label="Which test">
          <select
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value)}
            className="w-full border border-line rounded-xl px-3.5 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} — {t.roleTitle}
              </option>
            ))}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Sign-up limit" hint="Leave blank for no limit.">
            <input
              type="number"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value === "" ? "" : Number(e.target.value))}
              min={1}
              max={1000}
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </Field>
          <Field label="Expires" hint="Leave blank for no expiry.">
            <input
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="w-full border border-line rounded-xl px-3 py-2.5 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </Field>
        </div>

        {/* Explains the rule rather than just enforcing it, so the error
            below never feels arbitrary. */}
        <p className="text-xs text-ink/45 leading-relaxed">
          Set at least one of the two. A link with neither stays open indefinitely — including long
          after the role is filled — and anyone who has the URL can keep signing up.
        </p>

        {error ? (
          <p className="text-xs text-coral flex items-start gap-1.5">
            <AlertCircle size={13} className="shrink-0 mt-px" />
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy || !templateId}
          className="w-full bg-ink text-white font-semibold text-sm rounded-xl py-3 hover:bg-ink/90 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />}
          {busy ? "Creating..." : "Create the link"}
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

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-ink mb-1.5">{label}</label>
      {children}
      {hint ? <p className="text-xs text-ink/45 mt-1.5 leading-relaxed">{hint}</p> : null}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-line rounded-2xl p-8 text-center">
      <div className="flex justify-center mb-3">{icon}</div>
      <p className="text-sm font-semibold text-ink mb-1.5">{title}</p>
      <p className="text-sm text-ink/55 leading-relaxed max-w-md mx-auto">{body}</p>
      {action ? <div className="flex justify-center mt-5">{action}</div> : null}
    </div>
  );
}
