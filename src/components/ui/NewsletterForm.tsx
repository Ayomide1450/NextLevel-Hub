"use client";
import { useState } from "react";

export default function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return <p className="text-ink font-semibold text-sm">You&apos;re on the list — we&apos;ll be in touch. ✈</p>;
  }

  return (
    <div className="w-full md:w-auto">
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto">
        <input
          aria-label="Email address"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@email.com"
          className="px-4 py-3.5 rounded-xl border-[1.5px] border-line-2 w-full sm:min-w-[230px] text-sm"
        />
        <button
          type="submit"
          disabled={loading}
          className="bg-ink text-white font-semibold text-sm px-[22px] py-3.5 rounded-xl hover:-translate-y-px transition whitespace-nowrap disabled:opacity-60"
        >
          {loading ? "Joining..." : "Get started →"}
        </button>
      </form>
      {error && <p role="alert" aria-live="polite" className="text-coral text-xs mt-2">{error}</p>}
    </div>
  );
}
