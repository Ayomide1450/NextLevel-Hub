"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function WithdrawApplicationButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleWithdraw() {
    if (!window.confirm("Withdraw this application? The recruiter will be notified, and this can't be undone.")) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/applications/${applicationId}/withdraw`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't withdraw this application.");
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        onClick={handleWithdraw}
        disabled={loading}
        className="text-xs font-semibold text-coral hover:text-coral/80 disabled:opacity-50"
      >
        {loading ? "Withdrawing..." : "Withdraw application"}
      </button>
      {error && <p className="text-[11px] text-coral mt-1">{error}</p>}
    </div>
  );
}
