"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ClipboardList, Clock } from "lucide-react";
import { useReviewedTemplates, describeMinutes } from "./useReviewedTemplates";

// Sends one timed assessment to every selected applicant in a single request.
//
// The route already accepted an array of applicationIds and answered with a
// per-candidate result array; the only thing missing was a control. Doing it
// in ONE request rather than N is not just tidier: the route sends emails
// sequentially inside its loop on purpose (concurrent sends trip the email
// provider's own rate limit) and charges the rate limit per candidate, so a
// browser firing 20 parallel single-send requests would be rate-limited into
// a half-sent batch with no record of where it stopped.

// Mirrors MAX_CANDIDATES_PER_REQUEST in api/recruiter/assessments. Duplicated
// deliberately — the server is the enforcement point, this copy only exists
// so a recruiter is told before sending rather than after, and a stale copy
// degrades to a server error rather than to an over-sized send.
const MAX_PER_REQUEST = 25;

type Result = {
  inviteId: string;
  candidateName: string;
  status: "SENT" | "ALREADY_SENT" | "NOT_FOUND" | "EMAIL_FAILED" | "RATE_LIMITED" | "FAILED";
  message?: string;
};

// Every status gets its own line, and the wording distinguishes what the
// recruiter must ACT on from what merely happened. ALREADY_SENT is not a
// failure; EMAIL_FAILED means the test exists and the candidate was never
// told, which is the one outcome that silently strands somebody.
const OUTCOME_COPY: Record<Result["status"], { label: string; tone: string }> = {
  SENT: { label: "sent", tone: "text-teal" },
  ALREADY_SENT: { label: "already had this assessment", tone: "text-ink/55" },
  EMAIL_FAILED: { label: "created, but the email didn't go out — tell them another way", tone: "text-gold-deep" },
  RATE_LIMITED: { label: "not sent, you hit the sending limit — retry these shortly", tone: "text-gold-deep" },
  NOT_FOUND: { label: "couldn't be found", tone: "text-coral" },
  FAILED: { label: "failed to send", tone: "text-coral" },
};

const ORDER: Result["status"][] = ["SENT", "ALREADY_SENT", "EMAIL_FAILED", "RATE_LIMITED", "NOT_FOUND", "FAILED"];

