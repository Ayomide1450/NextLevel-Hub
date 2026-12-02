"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ClipboardList, Clock } from "lucide-react";

// Sends a timed assessment to somebody who applied to one of the recruiter's
// own postings.
//
// This closes a real dead end. The whole assessment surface is keyed on
// InterviewInvite, and an on-platform applicant has an Application (and,
// once screened, an InterviewSession) but no invite — so a recruiter who
// moved an applicant to the Assessment stage found nothing behind it, and
// the only way through was to re-type that person by hand as an off-platform
// candidate, duplicating them in the pipeline. The route now accepts
// `applicationIds` and mints one shim invite per applicant
// (ensureInviteForApplication); this is the control that drives it.
//
// Templates are fetched when the form is first opened rather than with the
// page: an applicants list of 50 would otherwise pay for this request 50
// times over to render a dropdown almost nobody expands.

type Template = {
  id: string;
  title: string;
  roleTitle: string | null;
  roleFamilyLabel: string;
  reviewedAt: string | null;
  batteryItemCount: number;
  batterySeconds: number;
  sectionCount: number;
};

function describeMinutes(seconds: number): string {
  const mins = Math.round(seconds / 60);
  return `${mins} min`;
}

export default function SendAssessmentForm({
  applicationId,
  candidateName,
}: {
  applicationId: string;
  candidateName: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [extraMinutes, setExtraMinutes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTemplates = useCallback(() => {
    fetch("/api/recruiter/assessment-templates")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Couldn't load your assessments.");
        return data.templates as Template[];
      })
      // Only reviewed templates are offered. The send route refuses an
      // unreviewed one anyway (it is the single enforcement point for "AI
      // writes, human approves"), so listing them here would only produce a
      // dropdown entry that always errors.
      .then((all) => setTemplates(all.filter((t) => t.reviewedAt)))
      .catch((err) => setError(err instanceof Error ? err.message : "Something went wrong."));
  }, []);

  useEffect(() => {
    if (open && templates === null) loadTemplates();
  }, [open, templates, loadTemplates]);

  async function handleSend() {
    if (!templateId) {
      setError("Pick an assessment to send.");
      return;
    }
    setSending(true);
    setError("");
    setNotice("");
    try {
      const parsedExtra = Number.parseInt(extraMinutes, 10);
      const res = await fetch("/api/recruiter/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId,
          applicationIds: [applicationId],
          dueAt: dueAt ? new Date(dueAt).toISOString() : null,
          extraTimeSeconds: Number.isFinite(parsedExtra) && parsedExtra > 0 ? parsedExtra * 60 : 0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send that assessment.");

      // The route answers with a per-candidate result array so one bad row
      // never sinks a batch — a batch of one still has to read its own
      // result rather than treating HTTP 201 as success. In particular
      // EMAIL_FAILED means the assessment exists and the candidate was NOT
      // told, which is the case most worth saying out loud.
      const result = (data.results ?? [])[0] as { status?: string; message?: string } | undefined;
      if (!result) throw new Error("The server didn't say what happened — check the assessment list.");

      if (result.status === "SENT") {
        setOpen(false);
        router.refresh();
        return;
      }
      if (result.status === "EMAIL_FAILED") {
        setNotice(
          `The assessment was created for ${candidateName}, but the email didn't go out. Use Resend from the assessment, or tell them another way.`
        );
        router.refresh();
        return;
      }
      setError(result.message || `Couldn't send that assessment (${result.status}).`);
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
        className="flex items-center gap-1.5 text-[11px] font-semibold text-teal hover:text-teal-light"
      >
        <ClipboardList size={12} /> Send timed assessment
      </button>
    );
  }

  const selected = templates?.find((t) => t.id === templateId);

  return (
    <div className="bg-white border border-line rounded-xl p-3.5">
      <div className="flex items-center justify-between mb-2.5">
        <span className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wide text-ink/40">
          <ClipboardList size={12} className="text-teal" /> Send timed assessment
        </span>
        <button onClick={() => setOpen(false)} className="text-[11px] text-ink/50 hover:text-ink">
          Cancel
        </button>
      </div>

      {templates === null ? (
        <p className="text-[11px] text-ink/50">Loading your assessments…</p>
      ) : templates.length === 0 ? (
        // Distinguishes "none built" from "none approved" would be nicer, but
        // both land the recruiter in the same place: the assessments page.
        <p className="text-[11px] text-ink/60">
          You have no reviewed assessments yet.{" "}
          <Link href="/recruiter/assessments" className="text-teal font-semibold hover:underline">
            Create and approve one
          </Link>{" "}
          first — nothing unreviewed can be sent to a candidate.
        </p>
      ) : (
        <div className="space-y-2.5">
          <div>
            <label htmlFor={`assessment-template-${applicationId}`} className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
              Assessment
            </label>
            <select
              id={`assessment-template-${applicationId}`}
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
              {describeMinutes(selected.batterySeconds)} total
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={`assessment-due-${applicationId}`} className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
                Start by (optional)
              </label>
              <input
                id={`assessment-due-${applicationId}`}
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                className="w-full border-[1.5px] border-line-2 rounded-lg px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor={`assessment-extra-${applicationId}`} className="text-[10.5px] font-semibold text-ink/70 mb-1 block">
                Extra time (min)
              </label>
              <input
                id={`assessment-extra-${applicationId}`}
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
          {/* Stated plainly because it is a separate column on purpose: the
              report shows the standard allowance AND the granted one, so
              "everyone got 30 minutes, this candidate was granted 40" stays
              the defensible record. */}
          <p className="text-[10.5px] text-ink/45">
            Extra time is recorded as an accommodation alongside the standard allowance, not instead of it.
          </p>

          {error && <p className="text-[11px] text-coral">{error}</p>}
          {notice && <p className="text-[11px] text-gold-deep">{notice}</p>}

          <button
            onClick={handleSend}
            disabled={sending || !templateId}
            className="w-full bg-ink text-white rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {sending ? "Sending…" : `Send to ${candidateName}`}
          </button>
        </div>
      )}
    </div>
  );
}
