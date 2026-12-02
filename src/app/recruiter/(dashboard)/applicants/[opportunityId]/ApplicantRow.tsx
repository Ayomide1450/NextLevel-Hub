"use client";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronDown, CalendarClock, Sparkles, Check, ClipboardList } from "lucide-react";
import ApplicationMessageThread from "@/components/ui/ApplicationMessageThread";
import ApplicationTimeline from "@/components/ui/ApplicationTimeline";
import SendOfferForm from "@/components/ui/SendOfferForm";
import RequestDocumentForm from "@/components/ui/RequestDocumentForm";
import DocumentRequestsList from "@/components/ui/DocumentRequestsList";
import { formatSalaryRange } from "@/lib/salary";
import { pipelineStatusLabel } from "./pipeline";
import { titleCase } from "@/lib/format-enum";
import type { InterviewReport } from "@/lib/voice-interview-ai";
import { useNonce } from "@/components/NonceProvider";
import ScreeningInterviewVideo from "./ScreeningInterviewVideo";
import SendAssessmentForm from "./SendAssessmentForm";
import DeleteApplicantButton from "./DeleteApplicantButton";

const STATUSES = ["APPLIED", "UNDER_REVIEW", "SHORTLISTED", "SCREENING", "ASSESSMENT", "INTERVIEW", "FINAL_INTERVIEW", "REFERENCE_CHECK", "OFFER", "ACCEPTED", "REJECTED"];
const NOTIFIABLE = ["INTERVIEW", "FINAL_INTERVIEW", "OFFER", "REJECTED"];

const STATUS_DOT: Record<string, string> = {
  APPLIED: "bg-ink/40", UNDER_REVIEW: "bg-ink/50", SHORTLISTED: "bg-gold/70", SCREENING: "bg-gold/70",
  ASSESSMENT: "bg-gold", INTERVIEW: "bg-teal", FINAL_INTERVIEW: "bg-teal", REFERENCE_CHECK: "bg-teal",
  OFFER: "bg-teal", ACCEPTED: "bg-teal",
  REJECTED: "bg-coral",
};

const SUB_SCORE_LABELS: Record<keyof InterviewReport["subScores"], string> = {
  contentRelevance: "Content relevance",
  structureAndClarity: "Structure & clarity",
  specificityAndExamples: "Specificity & examples",
  communicationSkills: "Communication skills",
  confidence: "Confidence (from wording)",
  roleFit: "Role fit",
  professionalism: "Professionalism",
};

function scoreTone(score: number) {
  if (score >= 80) return "text-teal";
  if (score >= 60) return "text-gold-deep";
  return "text-coral";
}

function barTone(score: number) {
  if (score >= 80) return "bg-teal";
  if (score >= 60) return "bg-gold";
  return "bg-coral";
}

function initials(name: string) {
  return name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

// Compact version of the candidate-facing report page's own layout
// (src/app/app/interviews/[id]/report/page.tsx) — recruiters can't reach
// that page directly (middleware blocks RECRUITER role from all of /app/*),
// so this renders the same report data inline on the applicant's card
// instead of linking out to a page they'd never be able to open.
function ScreeningReportCard({ overallScore, report }: { overallScore: number | null; report: InterviewReport }) {
  const nonce = useNonce();
  // Bar widths are data-driven (the candidate's actual score), so they can't
  // be a static CSS class — a nonce'd <style> tag replaces the old style=""
  // attribute (see FadeInSection.tsx for the same pattern and why). One
  // useId() per card instance, combined with each subscore's own key, keeps
  // selectors unique even when several applicant cards render at once.
  const cardId = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className="bg-white border border-line rounded-xl p-3.5">
      <div className="flex items-center justify-between mb-2.5">
        <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wide text-ink/40">
          <Sparkles size={12} className="text-teal" /> AI screening interview
        </span>
        <span className={`font-display text-lg font-semibold ${scoreTone(overallScore ?? 0)}`}>{overallScore ?? "—"}</span>
      </div>
      <div className="space-y-2 mb-3">
        {(Object.entries(report.subScores) as [keyof InterviewReport["subScores"], number | undefined][])
          .filter((entry): entry is [keyof InterviewReport["subScores"], number] => typeof entry[1] === "number")
          .map(([key, value]) => (
            <div key={key}>
              <div className="flex items-center justify-between text-[10.5px] mb-0.5">
                <span className="text-ink/55">{SUB_SCORE_LABELS[key]}</span>
                <span className={`font-mono font-semibold ${scoreTone(value)}`}>{value}</span>
              </div>
              <div className="h-1 bg-muted rounded-full overflow-hidden">
                <style nonce={nonce}>{`[data-bar-id="${cardId}-${key}"]{width:${value}%}`}</style>
                <div data-bar-id={`${cardId}-${key}`} className={`h-full rounded-full ${barTone(value)}`} />
              </div>
            </div>
          ))}
      </div>
      {report.strengths.length > 0 && (
        <p className="text-[11px] text-ink/70 mb-1"><strong className="text-ink">Strengths:</strong> {report.strengths.slice(0, 2).join(" ")}</p>
      )}
      {report.weaknesses.length > 0 && (
        <p className="text-[11px] text-ink/70"><strong className="text-ink">Areas to improve:</strong> {report.weaknesses.slice(0, 2).join(" ")}</p>
      )}
      <p className="text-[10px] text-ink/35 mt-2">Confidence is inferred from wording only, not tone of voice — one input among several, not a decision.</p>
    </div>
  );
}

