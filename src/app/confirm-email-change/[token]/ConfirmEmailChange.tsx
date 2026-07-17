"use client";
import { useState } from "react";
import Link from "next/link";

export default function ConfirmEmailChange({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [error, setError] = useState("");

  async function handleConfirm() {
    setState("loading");
    try {
      const res = await fetch("/api/account/confirm-email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong.");
        setState("error");
        return;
      }
      setState("done");
    } catch {
      setError("Network error. Please try again.");
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <>
        <p className="text-sm text-ink/60 mb-5">Your email has been updated — please log in again with your new email.</p>
        <Link href="/login" className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl inline-block">
          Go to log in
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="text-sm text-ink/60 mb-5">Click below to confirm this is your new email address.</p>
      {error && (
        <div className="bg-coral/10 border border-coral/30 text-coral text-[13px] rounded-lg px-3.5 py-2.5 mb-4">
          {error}
        </div>
      )}
      <button
        onClick={handleConfirm}
        disabled={state === "loading"}
        className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl disabled:opacity-60"
      >
        {state === "loading" ? "Confirming..." : "Confirm email change"}
      </button>
    </>
  );
}
