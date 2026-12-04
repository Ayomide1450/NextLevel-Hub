"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ShieldAlert,
  Eye,
  Mail,
  Ban,
  Loader2,
  Clock,
  CheckCircle2,
  Info,
  Trash2,
  RotateCcw,
  MicOff,
  LifeBuoy,
} from "lucide-react";
import FinalInterviewPanel, { type FinalInterview } from "./FinalInterviewPanel";

type SubScores = {
  contentRelevance: number;
  structureAndClarity: number;
  specificityAndExamples: number;
  communicationSkills: number;
  confidence: number;
  roleFit: number;
  professionalism: number;
};

type Report = {
  overallScore: number;
  // Only the dimensions the model actually scored — a missing one is absent
  // rather than 0. See InterviewReport.subScores in voice-interview-ai.ts.
  subScores: Partial<SubScores>;
  strengths: string[];
  weaknesses: string[];
  exampleBetterAnswers: { question: string; suggestion: string }[];
  resources: string[];
};

type Turn = {
  turnIndex: number;
  questionText: string;
  answerText: string | null;
  videoDurationMs: number | null;
  videoUrl: string | null;
};

type IntegrityFlag = { kind: string; label: string; questions: number[] };

/**
 * Findings about the RECORDING rather than about the candidate.
 *
 * These exist to protect the person being reviewed — a two-second answer is
 * far more likely a microphone that was never granted than someone with
 * nothing to say — so they are shown first and styled apart from the
 * conduct signals.
 */
const EQUIPMENT_FLAGS = new Set(["SHORT_ANSWER", "VIDEO_MISSING"]);

type Payload = {
  canInviteCandidates: boolean;
  canResend: boolean;
  /** A finished interview the recruiter can offer a second sitting of. */
  canRetake?: boolean;
  invite: {
    id: string;
    candidateName: string;
    candidateEmail: string;
    candidatePhone: string | null;
    roleTitle: string;
    jobDescription: string;
    targetQuestions: number;
    difficulty: string | null;
    experienceLevel: string | null;
    createdAt: string;
    emailSentAt: string | null;
    startedAt: string | null;
    expiresAt: string;
    status: string;
    stage: string;
    stageUpdatedAt: string | null;
    deletedAt: string | null;
  };
  // Who did what to this candidate, newest first — see InterviewInviteEvent.
  events?: {
    id: string;
    type: string;
    actorType: string;
    actorName: string | null;
    message: string;
    createdAt: string;
  }[];
  session: {
    id: string;
    status: string;
    startedAt: string;
    completedAt: string | null;
    overallScore: number | null;
    report: Report | null;
    /** Realtime interviews: one continuous recording instead of per-turn clips. */
    recordingUrl: string | null;
    recordingDurationMs: number | null;
  } | null;
  turns: Turn[];
  integrity: { flags: IntegrityFlag[]; faceMonitoringAvailable: boolean; clean: boolean } | null;
  // The human interview round, if one has been arranged. Null until the
  // recruiter offers times.
  finalInterview?: FinalInterview | null;
  // What the candidate said went wrong while sitting this interview.
  issueReports?: {
    id: string;
    category: string;
    message: string | null;
    turnIndex: number | null;
    acknowledgedAt: string | null;
    acknowledgedBy: string | null;
    createdAt: string;
  }[];
  // Every email this candidate was sent, and what the provider said happened
  // to it. `deliveryStatus: null` means no webhook has arrived — not
  // confirmed, which is different from not delivered.
  deliveries?: {
    emailType: string;
    subject: string | null;
    sendStatus: string;
    sentAt: string | null;
    deliveryStatus: string | null;
    deliveryStatusAt: string | null;
    deliveryDetail: string | null;
  }[];
};

// Mirrors the candidate-facing wording in ReportIssueButton, so what the
// recruiter reads is recognisably what the candidate chose.
const ISSUE_LABELS: Record<string, string> = {
  QUESTION_NOT_PLAYING: "Couldn't hear the question",
  AUDIO: "Microphone not working",
  VIDEO: "Camera not working",
  UPLOAD_FAILED: "Answer wouldn't send",
  FROZE: "Page froze or reloaded",
  OTHER: "Something else",
};

