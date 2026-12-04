"use client";
import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { readJsonResponse } from "@/lib/read-json-response";
import {
  Video,
  Plus,
  Loader2,
  ShieldAlert,
  ChevronRight,
  Mail,
  X,
  CheckCircle2,
  AlertCircle,
  Info,
  Trash2,
  RotateCcw,
  BellRing,
  LifeBuoy,
  UserX,
  Search,
} from "lucide-react";
import { INTERVIEW_STAGES, interviewStageLabel, isClosedStage } from "@/lib/interview-stage";
import {
  classifyInvite,
  INVITE_VIEW_LABELS,
  INVITE_WORKING_VIEWS,
  type InviteWorkingView,
} from "@/lib/interview-invite-views";

type Invite = {
  id: string;
  candidateName: string;
  candidateEmail: string;
  roleTitle: string;
  status: string;
  stage: string;
  stageUpdatedAt: string | null;
  // Server-computed: what this candidate can actually be moved to. "AI
  // interview" drops out once they've sat it — offering it would mark a
  // finished interview as not-yet-done, and nothing behind the option would
  // re-run anything.
  allowedStages?: string[];
  deletedAt: string | null;
  expiresAt: string;
  createdAt: string;
  startedAt: string | null;
  emailSentAt: string | null;
  session: { id: string; status: string; overallScore: number | null; completedAt: string | null } | null;
  // How many problems the candidate reported while sitting this interview.
  openIssueCount?: number;
  // What the email provider said happened to the last thing we sent them.
  // `status: null` means no webhook has arrived — "not confirmed", NOT
  // "not delivered". Rendering those two the same would have a recruiter
  // chasing someone who already has the email.
  delivery?: {
    status: "DELIVERED" | "BOUNCED" | "COMPLAINED" | "DEFERRED" | null;
    statusAt: string | null;
    detail: string | null;
    sendStatus: string;
    sentAt: string | null;
  } | null;
};

// Only the states worth interrupting a recruiter for get a visible badge.
// A confirmed delivery is the expected case and says "nothing to do here",
// so it stays quiet; a bounce is the one that needs acting on today.
const DELIVERY_BADGES: Record<string, { label: string; className: string; title: string }> = {
  BOUNCED: {
    label: "Email bounced",
    className: "bg-coral/10 text-coral",
    title: "The address rejected it permanently — this candidate never got it. Check the address.",
  },
  COMPLAINED: {
    label: "Marked as spam",
    className: "bg-coral/10 text-coral",
    title: "Delivered, then reported as spam by the recipient.",
  },
  DEFERRED: {
    label: "Delayed",
    className: "bg-gold/15 text-gold-deep",
    title: "The receiving server is deferring it — still being retried.",
  },
  DELIVERED: {
    label: "Delivered",
    className: "bg-sage/15 text-sage",
    title: "The receiving mail server accepted it.",
  },
};

// Completed interviews are separated from in-progress and not-started ones
// rather than interleaved by date. They're the only rows that carry a score,
// a report to read, and a decision to make — a recruiter opening this page
// is almost always coming to act on those, and a date-sorted mixed list
// buries them behind every invite that was just sent out.
//
// Order is by what needs attention: finished work first, then interviews
// underway, then invites still waiting on the candidate, then dead rows.
//
// `remindGroup` is what puts a "Remind all" button on a section header. Only
// the two sections where a nudge means anything have one, and they're separate
// buttons rather than one page-level "remind everyone": the two groups get
// different emails (start vs. resume) and a recruiter normally wants to chase
// exactly one of them.
/** Sentinel for "no stage filter". Not a stage value, so it can't collide. */
const ALL_STAGES = "__ALL__";

const SECTIONS = [
  {
    key: "COMPLETED",
    label: "Completed",
    statuses: ["COMPLETED"],
    empty: "No completed interviews yet.",
    remindGroup: null,
  },
  {
    key: "STARTED",
    label: "In progress",
    statuses: ["STARTED"],
    empty: "Nobody is mid-interview right now.",
    remindGroup: "IN_PROGRESS",
    remindLabel: "Remind all to finish",
  },
  {
    key: "PENDING",
    label: "Not started",
    statuses: ["PENDING"],
    empty: "No invites waiting on a candidate.",
    remindGroup: "NOT_STARTED",
    remindLabel: "Remind all to start",
  },
  {
    key: "CLOSED",
    label: "Expired & revoked",
    statuses: ["EXPIRED", "REVOKED"],
    empty: "Nothing expired or revoked.",
    remindGroup: null,
  },
] as const satisfies readonly {
  key: string;
  label: string;
  statuses: readonly string[];
  empty: string;
  remindGroup: "NOT_STARTED" | "IN_PROGRESS" | null;
  remindLabel?: string;
}[];

/**
 * The Closed tab groups by DECISION, not by invite status.
 *
 * Reported as a bug, and it was one: a candidate the recruiter had closed out
 * by hand still appeared under a heading reading "Expired & revoked". Both
 * halves of that were true of the invite and neither was true of what had
 * happened — the recruiter made a decision, and the invite merely happens to
 * carry a lapsed timestamp underneath it. Grouping a closed candidate by the
 * state of their invite describes the paperwork instead of the outcome, and
 * reads as though the close-out never took effect.
 *
 * Rejected is split by WHO decided for the same reason the close-out trail
 * records an actor: "we rejected them" and "they never took it" are different
 * facts about a person, and the second must never be presented as the first.
 */
