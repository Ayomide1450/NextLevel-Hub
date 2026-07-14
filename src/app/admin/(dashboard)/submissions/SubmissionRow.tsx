"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SubmissionRow({
  id,
  title,
  organization,
  category,
  deadline,
  submitter,
}: {
  id: string;
  title: string;
  organization: string;
  category: string;
  deadline: string | null;
  submitter: { name: string | null; email: string } | null;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function act(action: "approve-submission" | "reject-submission") {
    setLoading(true);
    await fetch(`/api/opportunities/${id}/${action}`, { method: "POST" });
    setLoading(false);
    router.refresh();
  }

  return (
    <div className="bg-white border border-line rounded-2xl p-5 flex justify-between items-center">
      <div>
        <h3 className="font-semibold text-ink text-sm">{title}</h3>
        <p className="text-xs text-ink/50">
          {organization} · {category} · {deadline ? `Deadline ${new Date(deadline).toLocaleDateString()}` : "No deadline"}
        </p>
        {submitter && (
          <p className="text-xs text-teal mt-1">
            Submitted by {submitter.name ?? submitter.email} ({submitter.email})
          </p>
        )}
      </div>
      <div className="flex gap-2">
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
          className="border border-line-2 text-ink/60 text-xs font-semibold px-3.5 py-2 rounded-lg disabled:opacity-60"
        >
          Reject
        </button>
      </div>
    </div>
  );
}