const EMAIL_TYPE_LABELS: Record<string, string> = {
  COMPANY_INTERVIEW_INVITE: "Interview invite",
  INTERVIEW_INVITE_REMINDER: "Reminder to start",
  INTERVIEW_RESUME_REMINDER: "Reminder to finish",
};

function emailTypeLabel(type: string): string {
  if (EMAIL_TYPE_LABELS[type]) return EMAIL_TYPE_LABELS[type];
  // CANDIDATE_STAGE_FINAL_INTERVIEW → "Final interview update"
  if (type.startsWith("CANDIDATE_STAGE_")) {
    const stage = type.slice("CANDIDATE_STAGE_".length).toLowerCase().replace(/_/g, " ");
    return `${stage.charAt(0).toUpperCase()}${stage.slice(1)} update`;
  }
  return type;
}

// Only the statuses that change what a recruiter should do get colour. A
// confirmed delivery is the expected case; an absent one is honestly reported
// as unconfirmed rather than dressed up either way.
const DELIVERY_LABELS: Record<string, { label: string; className: string }> = {
  DELIVERED: { label: "Delivered", className: "text-sage" },
  BOUNCED: { label: "Bounced", className: "text-coral font-semibold" },
  COMPLAINED: { label: "Marked as spam", className: "text-coral font-semibold" },
  DEFERRED: { label: "Delayed, still retrying", className: "text-gold-deep" },
};

const SUB_SCORE_LABELS: { key: keyof SubScores; label: string; note?: string }[] = [
  { key: "roleFit", label: "Role fit", note: "Scored against the job description you provided" },
  { key: "contentRelevance", label: "Content relevance" },
  { key: "specificityAndExamples", label: "Specific examples" },
  { key: "structureAndClarity", label: "Structure & clarity" },
  { key: "communicationSkills", label: "Communication" },
  {
    key: "confidence",
    label: "Confidence",
    // Carried through from the engine's own caveat — the model has no audio,
    // so this must not be presented as vocal-confidence analysis.
    note: "Inferred from word choice only — there is no tone-of-voice analysis",
  },
  { key: "professionalism", label: "Professionalism" },
];

function scoreColor(score: number): string {
  if (score >= 75) return "text-sage";
  if (score >= 50) return "text-gold-deep";
  return "text-coral";
}

