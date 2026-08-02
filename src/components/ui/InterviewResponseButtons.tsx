"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function InterviewResponseButtons({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState("");

  async function respond(action: "accept" | "decline") {
    if (action === "decline" && !window.confirm("Decline this time? The recruiter will be notified they need to propose a new one.")) return;
    setLoading(action);
    setError("");
    try {
      const res = await fetch(`/api/applications/${applicationId}/interview/${action}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        return;
      }
      router.refresh();
    } catch {
      setError("Couldn't reach the server — check your connection and try again.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <button
          onClick={() => respond("accept")}
          disabled={loading !== null}
          className="flex-1 bg-gold text-ink font-semibold text-xs px-3 py-2 rounded-lg disabled:opacity-60"
        >
          {loading === "accept" ? "Confirming..." : "Confirm this time"}
        </button>
        <button
          onClick={() => respond("decline")}
          disabled={loading !== null}
          className="flex-1 border border-white/25 text-white font-semibold text-xs px-3 py-2 rounded-lg disabled:opacity-60"
        >
          {loading === "decline" ? "Declining..." : "Can't make it"}
        </button>
      </div>
      {error && <p className="text-[11px] text-coral mt-2">{error}</p>}
    </div>
  );
}