export default function BulkSendAssessment({
  applicationIds,
  onSent,
}: {
  applicationIds: string[];
  onSent: () => void;
}) {
  const router = useRouter();
  const { templates, error: loadError, load } = useReviewedTemplates();
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [extraMinutes, setExtraMinutes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const count = applicationIds.length;
  const overCap = count > MAX_PER_REQUEST;

  async function handleSend() {
    if (!templateId || overCap) return;
    setSending(true);
    setError("");
    setResults(null);
    try {
      const parsedExtra = Number.parseInt(extraMinutes, 10);
      const res = await fetch("/api/recruiter/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId,
          applicationIds,
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          extraTimeSeconds: Number.isFinite(parsedExtra) && parsedExtra > 0 ? parsedExtra * 60 : 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send those assessments.");

      // Always render the per-candidate breakdown rather than a count. "20
      // sent" is the wrong summary when three of them were already sent and
      // one email bounced, and a bulk action is exactly where a single
      // stranded candidate is easiest to lose.
      const list = (data.results ?? []) as Result[];
      setResults(list);
      router.refresh();
      // Keep the selection only if something still needs attention; a clean
      // batch should clear so the recruiter isn't left holding 20 checkboxes.
      if (list.every((r) => r.status === "SENT" || r.status === "ALREADY_SENT")) onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSending(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs font-semibold text-gold disabled:opacity-40"
      >
        <ClipboardList size={12} /> Send assessment
      </button>
    );
  }

  const selected = templates?.find((t) => t.id === templateId);

  return (
    <div className="w-full bg-white text-ink border border-line rounded-xl p-3.5 mt-2">
      <div className="flex items-center justify-between mb-2.5">
        <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wide text-ink/40">
          <ClipboardList size={12} className="text-teal" /> Send assessment to {count} candidate
          {count === 1 ? "" : "s"}
        </span>
        <button
          onClick={() => {
            setOpen(false);
            setResults(null);
          }}
          className="text-[11px] text-ink/50 hover:text-ink"
        >
          Close
        </button>
      </div>

      {results ? (
        <div className="space-y-1.5">
          {ORDER.filter((status) => results.some((r) => r.status === status)).map((status) => {
            const group = results.filter((r) => r.status === status);
            return (
              <p key={status} className={`text-[11px] ${OUTCOME_COPY[status].tone}`}>
                <span className="font-semibold">{group.length}</span> {OUTCOME_COPY[status].label}
                {status !== "SENT" && (
                  <span className="text-ink/45">
                    {" — "}
                    {group.map((r) => r.candidateName || "unnamed").join(", ")}
                  </span>
                )}
              </p>
            );
          })}
        </div>
      ) : loadError ? (
        <p className="text-[11px] text-coral">{loadError}</p>
      ) : templates === null ? (
        <p className="text-[11px] text-ink/50">Loading your assessments…</p>
      ) : templates.length === 0 ? (
        <p className="text-[11px] text-ink/60">
          You have no reviewed assessments yet.{" "}
          <Link href="/recruiter/assessments" className="text-teal font-semibold hover:underline">
            Create and approve one
          </Link>{" "}
          first — nothing unreviewed can be sent to a candidate.
        </p>
      ) : (
        <div className="space-y-2.5">
          {/* Said before sending, not after: the server refuses the whole
              batch over the cap, and discovering that from an error after
              selecting 40 people means doing the selection twice. */}
          {overCap && (
            <p className="text-[11px] text-coral">
              You&apos;ve selected {count}. Assessments go out {MAX_PER_REQUEST} at a time — deselect{" "}
              {count - MAX_PER_REQUEST} and send the rest after.
            </p>
          )}

          <div>
            <label htmlFor="bulk-assessment-template" className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
              Assessment
            </label>
            <select
              id="bulk-assessment-template"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="w-full border-[1.5px] border-line-2 rounded-lg px-2.5 py-1.5 text-xs"
            >
              <option value="">Choose one…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} — {t.roleFamilyLabel}
                </option>
              ))}
            </select>
          </div>

          {selected && (
            <p className="flex items-center gap-1.5 text-[10.5px] text-ink/55">
              <Clock size={11} />
              {selected.sectionCount} sections, {selected.batteryItemCount} questions,{" "}
              {describeMinutes(selected.batterySeconds)} total — everyone selected sits the same paper.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="bulk-assessment-due" className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
                Start by (optional)
              </label>
              <input
                id="bulk-assessment-due"
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full border-[1.5px] border-line-2 rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="bulk-assessment-extra" className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
                Extra time (min)
              </label>
              <input
                id="bulk-assessment-extra"
                type="number"
                min={0}
                max={90}
                placeholder="0"
                value={extraMinutes}
                onChange={(e) => setExtraMinutes(e.target.value)}
                className="w-full border-[1.5px] border-line-2 rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
          {/* Worth stating here more than on the single-candidate form: extra
              time granted in bulk applies to EVERY selected candidate, and an
              accommodation is per-person by definition. */}
          <p className="text-[10.5px] text-ink/45">
            Extra time is an accommodation recorded alongside the standard allowance — it will apply to all{" "}
            {count} selected.
          </p>

          {error && <p className="text-[11px] text-coral">{error}</p>}

          <button
            onClick={handleSend}
            disabled={sending || !templateId || overCap}
            className="w-full bg-ink text-white rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {sending ? `Sending to ${count}…` : `Send to ${count} candidate${count === 1 ? "" : "s"}`}
          </button>
          {sending && (
            <p className="text-[10.5px] text-ink/45">
              Emails go out one at a time, so this takes a few seconds — don&apos;t close the page.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
