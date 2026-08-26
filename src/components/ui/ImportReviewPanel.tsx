"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Shown above the shared OpportunityForm when editing an imported (crawled)
 * opportunity — the original crawled markdown on the left, so the admin can
 * verify the AI-rewritten fields in the form below actually match the
 * source, plus Publish/Reject actions. This is deliberately not a separate
 * page: the existing /admin/opportunities list already surfaces AI_DRAFT
 * rows, and this edit page already has the full field editor.
 */
export default function ImportReviewPanel({
  opportunityId,
  status,
  sourceName,
  sourceUrl,
  rawMarkdown,
}: {
  opportunityId: string;
  status: string;
  sourceName: string | null;
  sourceUrl: string | null;
  rawMarkdown: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"publish" | "reject" | null>(null);
  const [error, setError] = useState("");

  const reviewable = status === "AI_DRAFT" || status === "PENDING";

  async function review(action: "publish" | "reject") {
    setBusy(action);
    setError("");
    const res = await fetch(`/api/admin/opportunities/${opportunityId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setBusy(null);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "Something went wrong.");
      return;
    }
    router.push("/admin/opportunities");
    router.refresh();
  }

  return (
    <div className="max-w-[1100px] grid lg:grid-cols-[1fr_1fr] gap-6 mb-6 items-start">
      <div className="bg-white border border-line rounded-2xl p-6">
        <div className="flex items-center justify-between mb-3.5">
          <h3 className="text-sm font-semibold text-ink">Original source</h3>
          {sourceUrl && (
            <a href={sourceUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-teal">
              {sourceName || "View source"} ↗
            </a>
          )}
        </div>
        <p className="text-[11px] text-ink/40 mb-3">
          Raw crawled content — compare this against the rewritten fields on the right before publishing.
        </p>
        <div className="text-[13px] text-ink/65 leading-relaxed whitespace-pre-wrap max-h-[600px] overflow-y-auto bg-muted rounded-xl p-4">
          {rawMarkdown || "No raw content stored for this opportunity."}
        </div>
      </div>

      <div className="bg-white border border-line rounded-2xl p-6">
        <h3 className="text-sm font-semibold text-ink mb-3.5">Review this import</h3>
        {error && <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mb-3">{error}</div>}
        {reviewable ? (
          <div className="flex flex-col gap-2.5">
            <p className="text-[13px] text-ink/65">
              Edit the fields below to match the source, then Publish to make it live or Reject to discard it.
            </p>
            <div className="flex gap-2.5">
              <button
                onClick={() => review("publish")}
                disabled={busy !== null}
                className="flex-1 bg-teal text-white font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60"
              >
                {busy === "publish" ? "Publishing..." : "Publish"}
              </button>
              <button
                onClick={() => review("reject")}
                disabled={busy !== null}
                className="flex-1 border-[1.5px] border-coral text-coral font-semibold text-sm px-5 py-2.5 rounded-xl disabled:opacity-60"
              >
                {busy === "reject" ? "Rejecting..." : "Reject"}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-ink/50">
            This import is already {status.toLowerCase()} — no further review action needed.
          </p>
        )}
      </div>
    </div>
  );
}
