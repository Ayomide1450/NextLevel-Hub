"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { formatDateOnly } from "@/lib/format";
import { categoryLabels } from "@/lib/opportunity-category-labels";

const METHOD_LABEL: Record<string, string> = {
  INTERNAL: "Applies on this platform",
  EXTERNAL: "Applies on their own site",
};

export default function SubmissionRow({
  id, title, organization, category, deadline, submitter,
  description, applicationMethod, applyUrl, eligibility, howToApply, documentsNeeded, benefits, imageUrl, country, remote, funding,
}: {
  id: string;
  title: string;
  organization: string;
  category: string;
  deadline: string | null;
  submitter: { name: string | null; email: string } | null;
  description: string;
  applicationMethod: string;
  applyUrl: string | null;
  eligibility: string | null;
  howToApply: string | null;
  documentsNeeded: string | null;
  benefits: string | null;
  imageUrl: string | null;
  country: string | null;
  remote: boolean;
  funding: string | null;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  async function act(action: "approve-submission" | "reject-submission") {
    setLoading(true);
    const res = await fetch(`/api/opportunities/${id}/${action}`, { method: "POST" });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't complete that action — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl overflow-hidden">
      <div className="p-5 flex justify-between items-center gap-3">
        <button onClick={() => setExpanded((v) => !v)} className="flex-1 text-left min-w-0">
          <div className="flex items-center gap-1.5">
            <ChevronDown size={14} className={`text-ink/40 flex-shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
            <h3 className="font-semibold text-ink text-sm truncate">{title}</h3>
          </div>
          <p className="text-xs text-ink/50 ml-[22px]">
            {organization} · {categoryLabels[category] ?? category} · {METHOD_LABEL[applicationMethod] ?? applicationMethod} · {deadline ? `Deadline ${formatDateOnly(deadline)}` : "No deadline"}
          </p>
          {submitter && (
            <p className="text-xs text-teal mt-1 ml-[22px]">
              Submitted by {submitter.name ?? submitter.email} ({submitter.email})
            </p>
          )}
        </button>
        <div className="flex gap-2 flex-shrink-0">
          <button
            onClick={() => act("approve-submission")}
            disabled={loading}
            className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
          >
            Approve
          </button>
          <button
            onClick={() => act("reject-submission")}
            disabled={loading}
            className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
          >
            Reject
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-line bg-muted/50 p-5 space-y-4">
          {imageUrl && (
            <div>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Image</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary pasted URL, admin-only review context */}
              <img src={imageUrl} alt={`Submitted cover image for ${title}`} className="max-h-40 rounded-lg border border-line" />
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            <div><span className="text-ink/50">Location:</span> <span className="text-ink">{country || "Not set"}{remote ? " · Remote" : ""}</span></div>
            <div><span className="text-ink/50">Funding:</span> <span className="text-ink">{funding || "Not set"}</span></div>
            {applicationMethod === "EXTERNAL" && (
              <div className="sm:col-span-2"><span className="text-ink/50">Apply URL:</span> <a href={applyUrl || "#"} target="_blank" rel="noreferrer" className="text-teal break-all">{applyUrl}</a></div>
            )}
          </div>
          <div>
            <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Description</p>
            <p className="text-sm text-ink/80 whitespace-pre-wrap">{description}</p>
          </div>
          {eligibility && (
            <div>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Eligibility</p>
              <p className="text-sm text-ink/80 whitespace-pre-wrap">{eligibility}</p>
            </div>
          )}
          {howToApply && (
            <div>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">How to apply</p>
              <p className="text-sm text-ink/80 whitespace-pre-wrap">{howToApply}</p>
            </div>
          )}
          {documentsNeeded && (
            <div>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Documents needed</p>
              <p className="text-sm text-ink/80 whitespace-pre-wrap">{documentsNeeded}</p>
            </div>
          )}
          {benefits && (
            <div>
              <p className="text-[11px] font-semibold text-ink/50 uppercase tracking-wide mb-1">Benefits</p>
              <p className="text-sm text-ink/80 whitespace-pre-wrap">{benefits}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