const CLOSED_SECTIONS = [
  { key: "ACCEPTED", label: "Hired", stages: ["ACCEPTED"] },
  { key: "REJECTED", label: "Rejected", stages: ["REJECTED"] },
] as const;

/** Revoked invites: switched off, never a decision about the person. */
const REVOKED_SECTION = { key: "REVOKED", label: "Invite revoked" } as const;

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-ink/5 text-ink/60",
  STARTED: "bg-gold/15 text-gold-deep",
  COMPLETED: "bg-sage/15 text-sage",
  EXPIRED: "bg-ink/5 text-ink/40",
  REVOKED: "bg-coral/10 text-coral",
};

// Every stage opens the compose step, so the recruiter gets the same opt-in
// choice on every move rather than only on the four decision points. Must
// stay in sync with NOTIFIABLE_STAGES in the route, which is what actually
// enforces it. "AI interview" is excluded: it's where everyone starts, so
// there's no move TO it worth announcing.
const NOTIFIABLE_STAGES: string[] = [
  "SHORTLISTED",
  "ASSESSMENT",
  "FINAL_INTERVIEW",
  "REFERENCE_CHECK",
  "OFFER",
  "ACCEPTED",
  "REJECTED",
];

// Only the stages that carry a signal get their own colour: a decision made
// (hired/rejected) and the late stages worth spotting at a glance. Everything
// else stays neutral so the list doesn't read like a traffic light.
const STAGE_STYLES: Record<string, string> = {
  INTERVIEW: "bg-sage/15 text-sage",
  SHORTLISTED: "bg-gold/15 text-gold-deep",
  ASSESSMENT: "bg-ink/5 text-ink/60",
  FINAL_INTERVIEW: "bg-gold/15 text-gold-deep",
  REFERENCE_CHECK: "bg-ink/5 text-ink/60",
  OFFER: "bg-sage/15 text-sage",
  ACCEPTED: "bg-sage/25 text-sage",
  REJECTED: "bg-coral/10 text-coral",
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
  const [view, setView] = useState<InviteWorkingView | "deleted">("active");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [remindBusy, setRemindBusy] = useState<string | null>(null);
  // The batch close-out is two steps on purpose — see closeOutAll below.
  // `null` means the confirmation isn't open; a number is the count the
  // recruiter is being asked to approve.
  const [closeOutPreview, setCloseOutPreview] = useState<number | null>(null);
  const [closeOutBusy, setCloseOutBusy] = useState(false);
  // Kept separate from actionError: the result of a batch send is normally
  // good news ("4 reminded") and shouldn't render in the red error strip.
  const [remindNotice, setRemindNotice] = useState("");
  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState<string>(ALL_STAGES);

  /**
   * Counts come from the UNFILTERED list, and every stage that has somebody
   * in it gets a chip even when the current filter hides them — otherwise
   * filtering to Offer removes the only control that gets you back out, and
   * the chip row reshuffles under the cursor on every click.
   *
   * Stages with nobody in them are dropped: a recruiter with four candidates
   * does not need nine chips reading zero. "All" is always present, so the
   * row never disappears entirely.
   */
  /**
   * All three working views come from the SAME fetch — the server scope for
   * the active list is "not deleted", which already includes completed,
   * rejected and revoked rows. Only Deleted is a different query, because it
   * is a different scope rather than a different slice.
   */
  const viewInvites = useMemo(() => {
    if (!invites || view === "deleted") return invites ?? [];
    return invites.filter((invite) => classifyInvite(invite) === view);
  }, [invites, view]);

  /** Tab counts, from the whole list rather than the current slice. */
  const viewCounts = useMemo(() => {
    const counts: Record<InviteWorkingView, number> = { active: 0, awaiting: 0, closed: 0 };
    for (const invite of invites ?? []) counts[classifyInvite(invite)] += 1;
    return counts;
  }, [invites]);

  const stageCounts = useMemo(() => {
    const rows = viewInvites;
    const counts = new Map<string, number>();
    for (const invite of rows) {
      counts.set(invite.stage, (counts.get(invite.stage) ?? 0) + 1);
    }
    return [
      { value: ALL_STAGES, label: "All", count: rows.length },
      ...INTERVIEW_STAGES.filter((stage) => (counts.get(stage.value) ?? 0) > 0).map((stage) => ({
        value: stage.value,
        label: stage.label,
        count: counts.get(stage.value) ?? 0,
      })),
    ];
  }, [viewInvites]);

  /**
   * Searching looks across ALL the working tabs, not just the one you are on.
   *
   * This was the actual reported bug, and a sharp one: a recruiter went
   * looking for a named candidate in Awaiting decision, searched for their
   * email, and got nothing — because that candidate had been moved to a later
   * stage and so lived in a different tab. A search that silently scopes
   * itself to the current tab answers "is this person here" when the question
   * asked was "where is this person", and answering the first one with
   * "nothing found" reads as "this candidate does not exist".
   *
   * A tab is a place to work; a search is a way to find. The stage chips stay
   * tab-scoped, because those ARE the tab being sliced.
   */
  const visibleInvites = useMemo(() => {
    const needle = query.trim().toLowerCase();
    // `invites` already holds exactly the current scope — every non-deleted
    // row on the working tabs, the deleted ones on Deleted — so searching it
    // whole crosses tabs without ever crossing that boundary.
    const rows = needle ? (invites ?? []) : viewInvites;
    return rows.filter((invite) => {
      if (!needle && stageFilter !== ALL_STAGES && invite.stage !== stageFilter) return false;
      if (!needle) return true;
      // Role included because "who did I interview for this role" is as
      // common a question as looking up one person by name.
      return (
        invite.candidateName.toLowerCase().includes(needle) ||
        invite.candidateEmail.toLowerCase().includes(needle) ||
        invite.roleTitle.toLowerCase().includes(needle)
      );
    });
  }, [invites, viewInvites, query, stageFilter]);

  const filtering = stageFilter !== ALL_STAGES || query.trim().length > 0;

  /**
   * How the rows on screen are grouped, which depends on what the recruiter
   * is doing — and all three cases answer a different question.
   *
   * - **Searching**: grouped by TAB, so a result found somewhere else says
   *   where it lives. "Awaiting decision 0 / Interviews 1" is the answer to
   *   "where is this person"; a flat list of one row is not.
   * - **Closed**: grouped by DECISION. Invite status is the wrong axis here —
   *   see CLOSED_SECTIONS.
   * - **Otherwise**: grouped by invite status, which is what tells a
   *   recruiter who still needs chasing.
   */
  type RenderSection = {
    key: string;
    label: string;
    rows: Invite[];
    remindGroup: "NOT_STARTED" | "IN_PROGRESS" | null;
    remindLabel?: string;
  };
  const renderSections: RenderSection[] = useMemo(() => {
    const byTab = (): RenderSection[] =>
      INVITE_WORKING_VIEWS.map((tab) => ({
        key: tab,
        label: INVITE_VIEW_LABELS[tab],
        rows: visibleInvites.filter((i) => classifyInvite(i) === tab),
        remindGroup: null,
      }));

    const byDecision = (): RenderSection[] => [
      ...CLOSED_SECTIONS.map((section) => ({
        key: section.key,
        label: section.label,
        rows: visibleInvites.filter((i) => (section.stages as readonly string[]).includes(i.stage)),
        remindGroup: null,
      })),
      {
        key: REVOKED_SECTION.key,
        label: REVOKED_SECTION.label,
        // Everything in this tab that got here WITHOUT a decision — i.e. a
        // revoked invite. Derived rather than matched on status, so it can
        // never leave a row with no group to sit in.
        rows: visibleInvites.filter((i) => !isClosedStage(i.stage)),
        remindGroup: null,
      },
    ];

    const byStatus = (): RenderSection[] =>
      SECTIONS.map((section) => ({
        key: section.key,
        label: section.label,
        rows: visibleInvites.filter((i) =>
          (section.statuses as readonly string[]).includes(i.status)
        ),
        remindGroup: section.remindGroup,
        remindLabel: "remindLabel" in section ? section.remindLabel : undefined,
      }));

    const groups =
      query.trim() && view !== "deleted"
        ? byTab()
        : view === "closed"
          ? byDecision()
          : byStatus();

    // An empty group is dropped rather than shown with its empty copy — four
    // "nothing here" cards on a page with two real interviews is noise.
    return groups.filter((group) => group.rows.length > 0);
  }, [visibleInvites, view, query]);

  const load = useCallback(() => {
    const query = view === "deleted" ? "?view=deleted" : "";
    fetch(`/api/recruiter/interview-invites${query}`)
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
  }, [view]);

  useEffect(load, [load]);

  // One helper for every row action (stage change, delete, restore, purge) —
  // they all POST the same endpoint and all want the same reload-on-success
  // and surfaced-error behaviour.
  const runAction = useCallback(
    async (inviteId: string, body: Record<string, unknown>) => {
      setBusyId(inviteId);
      setActionError("");
      try {
        const res = await fetch(`/api/recruiter/interview-invites/${inviteId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "That didn't work — please try again.");
        // The stage change succeeded even if the email didn't, so this is a
        // notice on a successful action rather than an error — but it has to
        // be said, or the recruiter believes a candidate was told something
        // they never received.
        if (body.notifyCandidate === true) {
          setActionError(
            data.notified
              ? ""
              : "Stage updated, but the email to the candidate didn't send. Let them know another way."
          );
        }
        load();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

  // Chases a whole group in one click. The per-candidate 6-hour cooldown is
  // enforced server-side, so a second click is mostly a no-op — which is why
  // the result is reported as a count rather than assumed.
  const remindGroup = useCallback(
    async (group: "NOT_STARTED" | "IN_PROGRESS") => {
      setRemindBusy(group);
      setActionError("");
      setRemindNotice("");
      try {
        const res = await fetch("/api/recruiter/interview-invites/remind", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ group }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Couldn't send those reminders.");

        const parts: string[] = [];
        parts.push(data.sent === 1 ? "Reminded 1 candidate." : `Reminded ${data.sent} candidates.`);
        // Stated explicitly rather than folded into the total: a recruiter who
        // clicks and sees "Reminded 0" needs to know the reason is "they were
        // already chased this morning", not "this button is broken".
        if (data.skippedRecent > 0) {
          parts.push(
            `${data.skippedRecent} ${data.skippedRecent === 1 ? "was" : "were"} already reminded in the last few hours, so ${data.skippedRecent === 1 ? "it was" : "they were"} skipped.`
          );
        }
        // "Already had it" is NOT a failure and must not be worded as one.
        // This line used to read "N didn't send — let them know another way"
        // for candidates the automatic sweep had already emailed, which sent
        // recruiters chasing people who had in fact been contacted.
        if (data.alreadyDelivered > 0) {
          parts.push(
            `${data.alreadyDelivered} ${data.alreadyDelivered === 1 ? "had" : "had"} already been sent this exact reminder, so ${data.alreadyDelivered === 1 ? "it wasn't" : "they weren't"} sent twice.`
          );
        }
        // Not a failure and not a skip — the link in that email would be
        // dead, so the only thing that helps is a fresh one. Says the action,
        // not just the reason.
        if (data.expiredNeedsResend > 0) {
          parts.push(
            `${data.expiredNeedsResend} ${data.expiredNeedsResend === 1 ? "invite has" : "invites have"} expired, so a reminder would link to a dead page — use Resend on ${data.expiredNeedsResend === 1 ? "that one" : "those"} to issue a fresh 48-hour link.`
          );
        }
        if (data.failed > 0) {
          parts.push(
            `${data.failed} genuinely didn't send — let them know another way. The reason is on each candidate's timeline.`
          );
        }
        setRemindNotice(parts.join(" "));
        load();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setRemindBusy(null);
      }
    },
    [load]
  );

  // Asks the server how many people this would email, and shows that number
  // before anything is sent. Deliberately NOT one click: unlike a reminder,
  // this closes real applications and tells real people they're out, and a
  // recruiter cannot undo an email. The count comes from the same query that
  // then acts, so what they approve is what happens.
  const openCloseOutConfirm = useCallback(async () => {
    setCloseOutBusy(true);
    setActionError("");
    setRemindNotice("");
    try {
      const res = await fetch("/api/recruiter/interview-invites/close-out");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't check expired candidates.");
      if (!data.count) {
        setRemindNotice(
          "No expired candidates to close out — everyone who missed their window has already been closed, or has been moved somewhere else in your pipeline."
        );
        return;
      }
      setCloseOutPreview(data.count);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setCloseOutBusy(false);
    }
  }, []);

  const closeOutAll = useCallback(async () => {
    setCloseOutBusy(true);
    setActionError("");
    setCloseOutPreview(null);
    try {
      const res = await fetch("/api/recruiter/interview-invites/close-out", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't close those candidates out.");

      const parts: string[] = [];
      parts.push(
        data.closed === 1
          ? "Closed out 1 candidate and emailed them."
          : `Closed out ${data.closed} candidates and emailed them.`
      );
      // Not a failure: somebody moved them in the meantime, and that decision
      // outranks this button.
      if (data.alreadyMoved > 0) {
        parts.push(
          `${data.alreadyMoved} ${data.alreadyMoved === 1 ? "had" : "had"} already been decided on, so ${data.alreadyMoved === 1 ? "it was" : "they were"} left alone.`
        );
      }
      // The one case that strands a real person, so it is said plainly and
      // names the action.
      if (data.emailFailed > 0) {
        parts.push(
          `${data.emailFailed} ${data.emailFailed === 1 ? "was" : "were"} closed but the email didn't send — let ${data.emailFailed === 1 ? "them" : "those candidates"} know another way. The reason is on each candidate's timeline.`
        );
      }
      if (data.failed > 0) {
        parts.push(`${data.failed} couldn't be closed at all — try again shortly.`);
      }
      // 25 per click, so a bigger backlog needs another press rather than
      // silently stopping short.
      if (data.considered === 25) {
        parts.push("That's the maximum per click — press it again if more are waiting.");
      }
      setRemindNotice(parts.join(" "));
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setCloseOutBusy(false);
    }
  }, [load]);

  // One named candidate. Allowed from any stage but a final one, because
  // clicking a specific person's button IS a decision about that person —
  // the batch above is the one that has to stay cautious.
  const closeOutOne = useCallback(
    async (inviteId: string) => {
      setBusyId(inviteId);
      setActionError("");
      setRemindNotice("");
      try {
        const res = await fetch("/api/recruiter/interview-invites/close-out", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inviteId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Couldn't close that candidate out.");
        setRemindNotice(
          data.outcome === "EMAIL_FAILED"
            ? `${data.candidateName} was closed out, but the email didn't send — let them know another way.`
            : `${data.candidateName} was closed out and emailed.`
        );
        load();
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setBusyId(null);
      }
    },
    [load]
  );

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

      {(loadError || actionError) && (
        <div className="flex items-start gap-2 text-coral bg-coral/10 border border-coral/30 rounded-xl px-4 py-3 text-sm mt-6">
          <ShieldAlert size={15} className="shrink-0 mt-0.5" />
          {loadError || actionError}
        </div>
      )}

      {remindNotice && (
        <div className="flex items-start gap-2 text-ink/70 bg-sage/10 border border-sage/30 rounded-xl px-4 py-3 text-sm mt-6">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-sage" />
          <span className="flex-1">{remindNotice}</span>
          <button onClick={() => setRemindNotice("")} className="text-ink/35 hover:text-ink/70 shrink-0">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Deleted interviews live behind their own tab rather than being mixed
          into the pipeline with a strikethrough — this list is what a
          recruiter works from, and a deleted candidate is not part of it. */}
      {!showForm && (
        <div className="flex items-center gap-1 mt-6 border-b border-line overflow-x-auto">
          {(["active", "awaiting", "closed", "deleted"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => {
                if (tab === view) return;
                // Only Deleted is a different query. The other three are
                // slices of the same fetch, so switching between them must
                // NOT blank the list — doing so would throw away rows it is
                // about to re-render and flash a spinner for nothing.
                if (tab === "deleted" || view === "deleted") setInvites(null);
                setLoadError("");
                setActionError("");
                // A stage filter from the previous tab would silently hide
                // everything in this one (Rejected, carried into Awaiting
                // decision, matches nobody by definition).
                setStageFilter(ALL_STAGES);
                setView(tab);
              }}
              className={`text-sm font-semibold px-3 py-2 -mb-px border-b-2 whitespace-nowrap transition-colors ${
                view === tab ? "border-gold text-ink" : "border-transparent text-ink/45 hover:text-ink/70"
              }`}
            >
              {INVITE_VIEW_LABELS[tab]}
              {/* No count on Deleted: it is a different query, so the number
                  isn't loaded unless you're already looking at it. */}
              {tab !== "deleted" && invites && (
                <span className="ml-1.5 text-xs font-mono text-ink/35">{viewCounts[tab]}</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Find one person, or everyone at one stage.
          The sections below group by invite STATUS — whether they sat the
          interview — which answers "who still needs chasing" and answers
          nothing at all about "who is awaiting an offer". A candidate moved to
          Offer or Hired stays in the Completed pile, in date order, with their
          stage legible only as a small badge on the row. Past a handful of
          candidates that is unfindable, which is how a real offer gets
          forgotten.
          Filtered in the browser over the rows already loaded rather than as a
          query param: it keeps the counts honest and instant, and the list is
          capped at 200 server-side anyway, so there is nothing a round-trip
          would reveal that is not already here. */}
      {!showForm && invites && invites.length > 0 && (
        <div className="mt-5">
          <div className="relative mb-3">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/35 pointer-events-none"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, email or role"
              aria-label="Search candidates"
              className="w-full border border-line rounded-lg pl-9 pr-3 py-2 text-sm text-ink bg-paper focus:outline-none focus:border-ink/30"
            />
          </div>

          {/* One chip is not a filter. Awaiting decision is all one stage by
              definition, so the row would be a single dead "All" button. And
              the chips slice the current tab, which is meaningless while a
              search is crossing all of them. */}
          <div
            className={`flex items-center gap-1.5 flex-wrap ${
              stageCounts.length < 3 || view === "deleted" || query.trim() ? "hidden" : ""
            }`}
          >
            {stageCounts.map(({ value, label, count }) => (
              <button
                key={value}
                onClick={() => setStageFilter(value)}
                aria-pressed={stageFilter === value}
                className={`text-xs font-semibold rounded-lg px-2.5 py-1.5 border transition-colors ${
                  stageFilter === value
                    ? "border-ink/25 bg-ink text-white"
                    : "border-line text-ink/60 hover:text-ink hover:border-ink/25"
                }`}
              >
                {label}
                <span
                  className={`ml-1.5 font-mono ${
                    stageFilter === value ? "text-white/60" : "text-ink/35"
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!invites && !loadError && <p className="text-sm text-ink/40 mt-8">Loading...</p>}

      {invites && invites.length === 0 && !showForm && view === "deleted" && (
        <div className="bg-white border border-line rounded-2xl p-10 text-center mt-6">
          <Trash2 size={22} className="text-ink/25 mx-auto mb-3" />
          <p className="font-display text-lg text-ink font-semibold mb-1.5">Nothing deleted</p>
          <p className="text-sm text-ink/60 max-w-md mx-auto">
            Interviews you delete land here. They keep their transcript, scores and recordings, so you can restore
            one if you deleted the wrong candidate.
          </p>
        </div>
      )}

      {/* Any working tab, not just the first: with no interviews at all,
          every one of the three is empty for the same reason. */}
      {invites && invites.length === 0 && !showForm && view !== "deleted" && (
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

      {invites && invites.length > 0 && view === "deleted" && visibleInvites.length > 0 && (
        <div className="mt-6 bg-white border border-line rounded-2xl divide-y divide-line">
          {visibleInvites.map((invite) => (
            <InviteRow
              key={invite.id}
              invite={invite}
              view={view}
              canAct={canInviteCandidates === true}
              busy={busyId === invite.id}
              onAction={runAction}
            />
          ))}
        </div>
      )}

      {/* An empty TAB is not an empty search — it means nobody is at that
          point in the process, which is ordinary and often good news. */}
      {invites && invites.length > 0 && view !== "deleted" && viewInvites.length === 0 && (
        <div className="bg-white border border-line rounded-2xl p-10 text-center mt-6">
          <CheckCircle2 size={22} className="text-ink/25 mx-auto mb-3" />
          <p className="font-display text-lg text-ink font-semibold mb-1.5">
            {view === "awaiting" ? "Nobody waiting on you" : "Nothing closed yet"}
          </p>
          <p className="text-sm text-ink/60 max-w-md mx-auto">
            {view === "awaiting"
              ? "Candidates land here the moment they finish their interview, and leave it as soon as you move them somewhere — shortlisted, assessment, rejected. An empty list means you're up to date."
              : "Candidates you hire or reject end up here, along with invites you revoked and ones that expired without being taken. Nothing is deleted — it's just out of your way."}
          </p>
        </div>
      )}

      {/* A filter that matches nobody has to say so. Falling through to the
          empty-tab card above would claim the tab itself is empty. */}
      {invites && invites.length > 0 && visibleInvites.length === 0 && (view === "deleted" || viewInvites.length > 0) && (
        <div className="bg-white border border-line rounded-2xl p-8 text-center mt-5">
          <p className="text-sm text-ink/70 font-semibold mb-1">No candidates match</p>
          <p className="text-sm text-ink/55 mb-4">
            {query.trim()
              ? view === "deleted"
                ? `No deleted candidate matches "${query.trim()}".`
                : /* Searching spans every tab, so there is nowhere else to
                     look — say so, rather than leaving them to check the
                     other three by hand. */
                  `No candidate matches "${query.trim()}" on any tab.`
              : `Nobody is at ${interviewStageLabel(stageFilter)} right now.`}
          </p>
          <button
            onClick={() => {
              setQuery("");
              setStageFilter(ALL_STAGES);
            }}
            className="text-xs font-semibold text-ink border border-line hover:border-ink/25 rounded-lg px-3 py-1.5"
          >
            Clear filters
          </button>
        </div>
      )}

      {invites && invites.length > 0 && view !== "deleted" && visibleInvites.length > 0 && (
        <div className="mt-6 space-y-6">
          {renderSections.map((section) => {
            const rows = section.rows;
            return (
              <section key={section.key}>
                {/* A lone header is noise: in Awaiting decision every row is
                    COMPLETED by definition, so "COMPLETED 3" above a list of
                    three restates the tab in a different word. Kept while
                    searching even then, because there the header is the
                    answer — it names the tab the match was found in. */}
                <div
                  className={`flex items-center gap-2 mb-2 px-1 ${
                    renderSections.length < 2 && !query.trim() ? "hidden" : ""
                  }`}
                >
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-ink/45">{section.label}</h2>
                  <span className="text-xs font-mono text-ink/35">{rows.length}</span>
                  {/* Hidden while filtering: this button reminds everyone in
                      the status group server-side, not the rows on screen, so
                      offering it next to a filtered count of 3 would send 30
                      emails and read as a bug. */}
                  {section.remindGroup && canInviteCandidates && !filtering && (
                    <button
                      onClick={() => remindGroup(section.remindGroup!)}
                      disabled={remindBusy !== null}
                      className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-ink/70 hover:text-ink border border-line hover:border-ink/25 rounded-lg px-2.5 py-1.5 disabled:opacity-50 transition-colors"
                    >
                      {remindBusy === section.remindGroup ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <BellRing size={13} />
                      )}
                      {section.remindLabel}
                    </button>
                  )}
                  {/* Lives on the expired section because that is where the
                      candidates actually are: "EXPIRED" is computed from the
                      deadline, so a PENDING invite past its window renders
                      here, not under Not started. */}
                  {section.key === "CLOSED" && canInviteCandidates && (
                    <button
                      onClick={openCloseOutConfirm}
                      disabled={closeOutBusy || closeOutPreview !== null}
                      className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-ink/70 hover:text-ink border border-line hover:border-ink/25 rounded-lg px-2.5 py-1.5 disabled:opacity-50 transition-colors"
                    >
                      {closeOutBusy ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <UserX size={13} />
                      )}
                      Close out expired
                    </button>
                  )}
                </div>

                {/* The confirmation names the number and spells out what the
                    candidates will be told, because an email cannot be taken
                    back once it's sent. */}
                {section.key === "CLOSED" && closeOutPreview !== null && (
                  <div className="bg-muted border border-line rounded-xl px-4 py-3.5 mb-2">
                    <p className="text-sm text-ink/80 mb-1">
                      Close out{" "}
                      <strong className="text-ink">
                        {closeOutPreview} {closeOutPreview === 1 ? "candidate" : "candidates"}
                      </strong>{" "}
                      who never completed their interview?
                    </p>
                    <p className="text-xs text-ink/55 mb-3">
                      {closeOutPreview === 1 ? "They move" : "They each move"} to Rejected and{" "}
                      {closeOutPreview === 1 ? "gets" : "get"} an email saying the window closed without a
                      completed submission, inviting a reply if something went wrong technically. It never
                      mentions a score. Anyone you&apos;ve already moved elsewhere in your pipeline is left
                      alone, and this can&apos;t be undone.
                    </p>
                    <div className="flex items-center gap-3 flex-wrap">
                      <button
                        onClick={closeOutAll}
                        disabled={closeOutBusy}
                        className="bg-coral text-white font-semibold text-sm px-4 py-2 rounded-lg disabled:opacity-50"
                      >
                        Yes, close out {closeOutPreview === 1 ? "them" : `all ${closeOutPreview}`}
                      </button>
                      <button
                        onClick={() => setCloseOutPreview(null)}
                        className="text-sm font-semibold text-ink/50 hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-line rounded-2xl divide-y divide-line">
                  {rows.map((invite) => (
                    <InviteRow
                      key={invite.id}
                      invite={invite}
                      view={view}
                      canAct={canInviteCandidates === true}
                      busy={busyId === invite.id}
                      onAction={runAction}
                      onCloseOut={closeOutOne}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function InviteRow({
  invite,
  view,
  canAct,
  busy,
  onAction,
  onCloseOut,
}: {
  invite: Invite;
  view: InviteWorkingView | "deleted";
  canAct: boolean;
  busy: boolean;
  onAction: (inviteId: string, body: Record<string, unknown>) => void;
  /** Absent in the Deleted tab, where there is nothing to close out. */
  onCloseOut?: (inviteId: string) => void;
}) {
  const [confirming, setConfirming] = useState<"delete" | "purge" | "close-out" | null>(null);
  const [pendingStage, setPendingStage] = useState<string | null>(null);
  const [notifyCandidate, setNotifyCandidate] = useState(false);
  const [candidateMessage, setCandidateMessage] = useState("");
  const isComplete = invite.status === "COMPLETED";

  function closeCompose() {
    setPendingStage(null);
    setNotifyCandidate(false);
    setCandidateMessage("");
  }

  return (
    <div className="px-5 py-4 first:rounded-t-2xl last:rounded-b-2xl hover:bg-muted/40 transition-colors">
      <div className="flex items-center gap-4">
        <Link href={`/recruiter/interview-invites/${invite.id}`} className="min-w-0 flex-1">
          <p className="font-semibold text-ink text-sm truncate">{invite.candidateName}</p>
          <p className="text-xs text-ink/50 truncate">
            {invite.roleTitle} · {invite.candidateEmail}
          </p>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            {/* A bounce is why a "didn't bother to start" candidate didn't
                start, and it's invisible without this. */}
            {invite.delivery?.status && DELIVERY_BADGES[invite.delivery.status] && (
              <span
                title={invite.delivery.detail || DELIVERY_BADGES[invite.delivery.status].title}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                  DELIVERY_BADGES[invite.delivery.status].className
                }`}
              >
                {DELIVERY_BADGES[invite.delivery.status].label}
              </span>
            )}
            {/* The send itself failed — we never reached a provider. Separate
                from a bounce, and the only one that's our fault. */}
            {invite.delivery?.sendStatus === "FAILED" && (
              <span
                title="We couldn't hand this email to a provider at all. Resend it."
                className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-coral/10 text-coral"
              >
                Email failed to send
              </span>
            )}
            {Boolean(invite.openIssueCount) && (
              <span
                title="This candidate reported a problem during their interview. Open their report to read it."
                className="flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-gold/15 text-gold-deep"
              >
                <LifeBuoy size={10} />
                {invite.openIssueCount === 1 ? "Reported a problem" : `${invite.openIssueCount} problems reported`}
              </span>
            )}
          </div>
        </Link>

        {/* Only shown once complete — a score mid-interview would be a
            partial judgement, and there isn't one until the report
            is generated anyway. */}
        {isComplete && invite.session?.overallScore !== null && invite.session && (
          <span className="font-mono text-sm font-semibold text-ink shrink-0">{invite.session.overallScore}/100</span>
        )}

        {/* The stage carries the decision, so in the Completed section it
            replaces the status chip rather than sitting next to it — "Complete"
            alongside "Rejected" is one redundant word and one real one. */}
        {view !== "deleted" && isComplete ? (
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-lg shrink-0 ${
              STAGE_STYLES[invite.stage] ?? "bg-sage/15 text-sage"
            }`}
          >
            {interviewStageLabel(invite.stage)}
          </span>
        ) : (
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-lg shrink-0 ${STATUS_STYLES[invite.status] ?? "bg-ink/5 text-ink/50"}`}
          >
            {STATUS_LABELS[invite.status] ?? invite.status}
          </span>
        )}

        <Link href={`/recruiter/interview-invites/${invite.id}`} className="shrink-0">
          <ChevronRight size={16} className="text-ink/25" />
        </Link>
      </div>

      {view !== "deleted" && isComplete && canAct && (
        <div className="flex items-center gap-2 flex-wrap mt-3 pl-0">
          <label className="text-xs text-ink/45" htmlFor={`stage-${invite.id}`}>
            Move to
          </label>
          <select
            id={`stage-${invite.id}`}
            value={invite.stage}
            disabled={busy}
            onChange={(e) => {
              const next = e.target.value;
              // A stage the candidate can be told about opens the compose
              // step instead of saving straight away, so the decision to
              // email is made deliberately and with the wording in view.
              if (NOTIFIABLE_STAGES.includes(next)) {
                setPendingStage(next);
                return;
              }
              onAction(invite.id, { action: "set-stage", stage: next });
            }}
            className="text-xs border border-line-2 rounded-lg px-2 py-1.5 bg-white text-ink disabled:opacity-50"
          >
            {INTERVIEW_STAGES.filter(
              (stage) => !invite.allowedStages || invite.allowedStages.includes(stage.value)
            ).map((stage) => (
              <option key={stage.value} value={stage.value}>
                {stage.label}
              </option>
            ))}
          </select>

          {confirming === "delete" ? (
            <span className="flex items-center gap-2 text-xs">
              <span className="text-ink/60">Delete this interview?</span>
              <button
                onClick={() => {
                  setConfirming(null);
                  onAction(invite.id, { action: "delete" });
                }}
                disabled={busy}
                className="font-semibold text-coral disabled:opacity-50"
              >
                Yes, delete
              </button>
              <button onClick={() => setConfirming(null)} className="text-ink/50">
                Cancel
              </button>
            </span>
          ) : (
            <button
              onClick={() => setConfirming("delete")}
              disabled={busy}
              className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 hover:text-coral disabled:opacity-50 ml-auto"
            >
              <Trash2 size={13} /> Delete
            </button>
          )}
          {busy && <Loader2 size={13} className="animate-spin text-ink/40" />}
        </div>
      )}

      {/* One expired candidate, closed out by name. Only on EXPIRED rows:
          a revoked invite was switched off by the recruiter, so telling that
          candidate their window closed without a submission would blame them
          for our own withdrawal — the route refuses it too. Already-rejected
          rows are skipped, since there is nothing left to close. */}
      {view !== "deleted" &&
        !isComplete &&
        canAct &&
        onCloseOut &&
        invite.status === "EXPIRED" &&
        invite.stage !== "REJECTED" && (
          <div className="flex items-center gap-2 flex-wrap mt-3">
            {confirming === "close-out" ? (
              <span className="flex items-center gap-2 text-xs">
                <span className="text-ink/60">
                  Email {invite.candidateName.split(" ")[0] || "them"} to say their interview wasn&apos;t
                  completed, and move them to Rejected?
                </span>
                <button
                  onClick={() => {
                    setConfirming(null);
                    onCloseOut(invite.id);
                  }}
                  disabled={busy}
                  className="font-semibold text-coral disabled:opacity-50"
                >
                  Yes, close out
                </button>
                <button onClick={() => setConfirming(null)} className="text-ink/50">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                onClick={() => setConfirming("close-out")}
                disabled={busy}
                className="flex items-center gap-1.5 text-xs font-semibold text-ink/50 hover:text-coral disabled:opacity-50"
              >
                <UserX size={13} /> Close out
              </button>
            )}
            {busy && <Loader2 size={13} className="animate-spin text-ink/40" />}
          </div>
        )}

      {/* Compose step for the stages a candidate can be told about. The
          stage is saved either way — the only question here is whether the
          candidate hears about it, and in whose words. */}
      {view !== "deleted" && isComplete && canAct && pendingStage && (
        <div className="bg-muted rounded-xl px-4 py-3.5 mt-3">
          <p className="text-sm text-ink/80 mb-2.5">
            Move <strong className="text-ink">{invite.candidateName}</strong> to{" "}
            <strong className="text-ink">{interviewStageLabel(pendingStage)}</strong>.
          </p>

          <label className="flex items-start gap-2 text-sm text-ink/75 mb-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifyCandidate}
              onChange={(e) => setNotifyCandidate(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Email {invite.candidateName.split(" ")[0] || "the candidate"} about this
              <span className="block text-xs text-ink/45 mt-0.5">
                Sent under your company&apos;s name, with replies going to your company inbox. Never mentions
                their score.
              </span>
            </span>
          </label>

          {notifyCandidate && (
            <textarea
              value={candidateMessage}
              onChange={(e) => setCandidateMessage(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Optional note in your own words — shown to the candidate above your company name."
              className="w-full rounded-lg border border-line-2 bg-white px-3 py-2 text-sm text-ink mb-2.5"
            />
          )}

          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={() => {
                const stage = pendingStage;
                closeCompose();
                onAction(invite.id, {
                  action: "set-stage",
                  stage,
                  notifyCandidate,
                  candidateMessage: candidateMessage.trim() || undefined,
                });
              }}
              disabled={busy}
              className="bg-gold text-ink font-semibold text-sm px-4 py-2 rounded-lg disabled:opacity-50"
            >
              {notifyCandidate ? "Move and send email" : "Move without emailing"}
            </button>
            <button onClick={closeCompose} className="text-sm font-semibold text-ink/50 hover:text-ink">
              Cancel
            </button>
            {busy && <Loader2 size={13} className="animate-spin text-ink/40" />}
          </div>
        </div>
      )}

      {view === "deleted" && canAct && (
        <div className="flex items-center gap-3 flex-wrap mt-3 text-xs">
          <span className="text-ink/45">
            Deleted{invite.deletedAt ? ` ${new Date(invite.deletedAt).toLocaleDateString()}` : ""}
          </span>
          <button
            onClick={() => onAction(invite.id, { action: "restore" })}
            disabled={busy}
            className="flex items-center gap-1.5 font-semibold text-ink/70 hover:text-ink disabled:opacity-50"
          >
            <RotateCcw size={13} /> Restore
          </button>
          {confirming === "purge" ? (
            <span className="flex items-center gap-2">
              {/* Spelled out, because this one really is unrecoverable. */}
              <span className="text-ink/60">Permanently delete the recordings, transcript and report?</span>
              <button
                onClick={() => {
                  setConfirming(null);
                  onAction(invite.id, { action: "delete-permanently" });
                }}
                disabled={busy}
                className="font-semibold text-coral disabled:opacity-50"
              >
                Yes, delete forever
              </button>
              <button onClick={() => setConfirming(null)} className="text-ink/50">
                Cancel
              </button>
            </span>
          ) : (
            <button
              onClick={() => setConfirming("purge")}
              disabled={busy}
              className="flex items-center gap-1.5 font-semibold text-ink/50 hover:text-coral disabled:opacity-50 ml-auto"
            >
              <Trash2 size={13} /> Delete permanently
            </button>
          )}
          {busy && <Loader2 size={13} className="animate-spin text-ink/40" />}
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
  status:
    | "SENT"
    | "ALREADY_INVITED"
    | "ALREADY_INTERVIEWED"
    | "DUPLICATE"
    | "INVALID"
    | "EMAIL_FAILED"
    | "RATE_LIMITED"
    | "FAILED";
  message?: string;
};

const RESULT_LABELS: Record<InviteResult["status"], string> = {
  SENT: "Invite sent",
  ALREADY_INVITED: "Already invited",
  ALREADY_INTERVIEWED: "Already interviewed",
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
      // Guarded rather than a bare res.json(): a batch of sequential email
      // sends can outlive the function's own limit, and the HTML error page
      // the platform returns then surfaced to the recruiter as "Unexpected
      // token '<'". Worse than cryptic — a timed-out batch has already sent
      // some of the invites, so "it failed" would invite a full re-send and
      // double-invite everyone who got through.
      const parsed = await readJsonResponse<{ error?: string; results?: InviteResult[] }>(res);
      if (!parsed.ok) throw new Error(parsed.message);
      const data = parsed.data;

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
