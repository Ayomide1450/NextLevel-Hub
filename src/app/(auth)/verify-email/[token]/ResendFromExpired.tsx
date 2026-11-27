"use client";
import { useState } from "react";

export default function ResendFromExpired({
  email,
  callbackUrl,
}: {
  email: string;
  callbackUrl?: string | null;
}) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleResend() {
    setSending(true);
    try {
      await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, callbackUrl }),
      });
      setSent(true);
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return <p className="text-sm text-teal">New link sent to {email} — check your inbox (and spam/junk folder, just in case).</p>;
  }

  return (
    <button
      onClick={handleResend}
      disabled={sending}
      className="bg-gold text-ink font-semibold text-sm px-6 py-2.5 rounded-xl disabled:opacity-60"
    >
      {sending ? "Sending..." : `Send a new link to ${email}`}
    </button>
  );
}