/**
 * Where an applicant's timed assessment currently stands.
 *
 * Deliberately shows the three scoring layers as three distinguishable
 * states rather than one number. A null score with a non-null autoScore is
 * "the machine scored it, nobody has signed it off" — and `score` is the
 * only one a human wrote, which is what has to stay answerable months later
 * if a rejection is ever challenged. See the scoring note in CLAUDE.md.
 *
 * "Submitted, not yet reviewed" is therefore never rendered as a result.
 */
function AssessmentStateCard({
  assessment,
}: {
  assessment: {
    id: string; status: string;
    score: number | null; autoScore: number | null; maxScore: number | null;
    submittedAt: string | null; dueAt: string | null;
  };
}) {
  const { status, score, autoScore, maxScore } = assessment;
  const out = maxScore ? ` / ${maxScore}` : "";

  return (
    <div className="bg-white border border-line rounded-xl p-3.5">
      <div className="flex items-center justify-between mb-1.5">
        <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wide text-ink/40">
          <ClipboardList size={12} className="text-teal" /> Timed assessment
        </span>
        {score !== null ? (
          <span className={`font-display text-lg font-semibold ${scoreTone(maxScore ? (score / maxScore) * 100 : score)}`}>
            {score}
            <span className="text-xs text-ink/40 font-normal">{out}</span>
          </span>
        ) : null}
      </div>

      {status === "SENT" ? (
        <p className="text-[11px] text-gold-deep font-semibold">
          Sent — not started yet
          {assessment.dueAt ? ` (start by ${new Date(assessment.dueAt).toLocaleDateString()})` : ""}
        </p>
      ) : status === "STARTED" ? (
        <p className="text-[11px] text-gold-deep font-semibold">In progress</p>
      ) : status === "EXPIRED" ? (
        <p className="text-[11px] text-ink/50">The window closed before they started it.</p>
      ) : score !== null ? (
        <p className="text-[11px] text-ink/50">Reviewed and scored.</p>
      ) : (
        <p className="text-[11px] text-ink/60">
          Submitted{assessment.submittedAt ? ` ${new Date(assessment.submittedAt).toLocaleDateString()}` : ""} —{" "}
          <strong className="text-ink">not reviewed yet</strong>
          {autoScore !== null ? `. Auto-scored ${autoScore}${out}, pending sign-off.` : "."}
        </p>
      )}

      <Link
        href={`/recruiter/assessments/result/${assessment.id}`}
        className="inline-block mt-2 text-[11px] font-semibold text-teal hover:text-teal-light"
      >
        Open the full report →
      </Link>
    </div>
  );
}

