"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/layout/AuthShell";
import { Check, Loader2 } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setSent(true); // show the same success state regardless of what the API found
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a link to set a new one.">
      {sent ? (
        <>
          <div className="w-12 h-12 rounded-full bg-teal/10 flex items-center justify-center mb-5" style={{ animation: "fade-scale-in 0.4s ease-out" }}>
            <Check size={22} className="text-teal" />
          </div>
          <p className="text-sm text-ink/60">
            If <strong>{email}</strong> has an account, a reset link is on its way — check your inbox.
          </p>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="text-xs font-semibold text-ink/70 mb-1.5 block">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
              className="w-full border-[1.5px] border-line-2 rounded-xl px-4 py-2.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-gold text-ink font-semibold text-sm py-3 rounded-xl mt-2 disabled:opacity-70 transition-all duration-300 hover:enabled:-translate-y-0.5 hover:enabled:shadow-[0_10px_24px_-8px_rgba(240,162,2,0.5)]"
          >
            {loading && <Loader2 size={16} className="animate-spin" />}
            {loading ? "Sending..." : "Send reset link"}
          </button>
        </form>
      )}
      <p className="text-xs text-ink/50 mt-5">
        <Link href="/login" className="text-ink font-semibold">← Back to log in</Link>
      </p>
    </AuthShell>
  );
}
