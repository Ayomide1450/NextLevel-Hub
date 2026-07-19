"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OpportunityActions({
  opportunityId,
  applyUrl,
  applicationMethod,
  savedDefault,
}: {
  opportunityId: string;
  applyUrl: string | null;
  applicationMethod: string;
  savedDefault: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(savedDefault);
  const [tracking, setTracking] = useState(false);
  const [message, setMessage] = useState("");
  const isInternal = applicationMethod === "INTERNAL";

  async function toggleSave() {
    const res = await fetch("/api/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId }),
    });
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    const data = await res.json();
    setSaved(data.saved);
  }

  async function startApplication() {
    // INTERNAL — no redirect anywhere. Sends the candidate to a real
    // on-platform application flow (resume, note, submit).
    if (isInternal) {
      router.push(`/app/opportunities/${opportunityId}/apply`);
      return;
    }

    // EXTERNAL — unchanged tracking behavior, now also counting this
    // specifically as an outbound click (distinct from a page view).
    setTracking(true);
    const res = await fetch("/api/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ opportunityId }),
    });
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    fetch(`/api/opportunities/${opportunityId}/outbound-click`, { method: "POST" }).catch(() => {});
    if (res.ok) {
      setMessage("Added to your tracker");
      if (applyUrl) window.open(applyUrl, "_blank");
    } else {
      setMessage("Already in your tracker");
      if (applyUrl) window.open(applyUrl, "_blank");
    }
    setTracking(false);
  }

  return (
    <>
      <button onClick={startApplication} disabled={tracking} className="w-full justify-center bg-gold text-ink font-semibold text-sm py-2.5 rounded-lg disabled:opacity-60">
        {tracking ? "Opening..." : isInternal ? "Apply on Platform" : "Visit Official Website"}
      </button>
      <button onClick={toggleSave} className="w-full justify-center border-[1.5px] border-white/30 text-white font-semibold text-sm py-2.5 rounded-lg">
        {saved ? "Saved ✓" : "Save"}
      </button>
      {message && <p className="text-white/50 text-[11px] text-center -mt-1">{message}</p>}
    </>
  );
}