export default function ApplicantRow({
  id, name, email, gender, status, recruiterNotes, interviewRound, interviewScheduledAt, interviewConfirmedAt, interviewScore, screeningAnswers, skillMatch, matchScore, aiFitSummary, tags, viewedAt, withdrawnAt, currentOffer, screening, assessment, selected, onToggleSelect,
}: {
  id: string; name: string; email: string; gender?: string | null; status: string; recruiterNotes: string | null;
  interviewRound: number; interviewScheduledAt: string | null; interviewConfirmedAt?: string | null; interviewScore: number | null;
  screeningAnswers?: { question: string; answer: string }[];
  skillMatch?: { matchedSkills: string[]; totalSkills: number; percentage: number };
  matchScore?: number | null;
  aiFitSummary?: { strengths: string; concerns: string; recommendedNextStep: string } | null;
  tags?: string[];
  viewedAt?: string | null;
  withdrawnAt?: string | null;
  currentOffer?: { status: string; amount: number | null; currency: string | null; period: string | null } | null;
  screening?: { id: string; status: string; overallScore: number | null; report: InterviewReport | null } | null;
  assessment?: {
    id: string; status: string;
    score: number | null; autoScore: number | null; maxScore: number | null;
    submittedAt: string | null; dueAt: string | null;
  } | null;
  // Multi-select for the list view's bulk-action bar — omitted entirely on
  // Kanban cards, where drag-and-drop already covers single-card movement.
  selected?: boolean;
  onToggleSelect?: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  // Optimistic — set immediately on first expand rather than waiting on
  // router.refresh() to bring the real viewedAt back down, so the "Seen"
  // badge appears right away and a second click can't double-fire the call.
  const [localViewedAt, setLocalViewedAt] = useState(viewedAt);
  const [requestingScreening, setRequestingScreening] = useState(false);
  const [screeningError, setScreeningError] = useState("");
  const [notes, setNotes] = useState(recruiterNotes || "");
  const [scheduleDate, setScheduleDate] = useState("");
  const [showSchedule, setShowSchedule] = useState(false);
  const [showAnswers, setShowAnswers] = useState(false);
  const [showMessages, setShowMessages] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [showDocuments, setShowDocuments] = useState(false);
  const [pendingStatus, setPendingStatus] = useState("");
  const [messageDraft, setMessageDraft] = useState("");
  // Compact by default (LinkedIn Recruiter-style card) — the full editor
  // (status change, notes, scheduling, screening answers, messaging) only
  // renders once expanded, so a Kanban column full of candidates stays
  // genuinely scannable instead of everyone's whole toolkit showing at once.
  const [expanded, setExpanded] = useState(false);

  async function updateApplication(body: Record<string, unknown>) {
    setLoading(true);
    // A status change failing silently left the dropdown showing the OLD
    // status with no indication the click did nothing — surface it, but
    // skip the alert for the notes-autosave case (body.status is
    // undefined there), where a popup on every blur would be obnoxious.
    try {
      const res = await fetch(`/api/recruiter/applications/${id}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok && body.status !== undefined) alert("Couldn't update this candidate's status — please try again.");
    } catch {
      if (body.status !== undefined) alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(false);
      router.refresh();
    }
  }

  async function handleRequestScreening() {
    setRequestingScreening(true);
    setScreeningError("");
    try {
      const res = await fetch(`/api/recruiter/applications/${id}/request-screening`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send the screening interview.");
      router.refresh();
    } catch (err) {
      setScreeningError(err instanceof Error ? err.message : "Couldn't reach the server — check your connection and try again.");
    } finally {
      setRequestingScreening(false);
    }
  }

  async function removeTag(tag: string) {
    await updateApplication({ tags: (tags || []).filter((t) => t !== tag) });
  }

  // The candidate-facing "your application was viewed" signal — fired once,
  // the first time this card is actually opened (not just visible in a
  // list), same trigger LinkedIn/Indeed use. Guarded by localViewedAt so a
  // recruiter re-expanding the same card later never re-fires it.
  function handleToggleExpand() {
    setExpanded((v) => !v);
    if (!localViewedAt) {
      setLocalViewedAt(new Date().toISOString());
      fetch(`/api/recruiter/applications/${id}/mark-viewed`, { method: "POST" }).catch(() => {});
    }
  }

  async function handleSchedule() {
    if (!scheduleDate) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/recruiter/applications/${id}/schedule-interview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduledAt: scheduleDate }),
      });
      if (!res.ok) alert("Couldn't schedule the interview — please try again.");
    } catch {
      alert("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(false);
      setShowSchedule(false);
      router.refresh();
    }
  }

  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden">
      <button onClick={handleToggleExpand} className="w-full flex items-center gap-3 p-4 text-left hover:bg-muted/40 transition-colors">
        {onToggleSelect && (
          <input
            type="checkbox"
            checked={!!selected}
            onChange={onToggleSelect}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${name}`}
            className="w-4 h-4 flex-shrink-0 accent-ink"
          />
        )}
        <span className="w-9 h-9 rounded-full bg-ink text-white text-[11px] font-semibold flex items-center justify-center flex-shrink-0">
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-ink truncate">{name}</div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status] || "bg-ink/30"}`} />
            <span className="text-[11px] text-ink/50">{pipelineStatusLabel(status)}</span>
            {gender && <span className="text-[11px] text-ink/30">· {gender}</span>}
            {interviewRound > 0 && <span className="text-[11px] text-ink/30">· Round {interviewRound}</span>}
            {localViewedAt && <span className="text-[11px] text-teal/70">· Seen</span>}
            {withdrawnAt && <span className="text-[11px] font-semibold text-coral">· Withdrawn</span>}
            {tags && tags.length > 0 && tags.map((tag) => (
              <span key={tag} className="font-mono text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-gold/10 text-gold-deep">{tag}</span>
            ))}
          </div>
        </div>
        {matchScore != null ? (
          <span
            className={`font-mono text-[10.5px] font-semibold px-2 py-1 rounded-md flex-shrink-0 ${
              matchScore >= 60 ? "bg-teal/10 text-teal" : matchScore >= 30 ? "bg-gold/10 text-gold-deep" : "bg-muted text-ink/40"
            }`}
            title="AI-assisted match score — blends skills, resume, and semantic fit"
          >
            {matchScore}% match
          </span>
        ) : skillMatch && skillMatch.totalSkills > 0 ? (
          <span
            className={`font-mono text-[10.5px] font-semibold px-2 py-1 rounded-md flex-shrink-0 ${
              skillMatch.percentage >= 60 ? "bg-teal/10 text-teal" : skillMatch.percentage >= 30 ? "bg-gold/10 text-gold-deep" : "bg-muted text-ink/40"
            }`}
            title={skillMatch.matchedSkills.length > 0 ? `Matched: ${skillMatch.matchedSkills.join(", ")}` : "No skill overlap found"}
          >
            {skillMatch.percentage}% match
          </span>
        ) : null}
        <ChevronDown size={15} className={`text-ink/30 flex-shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-line pt-3">
          <p className="text-xs text-ink/50 mb-3">{email}</p>

          {tags && tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {tags.map((tag) => (
                <span key={tag} className="flex items-center gap-1 font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-gold/10 text-gold-deep">
                  {tag}
                  <button onClick={() => removeTag(tag)} aria-label={`Remove tag ${tag}`} className="text-gold-deep/50 hover:text-coral">×</button>
                </span>
              ))}
            </div>
          )}

          {aiFitSummary && (
            <div className="bg-muted rounded-xl p-3.5 mb-3 space-y-1.5">
              <p className="text-[10px] font-mono uppercase tracking-wide text-ink/40 mb-1">AI fit summary — a starting point, not a decision</p>
              <p className="text-xs text-ink/80"><strong className="text-ink">Strengths:</strong> {aiFitSummary.strengths}</p>
              <p className="text-xs text-ink/80"><strong className="text-ink">Concerns:</strong> {aiFitSummary.concerns}</p>
              <p className="text-xs text-ink/80"><strong className="text-ink">Suggested next step:</strong> {aiFitSummary.recommendedNextStep}</p>
            </div>
          )}

          <div className="mb-3">
            {!screening ? (
              <>
                <button
                  onClick={handleRequestScreening}
                  disabled={requestingScreening}
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-teal hover:text-teal-light disabled:opacity-50"
                >
                  <Sparkles size={12} /> {requestingScreening ? "Sending..." : "Request AI screening interview"}
                </button>
                {screeningError && <p className="text-[11px] text-coral mt-1">{screeningError}</p>}
              </>
            ) : screening.status === "DELETED" ? (
              <span className="text-[11px] text-ink/40">AI screening interview was deleted.</span>
            ) : screening.status === "IN_PROGRESS" ? (
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-gold-deep">
                <Sparkles size={12} /> AI screening interview sent — awaiting completion
              </span>
            ) : screening.report ? (
              <ScreeningReportCard overallScore={screening.overallScore} report={screening.report} />
            ) : (
              <span className="text-[11px] text-ink/40">AI screening interview ended without enough answers to score.</span>
            )}
            {screening && screening.status !== "IN_PROGRESS" && screening.status !== "DELETED" && (
              <ScreeningInterviewVideo sessionId={screening.id} />
            )}
          </div>

          {/* The assessment stage, for applicants. Rendered as a sibling of
              the screening block rather than inside it: the two are
              independent steps and an applicant can legitimately be assessed
              without ever sitting an AI screening. */}
          <div className="mb-3">
            {!assessment ? (
              <SendAssessmentForm applicationId={id} candidateName={name} />
            ) : (
              <AssessmentStateCard assessment={assessment} />
            )}
          </div>

          {skillMatch && skillMatch.totalSkills > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {skillMatch.matchedSkills.length > 0 ? (
                skillMatch.matchedSkills.map((skill) => (
                  <span key={skill} className="font-mono text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-teal/10 text-teal">
                    {skill}
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-ink/40">No overlap between this candidate&apos;s skills and this listing.</span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3 mb-3">
            {screeningAnswers && screeningAnswers.length > 0 && (
              <button onClick={() => setShowAnswers((v) => !v)} className="text-[11px] font-semibold text-teal">
                {showAnswers ? "Hide" : "View"} screening answers ({screeningAnswers.length})
              </button>
            )}
            <button onClick={() => setShowMessages((v) => !v)} className="text-[11px] font-semibold text-ink/50 hover:text-ink">
              {showMessages ? "Hide" : "Message candidate"}
            </button>
            <button onClick={() => setShowActivity((v) => !v)} className="text-[11px] font-semibold text-ink/50 hover:text-ink">
              {showActivity ? "Hide" : "View"} activity
            </button>
            <button onClick={() => setShowDocuments((v) => !v)} className="text-[11px] font-semibold text-ink/50 hover:text-ink">
              {showDocuments ? "Hide" : "View"} documents
            </button>
          </div>

          <select
            aria-label={`Status for ${name}`}
            value={status}
            onChange={(e) => {
              if (NOTIFIABLE.includes(e.target.value) && e.target.value !== status) {
                setPendingStatus(e.target.value);
              } else {
                updateApplication({ status: e.target.value });
              }
            }}
            disabled={loading}
            className="w-full border border-line-2 rounded-lg px-2.5 py-1.5 text-xs bg-white mb-3"
          >
            {STATUSES.map((s) => <option key={s} value={s}>{pipelineStatusLabel(s)}</option>)}
          </select>

          {pendingStatus && (
            <div className="bg-gold/5 border border-gold/20 rounded-xl p-4 mb-3">
              <p className="text-xs font-semibold text-ink mb-2">
                Moving to <span className="text-gold-deep">{pipelineStatusLabel(pendingStatus)}</span> — add a message for the candidate (they&apos;ll get this by email):
              </p>
              <textarea
                aria-label="Message for the candidate"
                value={messageDraft}
                onChange={(e) => setMessageDraft(e.target.value)}
                placeholder={pendingStatus === "REJECTED" ? "Optional — a considerate note goes a long way" : "Optional — e.g. interview details or next steps"}
                className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs bg-white min-h-[60px] mb-2"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    updateApplication({ status: pendingStatus, candidateMessage: messageDraft });
                    setPendingStatus("");
                    setMessageDraft("");
                  }}
                  disabled={loading}
                  className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
                >
                  Confirm and notify
                </button>
                <button onClick={() => { setPendingStatus(""); setMessageDraft(""); }} className="text-xs text-ink/50">Cancel</button>
              </div>
            </div>
          )}

          {showAnswers && screeningAnswers && screeningAnswers.length > 0 && (
            <div className="bg-teal/5 border border-teal/20 rounded-xl p-4 mb-3 space-y-3">
              {screeningAnswers.map((qa, i) => (
                <div key={i}>
                  <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-0.5">{qa.question}</p>
                  <p className="text-sm text-ink">{qa.answer}</p>
                </div>
              ))}
            </div>
          )}

          {showMessages && (
            <div className="mb-3">
              <ApplicationMessageThread applicationId={id} myRole="RECRUITER" />
            </div>
          )}

          {showActivity && (
            <div className="bg-muted rounded-xl p-4 mb-3">
              <ApplicationTimeline applicationId={id} />
            </div>
          )}

          {showDocuments && (
            <div className="bg-muted rounded-xl p-4 mb-3 space-y-3">
              <DocumentRequestsList applicationId={id} viewerRole="RECRUITER" />
              <RequestDocumentForm applicationId={id} />
            </div>
          )}

          {interviewRound > 0 && (
            <div className="bg-muted rounded-lg p-3 mb-3 text-xs text-ink/70">
              Round {interviewRound}
              {interviewScheduledAt ? (
                <>
                  {` — ${new Date(interviewScheduledAt).toLocaleString()}`}
                  {interviewConfirmedAt ? (
                    <>
                      {" · "}
                      <span className="inline-flex items-center gap-1 text-teal font-semibold">
                        <Check size={11} /> Confirmed
                      </span>
                      {" · "}
                      <Link href={`/interview/${id}`} className="text-teal font-semibold">Join interview room</Link>
                    </>
                  ) : (
                    <>
                      {" · "}
                      <span className="text-gold-deep font-semibold">Awaiting candidate confirmation</span>
                    </>
                  )}
                </>
              ) : (
                <> — not currently scheduled</>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 items-center mb-3">
            {!showSchedule ? (
              <button onClick={() => setShowSchedule(true)} className="text-xs font-semibold text-teal">
                Schedule {interviewRound > 0 ? "next round" : "interview"}
              </button>
            ) : (
              <div className="w-full">
                <label htmlFor={`schedule-date-${id}`} className="text-[11px] font-semibold text-ink/65 mb-1.5 flex items-center gap-1.5">
                  <CalendarClock size={13} className="text-ink/40" /> Interview date &amp; time
                </label>
                <input
                  id={`schedule-date-${id}`}
                  type="datetime-local"
                  value={scheduleDate}
                  onChange={(e) => setScheduleDate(e.target.value)}
                  className="w-full border-[1.5px] border-line-2 rounded-lg px-3 py-2.5 text-sm mb-2"
                />
                <div className="flex gap-2">
                  <button onClick={handleSchedule} disabled={loading || !scheduleDate} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
                    Confirm
                  </button>
                  <button onClick={() => setShowSchedule(false)} className="text-xs text-ink/50">Cancel</button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 items-center mb-3">
            {currentOffer && (
              <div className="w-full bg-muted rounded-lg p-3 text-xs text-ink/70 mb-1">
                Offer:{" "}
                <span className={`font-semibold ${currentOffer.status === "ACCEPTED" ? "text-teal" : currentOffer.status === "DECLINED" ? "text-ink/40" : "text-gold-deep"}`}>
                  {titleCase(currentOffer.status)}
                </span>
                {formatSalaryRange({ salaryMin: currentOffer.amount, salaryMax: currentOffer.amount, salaryCurrency: currentOffer.currency, salaryPeriod: currentOffer.period }) &&
                  ` — ${formatSalaryRange({ salaryMin: currentOffer.amount, salaryMax: currentOffer.amount, salaryCurrency: currentOffer.currency, salaryPeriod: currentOffer.period })}`}
              </div>
            )}
            {(!currentOffer || currentOffer.status === "DECLINED") && <SendOfferForm applicationId={id} />}
          </div>

          <input
            aria-label="Your notes on this candidate"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => updateApplication({ recruiterNotes: notes })}
            placeholder="Your notes on this candidate"
            className="w-full border border-line-2 rounded-lg px-3 py-2 text-xs"
          />

          {/* Last on the card and visually quiet on purpose. It is the one
              irreversible action here, so it should never sit next to the
              pipeline controls a recruiter uses all day. */}
          <div className="mt-4 pt-3 border-t border-line">
            <DeleteApplicantButton applicationId={id} candidateName={name} />
          </div>
        </div>
      )}
    </div>
  );
}
