"use client";
import { useState } from "react";
import Link from "next/link";

export default function ConfirmVerification({
  token,
  email,
  callbackUrl,
}: {
  token: string;
  email: string;
  callbackUrl?: string | null;
}) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const loginParams = new URLSearchParams({ verified: "1", email });
  if (callbackUrl) loginParams.set("callbackUrl", callbackUrl);
  const loginHref = `/login?${loginParams.toString()}`;

  async function handleConfirm() {
    setState("loading");
    try {
      const res = await fetch("/api/auth/verify-email", {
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
        <p className="text-sm text-ink/65 mb-5">You can now log in with your email and password.</p>
        <Link href={loginHref} className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl inline-block">
          Go to log in
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="text-sm text-ink/65 mb-5">Click below to confirm this is really you.</p>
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
        {state === "loading" ? "Verifying..." : "Confirm my email"}
      </button>
    </>
  );
}
