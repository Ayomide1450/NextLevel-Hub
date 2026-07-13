"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OpportunityActions({
  opportunityId,
  applyUrl,
  savedDefault,
}: {
  opportunityId: string;
  applyUrl: string;
  savedDefault: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(savedDefault);
  const [tracking, setTracking] = useState(false);
  const [message, setMessage] = useState("");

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
    if (res.ok) {
      setMessage("Added to your tracker");
      window.open(applyUrl, "_blank");
    } else {
      setMessage("Already in your tracker");
    }
    setTracking(false);
  }

  return (
    <>
      <button onClick={startApplication} disabled={tracking} className="w-full justify-center bg-gold text-ink font-semibold text-sm py-2.5 rounded-lg disabled:opacity-60">
        {tracking ? "Opening..." : "Apply now"}
      </button>
      <button onClick={toggleSave} className="w-full justify-center border-[1.5px] border-white/30 text-white font-semibold text-sm py-2.5 rounded-lg">
        {saved ? "Saved ✓" : "Save"}
      </button>
      {message && <p className="text-white/50 text-[11px] text-center -mt-1">{message}</p>}
    </>
  );
}