export default function InviteReportClient({ inviteId }: { inviteId: string }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState<"resend" | "revoke" | "delete" | "retake" | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Confirmed rather than one-click: it emails a real person and asks them to
  // sit an interview again, which is not something to do by mis-click.
  const [confirmingRetake, setConfirmingRetake] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/recruiter/interview-invites/${inviteId}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Couldn't load this interview.");
        return body as Payload;
      })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Something went wrong."));
  }, [inviteId]);

  useEffect(load, [load]);

  async function act(action: "resend" | "revoke" | "delete" | "retake") {
    setBusy(action);
    setActionError("");
    setNotice("");
    try {
      const res = await fetch(`/api/recruiter/interview-invites/${inviteId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "That didn't work.");
      // A retake creates a SECOND row, so the useful next step is going to
      // it — this page still shows the first attempt, which is the point.
      if (action === "retake" && body.inviteId) {
        window.location.href = `/recruiter/interview-invites/${body.inviteId}`;
        return;
      }
      setNotice(
        action === "resend"
          ? "Invite resent with a fresh code — the code from the previous email no longer works."
          : action === "delete"
            ? "Interview deleted — you'll find it under Deleted on the interviews list, where you can restore it."
            : "Invite revoked. The candidate can no longer start or continue this interview."
      );
      setConfirmingRevoke(false);
      setConfirmingDelete(false);
      setConfirmingRetake(false);
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(null);
    }
  }

  // Clears the outstanding marker. Not a reply and not a fix — there is no
  // channel back to a candidate with no account here — it only records that
  // someone on the team looked, so the badge stops nagging the next person.
  async function acknowledgeIssue(reportId: string) {
    setActionError("");
    try {
      const res = await fetch(`/api/recruiter/interview-invites/${inviteId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "acknowledge-issue", reportId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "That didn't work.");
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  if (error) {
    return (
      <div className="max-w-3xl">
        <BackLink />
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 text-sm">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {error}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-3xl">
        <BackLink />
        <p className="text-sm text-ink/40">Loading...</p>
      </div>
    );
  }

  const { canInviteCandidates, canResend, canRetake, invite, session, turns, integrity } = data;
  const report = session?.report ?? null;
  const isComplete = session?.status === "COMPLETED";

  if (session?.status === "DELETED") {
    return (
      <div className="max-w-3xl">
        <BackLink />
        <div className="bg-white border border-line rounded-2xl p-7 text-center">
          <ShieldAlert size={22} className="text-ink/35 mx-auto mb-3" />
          <h1 className="font-display text-xl text-ink font-semibold mb-2">Interview deleted</h1>
          <p className="text-sm text-ink/60 leading-relaxed">
            This interview with {invite.candidateName} was deleted. Its report, transcript and recordings are kept &mdash;
            open <strong className="text-ink/75">Deleted</strong> on the interviews list to restore it, or to remove it
            for good.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <BackLink />

      <div className="flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <h1 className="font-display text-2xl text-ink font-semibold mb-1">{invite.candidateName}</h1>
          <p className="text-sm text-ink/60">
            {invite.roleTitle} · {invite.candidateEmail}
            {invite.candidatePhone && ` · ${invite.candidatePhone}`}
          </p>
        </div>

        {isComplete && report && (
          <div className="text-right shrink-0">
            <p className={`font-display text-3xl font-semibold ${scoreColor(report.overallScore)}`}>
              {report.overallScore}
              <span className="text-lg text-ink/30">/100</span>
            </p>
            <p className="text-xs text-ink/45">Overall</p>
          </div>
        )}
      </div>

      {isComplete && canInviteCandidates && (
        <div className="bg-white border border-line rounded-2xl p-4 mb-6">
          {confirmingDelete ? (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-sm text-ink/70">
                Delete this submitted interview? It moves to the Deleted list and keeps its report, transcript and
                recordings, so you can restore it.
              </p>
              <div className="flex items-center gap-3 text-sm">
                <button
                  onClick={() => act("delete")}
                  disabled={busy !== null}
                  className="font-semibold text-coral disabled:opacity-50"
                >
                  {busy === "delete" ? "Deleting..." : "Yes, delete"}
                </button>
                <button onClick={() => setConfirmingDelete(false)} className="text-ink/40">
                  Cancel
                </button>
              </div>
            </div>
          ) : confirmingRetake ? (
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <p className="text-sm text-ink/70 max-w-lg leading-relaxed">
                Email {invite.candidateName} a fresh link and let them sit this interview again?{" "}
                <strong className="text-ink">This report is kept</strong> — the retake becomes a second
                entry on your list, so you can compare the two.
              </p>
              <div className="flex items-center gap-3 text-sm shrink-0">
                <button
                  onClick={() => act("retake")}
                  disabled={busy !== null}
                  className="font-semibold text-ink disabled:opacity-50"
                >
                  {busy === "retake" ? "Setting up..." : "Yes, let them retake"}
                </button>
                <button onClick={() => setConfirmingRetake(false)} className="text-ink/40">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4 flex-wrap">
              {/* Offered beside Delete on purpose. Granting a retake used to
                  REQUIRE deleting the interview first — the duplicate guard
                  ignores deleted invites, so that was the only way through —
                  which charged the recruiter the existing report for a
                  retake. The first attempt is exactly the evidence you want
                  to keep when the reason for the retake is "the questions
                  never played". */}
              {canRetake && (
                <button
                  onClick={() => setConfirmingRetake(true)}
                  className="flex items-center gap-2 text-sm font-semibold text-ink/70 hover:text-ink"
                >
                  <RotateCcw size={14} /> Let them retake
                </button>
              )}
              <button
                onClick={() => setConfirmingDelete(true)}
                className="flex items-center gap-2 text-sm font-semibold text-ink/45 hover:text-coral"
              >
                <Trash2 size={14} /> Delete this interview
              </button>
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 text-sage bg-sage/10 border border-sage/30 rounded-xl px-4 py-3 text-sm mb-5">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          {notice}
        </div>
      )}
      {actionError && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 text-sm mb-5">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {actionError}
        </div>
      )}

      {/* --- Not yet complete: status + invite controls --- */}
      {!isComplete && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <div className="flex items-start gap-3 mb-5">
            <Clock size={17} className="text-ink/40 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-ink text-sm mb-1">
                {invite.status === "PENDING" && "Waiting for the candidate to start"}
                {invite.status === "STARTED" && "Interview in progress"}
                {invite.status === "EXPIRED" && "This invite expired before it was completed"}
                {invite.status === "REVOKED" && "This invite was revoked"}
              </p>
              <p className="text-sm text-ink/60 leading-relaxed">
                {invite.status === "PENDING" &&
                  `Invited ${new Date(invite.createdAt).toLocaleDateString()}. The link expires ${new Date(invite.expiresAt).toLocaleDateString()}.`}
                {invite.status === "STARTED" &&
                  `Started ${invite.startedAt ? new Date(invite.startedAt).toLocaleString() : "recently"}. The report appears here once they finish — answers aren't shown while an interview is still in progress.`}
                {invite.status === "EXPIRED" && "Resend this invite to issue a fresh 48-hour link."}
                {invite.status === "REVOKED" && "Create a new invite if this was a mistake."}
              </p>
            </div>
          </div>

          {!canInviteCandidates && canResend && (
            <p className="text-xs text-ink/50">View-only access — the workspace owner can resend or revoke this invite.</p>
          )}

          {canInviteCandidates && canResend && (
            <div className="flex items-center gap-3 flex-wrap">
              <button
                onClick={() => act("resend")}
                disabled={busy !== null}
                className="flex items-center gap-2 border border-line-2 text-ink font-semibold text-sm px-4 py-2.5 rounded-xl disabled:opacity-50"
              >
                {busy === "resend" ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}
                Resend invite
              </button>

              {confirmingRevoke ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-ink/60">Revoke this invite?</span>
                  <button onClick={() => act("revoke")} disabled={busy !== null} className="font-semibold text-coral disabled:opacity-50">
                    Yes, revoke
                  </button>
                  <button onClick={() => setConfirmingRevoke(false)} className="text-ink/40">
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmingRevoke(true)}
                  className="flex items-center gap-2 text-sm font-semibold text-ink/45 hover:text-coral"
                >
                  <Ban size={14} /> Revoke
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* --- The human interview round ---
          Below the actions and above the report: arranging the next
          conversation is what a recruiter does once they've decided this
          candidate is worth one, so it belongs after the decision controls
          and before the evidence they used to decide.

          Only offered once the AI interview is actually complete — the same
          rule the send route enforces. There is nothing to arrange a follow-up
          to otherwise. */}
      {isComplete && (
        <FinalInterviewPanel
          inviteId={inviteId}
          finalInterview={data.finalInterview ?? null}
          canAct={canInviteCandidates && !invite.deletedAt}
          onChanged={load}
        />
      )}

      {/* --- What the candidate said went wrong ---
          Placed ABOVE the scores and the integrity panel deliberately. A
          score of 48 from someone who couldn't hear two of the questions is
          not a score of 48, and the integrity flags ("left the frame",
          "long pause") are actively misleading when the cause was our TTS
          failing. Whoever reads this page has to hit this first. */}
      {data.issueReports && data.issueReports.length > 0 && (
        <div className="bg-white border border-gold/40 rounded-2xl p-6 mb-6">
          <h2 className="flex items-center gap-2 font-display text-lg text-ink font-semibold mb-1">
            <LifeBuoy size={17} className="text-gold-deep" />
            The candidate reported a problem
          </h2>
          <p className="text-xs text-ink/55 mb-4 leading-relaxed">
            Sent by the candidate from inside the interview. Read the scores and integrity findings below in
            light of this — a technical fault on our side is not a reflection of the candidate.
          </p>
          <ul className="space-y-3">
            {data.issueReports.map((report) => (
              <li key={report.id} className="border border-line rounded-xl px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {ISSUE_LABELS[report.category] ?? report.category}
                      {report.turnIndex !== null && (
                        <span className="font-normal text-ink/50"> · question {report.turnIndex + 1}</span>
                      )}
                    </p>
                    {report.message && (
                      <p className="text-sm text-ink/75 mt-1.5 leading-relaxed whitespace-pre-wrap">
                        {report.message}
                      </p>
                    )}
                    <p className="text-xs text-ink/40 mt-1.5">
                      {new Date(report.createdAt).toLocaleString()}
                      {report.acknowledgedAt &&
                        ` · seen by ${report.acknowledgedBy ?? "your team"} on ${new Date(
                          report.acknowledgedAt
                        ).toLocaleDateString()}`}
                    </p>
                  </div>
                  {!report.acknowledgedAt && canInviteCandidates && (
                    <button
                      onClick={() => acknowledgeIssue(report.id)}
                      className="text-xs font-semibold text-ink/60 hover:text-ink border border-line hover:border-ink/25 rounded-lg px-2.5 py-1.5 shrink-0 transition-colors"
                    >
                      Mark as seen
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* --- Integrity: flags for a human, never a verdict --- */}
      {isComplete && integrity && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">Integrity</h2>
          <p className="text-xs text-ink/50 mb-4">
            Things worth a look, not conclusions. Each of these has innocent explanations — use them as context
            alongside the answers, never on their own.
          </p>

          {integrity.clean && (
            <p className="flex items-start gap-2 text-sm text-sage">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              Nothing unusual was observed during this interview.
            </p>
          )}

          {integrity.flags.length > 0 && (
            <ul className="space-y-2.5">
              {/* Equipment faults first, and with a different icon.
                  SHORT_ANSWER and VIDEO_MISSING are findings about OUR
                  capture, not about the candidate's conduct — rendering them
                  under the same watching-eye as "left the frame" turns a
                  microphone failure into a suspicion, which is precisely
                  backwards. And a reviewer has to read "the mic may not have
                  picked them up" BEFORE they read a low score, or the number
                  has already done its work. */}
              {[...integrity.flags]
                .sort(
                  (a, b) =>
                    (EQUIPMENT_FLAGS.has(a.kind) ? 0 : 1) - (EQUIPMENT_FLAGS.has(b.kind) ? 0 : 1)
                )
                .map((flag) => (
                  <li key={flag.kind} className="flex items-start gap-2 text-sm text-ink/75">
                    {EQUIPMENT_FLAGS.has(flag.kind) ? (
                      <MicOff size={15} className="text-coral shrink-0 mt-0.5" />
                    ) : (
                      <Eye size={15} className="text-gold-deep shrink-0 mt-0.5" />
                    )}
                    {flag.label}
                  </li>
                ))}
            </ul>
          )}

          {!integrity.faceMonitoringAvailable && (
            <p className="flex items-start gap-2 text-xs text-ink/50 mt-3 pt-3 border-t border-line">
              <Info size={13} className="shrink-0 mt-0.5" />
              On-camera presence couldn&apos;t be monitored in this candidate&apos;s browser, so there are no findings
              about whether they stayed in frame — that&apos;s missing information, not a clean result.
            </p>
          )}
        </div>
      )}

      {/* --- Who did what ---
          A shared workspace means several people act on the same candidate.
          Before this there was no way to answer "who rejected her?" — the
          invite row only held the LATEST actor, so each change overwrote the
          evidence of the one before it. See InterviewInviteEvent. */}
      {data.events && data.events.length > 0 && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">Activity</h2>
          <p className="text-xs text-ink/45 mb-4">Every change to this candidate, and who made it.</p>
          <ol className="space-y-3">
            {data.events.map((event) => (
              <li key={event.id} className="flex items-start gap-3">
                <span
                  className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                    event.type === "DELETED" || event.type === "PURGED" || event.type === "INVITE_REVOKED"
                      ? "bg-coral"
                      : event.actorType === "SYSTEM"
                        ? "bg-ink/25"
                        : "bg-gold"
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm text-ink/80 leading-snug">{event.message}</p>
                  <p className="text-xs text-ink/40 mt-0.5">
                    {new Date(event.createdAt).toLocaleString()}
                    {event.actorType === "SYSTEM" && " · automatic"}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* --- Did they actually get it? ---
          EmailLog.status only ever recorded that the provider ACCEPTED the
          send, which is also true of an accepted send to a typo'd address
          that reached nobody. These rows are what the provider later said
          happened. */}
      {data.deliveries && data.deliveries.length > 0 && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">Emails sent</h2>
          <p className="text-xs text-ink/45 mb-4">What we sent this candidate, and whether it arrived.</p>
          <ul className="divide-y divide-line">
            {data.deliveries.map((row, i) => {
              const badge = row.deliveryStatus ? DELIVERY_LABELS[row.deliveryStatus] : null;
              return (
                <li key={`${row.emailType}-${i}`} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-ink/80">{emailTypeLabel(row.emailType)}</p>
                      <p className="text-xs text-ink/40 mt-0.5">
                        {row.sentAt ? new Date(row.sentAt).toLocaleString() : "Not sent"}
                      </p>
                      {row.deliveryDetail && (
                        <p className="text-xs text-coral mt-1 leading-relaxed">{row.deliveryDetail}</p>
                      )}
                    </div>
                    <span className={`text-xs shrink-0 ${badge?.className ?? "text-ink/40"}`}>
                      {row.sendStatus === "FAILED"
                        ? "Failed to send"
                        : badge
                          ? badge.label
                          : /* The honest answer. A provider webhook may not
                               have arrived yet, or may not be configured at
                               all — and "not delivered" would be a lie that
                               has a recruiter chasing someone who has it. */
                            "Sent, delivery unconfirmed"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* --- Scores --- */}
      {isComplete && report && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-4">Scores</h2>
          <div className="space-y-3.5">
            {SUB_SCORE_LABELS.map(({ key, label, note }) => {
              const value = report.subScores[key];
              // A dimension the scorer didn't return is shown as not scored,
              // not as a zero bar — the same "missing information, not a
              // clean result" rule the integrity panel above follows.
              if (typeof value !== "number") {
                return (
                  <div key={key}>
                    <div className="flex items-baseline justify-between gap-3 mb-1">
                      <span className="text-sm text-ink/80">{label}</span>
                      <span className="font-mono text-sm font-semibold text-ink/35">Not scored</span>
                    </div>
                    <div className="h-1.5 bg-ink/8 rounded-full overflow-hidden" />
                    <p className="text-xs text-ink/40 mt-1">
                      The scorer didn&apos;t return this dimension — it isn&apos;t a low score.
                    </p>
                  </div>
                );
              }
              return (
                <div key={key}>
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <span className="text-sm text-ink/80">{label}</span>
                    <span className={`font-mono text-sm font-semibold ${scoreColor(value)}`}>{value}</span>
                  </div>
                  <div className="h-1.5 bg-ink/8 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${value >= 75 ? "bg-sage" : value >= 50 ? "bg-gold" : "bg-coral"}`}
                      style={{ width: `${value}%` }}
                    />
                  </div>
                  {note && <p className="text-xs text-ink/40 mt-1">{note}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isComplete && report && (
        <div className="grid sm:grid-cols-2 gap-4 mb-6">
          <div className="bg-white border border-line rounded-2xl p-6">
            <h3 className="font-semibold text-ink text-sm mb-3">Strengths</h3>
            <ul className="space-y-2">
              {report.strengths.map((s, i) => (
                <li key={i} className="text-sm text-ink/70 leading-relaxed">• {s}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white border border-line rounded-2xl p-6">
            <h3 className="font-semibold text-ink text-sm mb-3">Concerns</h3>
            <ul className="space-y-2">
              {report.weaknesses.map((w, i) => (
                <li key={i} className="text-sm text-ink/70 leading-relaxed">• {w}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* --- Whole-interview recording (realtime interviews) ---
          A conversational interview has no per-answer boundaries, so it
          produces one continuous recording. Shown above the transcript
          because it IS the primary record. */}
      {isComplete && session?.recordingUrl && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">Recording</h2>
          <p className="text-xs text-ink/50 mb-4">
            The full conversation
            {session.recordingDurationMs
              ? ` — ${Math.round(session.recordingDurationMs / 60000)} min`
              : ""}
            . This is the primary record; the transcript below is machine-generated.
          </p>
          <video src={session.recordingUrl} controls preload="metadata" className="w-full rounded-xl bg-ink/90 aspect-video" />
        </div>
      )}

      {isComplete && !session?.recordingUrl && session?.recordingDurationMs && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">Recording</h2>
          <p className="text-xs text-ink/50">
            The {Math.round(session.recordingDurationMs / 60000)}-minute recording of this interview has passed its
            retention period and been deleted. The transcript below is kept.
          </p>
        </div>
      )}

      {/* --- Transcript + recordings, question by question --- */}
      {isComplete && turns.length > 0 && (
        <div className="bg-white border border-line rounded-2xl p-6 mb-6">
          <h2 className="font-display text-lg text-ink font-semibold mb-1">
            {session?.recordingUrl || session?.recordingDurationMs ? "Transcript" : "Answers"}
          </h2>
          <p className="text-xs text-ink/50 mb-5">
            The recording is the primary record — the transcript is machine-generated and can misread names and
            technical terms.
          </p>

          <div className="space-y-7">
            {turns.map((turn) => (
              <div key={turn.turnIndex}>
                <p className="font-mono text-xs uppercase tracking-wide text-ink/40 mb-1.5">
                  Question {turn.turnIndex + 1}
                </p>
                <p className="font-display text-base text-ink font-semibold leading-snug mb-3">{turn.questionText}</p>

                {turn.videoUrl ? (
                  <video
                    src={turn.videoUrl}
                    controls
                    preload="metadata"
                    className="w-full rounded-xl bg-ink/90 mb-3 aspect-video"
                  />
                ) : session?.recordingUrl || session?.recordingDurationMs ? null : (
                  /* Suppressed entirely when the interview has a single
                     whole-conversation recording: a realtime interview has
                     no per-answer clips by design, and saying "no recording
                     was saved" under every question would read as data loss
                     when the full recording is sitting right above. */
                  <p className="text-xs text-ink/40 bg-muted rounded-lg px-3 py-2 mb-3">
                    {/* videoDurationMs outliving videoPath is the retention
                        sweep's signature (see interview-video-retention.ts):
                        it keeps the duration precisely so this can say the
                        recording expired, rather than implying none was ever
                        made — which would look like a capture failure and
                        send the recruiter chasing a bug. */}
                    {turn.videoDurationMs
                      ? `The ${Math.round(turn.videoDurationMs / 1000)}s recording for this answer has passed its retention period and been deleted. The transcript below is kept.`
                      : "No recording was saved for this answer."}
                  </p>
                )}

                <div className="bg-muted rounded-xl px-4 py-3">
                  <span className="font-semibold text-ink/45 text-xs uppercase tracking-wide block mb-1">Transcript</span>
                  <p className="text-sm text-ink/75 leading-relaxed">
                    {turn.answerText ?? <span className="text-ink/40">No answer was given.</span>}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isComplete && report && report.exampleBetterAnswers.length > 0 && (
        <details className="bg-white border border-line rounded-2xl p-6 mb-6">
          <summary className="font-display text-lg text-ink font-semibold cursor-pointer">
            What a stronger answer could have looked like
          </summary>
          <p className="text-xs text-ink/50 mt-1.5 mb-4">
            Generated for context on the scoring — not a claim about what this candidate could or couldn&apos;t do.
          </p>
          <div className="space-y-4">
            {report.exampleBetterAnswers.map((ex, i) => (
              <div key={i}>
                <p className="text-sm font-semibold text-ink mb-1">{ex.question}</p>
                <p className="text-sm text-ink/65 leading-relaxed">{ex.suggestion}</p>
              </div>
            ))}
          </div>
        </details>
      )}

      <p className="text-xs text-ink/45 leading-relaxed">
        These scores are AI-generated from a transcript and are one input among several. They are not a hiring
        recommendation, and shouldn&apos;t be the only basis for a decision about this candidate.
      </p>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/recruiter/interview-invites"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink/50 hover:text-ink mb-5"
    >
      <ArrowLeft size={15} /> All AI interviews
    </Link>
  );
}
