"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OfferResponseButtons({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState("");

  async function respond(action: "accept" | "decline") {
    if (!window.confirm(action === "accept" ? "Accept this offer? The recruiter will be notified." : "Decline this offer? This can't be undone.")) return;
    setLoading(action);
    setError("");
    try {
      const res = await fetch(`/api/applications/${applicationId}/offer/${action}`, { method: "POST" });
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
          {loading === "accept" ? "Accepting..." : "Accept offer"}
        </button>
        <button
          onClick={() => respond("decline")}
          disabled={loading !== null}
          className="flex-1 border border-line-2 text-ink/70 font-semibold text-xs px-3 py-2 rounded-lg disabled:opacity-60"
        >
          {loading === "decline" ? "Declining..." : "Decline"}
        </button>
      </div>
      {error && <p className="text-[11px] text-coral mt-2">{error}</p>}
    </div>
  );
}
