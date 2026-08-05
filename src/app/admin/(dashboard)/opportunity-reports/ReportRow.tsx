"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime } from "@/lib/format";

const REASON_LABEL: Record<string, string> = {
  asked_for_money: "Asked for money",
  fake_listing: "Fake listing",
  suspicious_recruiter: "Suspicious recruiter",
  other: "Other",
};

export default function ReportRow({
  id, opportunityTitle, organization, hasRecruiter, reason, details, reporterName, createdAt,
}: {
  id: string; opportunityId: string; opportunityTitle: string; organization: string; hasRecruiter: boolean;
  reason: string; details: string | null; reporterName: string; createdAt: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleAction(suspendRecruiter: boolean) {
    setLoading(true);
    const res = await fetch(`/api/admin/opportunity-reports/${id}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspendRecruiter }),
    });
    const data = await res.json().catch(() => null);
    setLoading(false);
    if (!res.ok) {
      alert(data?.error || "Couldn't complete that action — please try again.");
      return;
    }
    // Staff/Manager admins can't delete a listing or suspend a recruiter
    // immediately — both go to a Master admin for approval instead, same as
    // every other delete/suspend action in the admin panel.
    if (data?.deletionRequested || data?.suspensionRequested) {
      const parts: string[] = [];
      if (data.deletionRequested) parts.push("listing deletion");
      if (data.suspensionRequested) parts.push("recruiter suspension");
      alert(`This admin rank can't act immediately — ${parts.join(" and ")} sent to a Master admin for approval.`);
    }
    router.refresh();
  }

  async function handleDismiss() {
    setLoading(true);
    const res = await fetch(`/api/admin/opportunity-reports/${id}/dismiss`, { method: "POST" });
    setLoading(false);
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error || "Couldn't dismiss this report — please try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="bg-white border border-coral/30 rounded-2xl p-5">
      <div className="flex justify-between items-start mb-2">
        <div>
          <h3 className="font-semibold text-ink text-sm">{opportunityTitle}</h3>
          <p className="text-xs text-ink/50">{organization}</p>
          <p className="text-xs text-coral font-semibold mt-1">{REASON_LABEL[reason] || reason}</p>
          {details && <p className="text-xs text-ink/65 mt-1 italic">&quot;{details}&quot;</p>}
          <p className="text-xs text-ink/40 mt-1">Reported by {reporterName} · {formatDateTime(createdAt)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 mt-3">
        <button onClick={() => handleAction(false)} disabled={loading} className="bg-ink text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
          Remove listing only
        </button>
        {hasRecruiter && (
          <button onClick={() => handleAction(true)} disabled={loading} className="bg-coral text-white text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
            Remove + suspend recruiter
          </button>
        )}
        <button onClick={handleDismiss} disabled={loading} className="border border-line-2 text-ink/65 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60">
          Dismiss (not a real issue)
        </button>
      </div>
    </div>
  );
}
